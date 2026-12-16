'use server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { syncRefundStatuses } from '@/lib/refund-sync'
import { syncOrderStatusesFromIthink } from '@/lib/ithink-sync'
import { fetchCancellations, fetchParcels, fetchPartRefunds, withParcels } from '@/lib/parcels'
import { syncIccParcels } from '@/lib/icc-sync'
import { syncPartRefunds } from '@/lib/part-refund-sync'
import { isAdmin } from '@/lib/require-admin'
import type { ActionResult } from './books'

const STATUS_TIMESTAMP_COLUMN: Record<string, string> = {
  confirmed: 'confirmed_at',
  shipped: 'shipped_at',
  delivered: 'delivered_at',
  cancelled: 'cancelled_at',
}

export async function updateOrderStatus(orderId: string, status: string): Promise<ActionResult> {
  const supabase = await createClient()
  const updates: Record<string, unknown> = { order_status: status }

  const { data: current } = await supabase.from('orders').select('payment_status').eq('id', orderId).maybeSingle()
  if (current?.payment_status?.startsWith('refund')) return { error: 'This order has been refunded, so its status can no longer change.' }

  // Stamp the moment this status was first reached, so the fulfillment timeline can show a real
  // time instead of generic text — but never overwrite one that's already recorded (e.g. an admin
  // re-selecting "Shipped" after briefly switching status shouldn't reset the original ship time).
  const column = STATUS_TIMESTAMP_COLUMN[status]
  if (column) {
    const { data: existing } = await supabase.from('orders').select(column).eq('id', orderId).maybeSingle()
    if (existing && !(existing as unknown as Record<string, unknown>)[column]) {
      updates[column] = new Date().toISOString()
    }
  }

  const { error } = await supabase.from('orders').update(updates).eq('id', orderId)
  if (error) return { error: error.message }
  revalidatePath('/admin/orders')
  return { success: true }
}

/** Lets a held pre-order ship: clears the flag so shipment creation is allowed. Admin-only via row-level security. */
export async function releasePreorder(orderId: string): Promise<ActionResult> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('orders')
    .update({ is_preorder: false })
    .eq('id', orderId)
    .eq('is_preorder', true)
    .neq('order_status', 'cancelled')
    .select('id')
  if (error) return { error: error.message }
  // RLS filters rows a non-admin may not change, so an empty result means nothing was released.
  if (!data || data.length === 0) return { error: 'Could not release this order. It may already be released, or you may not have permission.' }
  revalidatePath('/admin/orders')
  return { success: true }
}

const lastTenDigits = (phone: string | null | undefined) => (phone ?? '').replace(/\D/g, '').slice(-10)

// Accounts created without an emailed code haven't proved they own the address, so an order must also
// match the account's phone number before it is shown to them.
async function phoneMatcher(user: { id: string; app_metadata?: Record<string, unknown> }) {
  if (!user.app_metadata?.email_unverified) return () => true
  const { data } = await createAdminClient().from('profiles').select('phone').eq('id', user.id).maybeSingle()
  const phone = lastTenDigits(data?.phone)
  return (order: { customer_phone?: string | null }) => phone.length === 10 && lastTenDigits(order.customer_phone) === phone
}

// Orders aren't publicly readable, so this runs with the service role — but only ever for the email of the
// signed-in session, never for an email supplied by the browser.
export async function getAccountOrders() {
  const supabase = await createClient()
  const { data: auth } = await supabase.auth.getUser()
  const cleanEmail = auth.user?.email?.trim().toLowerCase() ?? ''
  if (!cleanEmail) return []
  // Pull the latest courier status first so the customer sees "Shipped"/"Delivered" without waiting for the admin (throttled).
  await syncOrderStatusesFromIthink({ email: cleanEmail }).catch(() => undefined)
  // Refund progress is refreshed in the background (throttled) and shows on the next visit.
  after(() => syncRefundStatuses())
  after(() => syncPartRefunds())
  after(() => syncIccParcels({ email: cleanEmail, limit: 5 }).catch(() => undefined))
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('orders')
    .select('*, order_items(id, book_id, quantity, product_name, product_sku, unit_price, books(image_url, author))')
    .eq('customer_email', cleanEmail)
    .order('created_at', { ascending: false })
  if (error) return []
  const mine = (data ?? []).filter(await phoneMatcher(auth.user!))
  // Parcels are only looked up for the orders this customer may see.
  const parcels = await fetchParcels(admin, mine.map((order) => order.id as string)).catch((parcelError) => {
    console.error(parcelError)
    return []
  })
  const orderIds = mine.map((order) => order.id as string)
  const refunds = await fetchPartRefunds(admin, orderIds).catch((refundError) => {
    console.error(refundError)
    return []
  })
  // PayU references stay on the server.
  const shown = refunds.map((refund) => ({ ...refund, token: '', request_id: null }))
  const cancellations = await fetchCancellations(admin, orderIds).catch((cancelError) => {
    console.error(cancelError)
    return []
  })
  return withParcels(mine as ((typeof mine)[number] & { id: string })[], parcels, shown, cancellations)
}

export type DeliveryAddress = { address: string; landmark: string; city: string; state: string; pincode: string }

const cleanText = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '')

/** Cleans and checks an address typed by a customer or an admin. */
function parseAddress(input: DeliveryAddress): { error: string } | { address: DeliveryAddress } {
  const next: DeliveryAddress = {
    address: cleanText(input?.address),
    landmark: cleanText(input?.landmark),
    city: cleanText(input?.city),
    state: cleanText(input?.state),
    pincode: cleanText(input?.pincode),
  }
  // The courier rejects very short addresses.
  if (next.address.replace(/ /g, '').length < 10 || next.address.length > 300) {
    return { error: 'Please enter the full address (house, street and area).' }
  }
  if (next.landmark.length > 150) return { error: 'Landmark is too long.' }
  if (next.city.length < 2 || next.city.length > 80) return { error: 'Please enter the city.' }
  if (next.state.length < 2 || next.state.length > 80) return { error: 'Please enter the state.' }
  if (!/^\d{6}$/.test(next.pincode)) return { error: 'Please enter a valid 6-digit pincode.' }
  return { address: next }
}

const addressColumns = (next: DeliveryAddress) => ({
  shipping_address: next.address,
  landmark: next.landmark || null,
  city: next.city,
  state: next.state,
  pincode: next.pincode,
})

/** Admin correction of any order's delivery address, until a shipment exists. */
export async function adminUpdateOrderAddress(
  orderId: string,
  input: DeliveryAddress,
): Promise<{ error: string } | { success: true; address: DeliveryAddress }> {
  if (!(await isAdmin())) return { error: 'Please sign in as an admin.' }
  if (typeof orderId !== 'string' || !orderId) return { error: 'Order not found.' }
  const parsed = parseAddress(input)
  if ('error' in parsed) return parsed

  // Same guard as the customer's edit: a booked parcel keeps the address it was booked with.
  const { data: changed, error } = await createAdminClient()
    .from('orders')
    .update(addressColumns(parsed.address))
    .eq('id', orderId)
    .in('order_status', ['pending', 'confirmed'])
    .in('shipment_status', ['pending', 'failed'])
    .is('awb_number', null)
    .select('id')
  if (error) {
    console.error('Admin address update failed', error)
    return { error: 'Could not save the address. Please try again.' }
  }
  if (!changed?.length) return { error: 'This order is already being shipped or is closed, so the address cannot be changed.' }
  revalidatePath('/admin/orders')
  return { success: true, address: parsed.address }
}

/** Admin correction of the customer's mobile number on one order, until a shipment exists. */
export async function adminUpdateOrderPhone(orderId: string, input: string): Promise<{ error: string } | { success: true; phone: string }> {
  if (!(await isAdmin())) return { error: 'Please sign in as an admin.' }
  if (typeof orderId !== 'string' || !orderId) return { error: 'Order not found.' }
  // Spaces, dashes and a leading +91 or 0 are how numbers get pasted.
  const phone = cleanText(input).replace(/[\s()-]/g, '').replace(/^(\+91|91(?=\d{10}$)|0)/, '')
  if (!/^[6-9]\d{9}$/.test(phone)) return { error: 'Please enter a valid 10-digit mobile number.' }

  // A booked parcel keeps the number the courier was given.
  const { data: changed, error } = await createAdminClient()
    .from('orders')
    .update({ customer_phone: phone })
    .eq('id', orderId)
    .in('order_status', ['pending', 'confirmed'])
    .in('shipment_status', ['pending', 'failed'])
    .is('awb_number', null)
    .select('id')
  if (error) {
    console.error('Admin phone update failed', error)
    return { error: 'Could not save the number. Please try again.' }
  }
  if (!changed?.length) return { error: 'This order is already being shipped or is closed, so the number cannot be changed.' }
  revalidatePath('/admin/orders')
  return { success: true, phone }
}

/** Lets a signed-in customer correct the delivery address of their own order until a shipment exists. */
export async function updateOrderAddress(
  orderId: string,
  input: DeliveryAddress,
): Promise<{ error: string } | { success: true; address: DeliveryAddress }> {
  const supabase = await createClient()
  const { data: auth } = await supabase.auth.getUser()
  const email = auth.user?.email?.trim().toLowerCase()
  if (!email) return { error: 'Please log in again to change the address.' }
  if (typeof orderId !== 'string' || !orderId) return { error: 'Order not found.' }

  const parsed = parseAddress(input)
  if ('error' in parsed) return parsed
  const next = parsed.address

  const admin = createAdminClient()
  const { data: order } = await admin
    .from('orders')
    .select('customer_email,customer_phone')
    .eq('id', orderId)
    .maybeSingle()
  if (!order || (order.customer_email ?? '').toLowerCase() !== email || !(await phoneMatcher(auth.user!))(order)) {
    return { error: 'Order not found.' }
  }

  // The conditions sit in the update itself, so a shipment started a moment ago still blocks the change.
  const { data: changed, error } = await admin
    .from('orders')
    .update(addressColumns(next))
    .eq('id', orderId)
    .eq('customer_email', email)
    .in('order_status', ['pending', 'confirmed'])
    .in('shipment_status', ['pending', 'failed'])
    .is('awb_number', null)
    .select('id')
  if (error) {
    console.error('Address update failed', error)
    return { error: 'Could not save the address. Please try again.' }
  }
  if (!changed?.length) return { error: 'This order is already being shipped, so the address can no longer be changed.' }
  revalidatePath('/admin/orders')
  return { success: true, address: next }
}

export async function getInvoiceOrder(orderId: string) {
  const supabase = await createClient()
  const { data: auth } = await supabase.auth.getUser()
  const sessionEmail = auth.user?.email?.toLowerCase()
  if (!sessionEmail) return null

  const admin = createAdminClient()
  const { data } = await admin
    .from('orders')
    .select('*, order_items(id, product_name, quantity, unit_price)')
    .eq('id', orderId)
    .maybeSingle()
  if (!data) return null
  // Customers may only open their own invoices; admins can open any.
  let allowed = (data.customer_email ?? '').toLowerCase() === sessionEmail && (await phoneMatcher(auth.user!))(data)
  if (!allowed) {
    const { data: profile } = await admin.from('profiles').select('role').eq('id', auth.user!.id).maybeSingle()
    allowed = profile?.role === 'admin'
  }
  if (!allowed) return null
  const cancellations = await fetchCancellations(admin, [orderId]).catch((cancelError) => {
    console.error(cancelError)
    return []
  })
  return { ...data, cancellations }
}

export async function deleteOrder(id: string): Promise<ActionResult> {
  const supabase = await createClient()
  const { error } = await supabase.from('orders').delete().eq('id', id)
  if (error) return { error: error.message }
  revalidatePath('/admin/orders')
  return { success: true }
}
