'use server'
import { revalidatePath } from 'next/cache'
import { isAdmin } from '@/lib/require-admin'
import { createAdminClient } from '@/lib/supabase/admin'
import { syncIccParcels } from '@/lib/icc-sync'
import { bookParcel } from '@/lib/parcel-booking'
import { fetchParcels, fetchCancellations, fetchPartRefunds, hasUnshipped, withParcels, type ShippableItem } from '@/lib/parcels'

export type IccActionResult = { ok: boolean; message: string }

const validId = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,64}$/.test(value)

export type BulkMarkResult = {
  error?: string
  /** The order number each order carries at Indian Courier: the "Order ID" the bulk file must use. */
  sent: { id: string; reference: string }[]
  failed: { id: string; reason: string }[]
}

/**
 * Records orders as sent to Indian Courier through their bulk upload. Nothing is sent to them from here: the admin
 * uploads the file in their panel. Once recorded, the tracking sync finds each order by its number and phone, picks up
 * the AWB when it is booked, and the order is no longer offered for shipping again.
 */
export async function markIccBulkSent(entries: { id: string; items?: Record<string, number> }[]): Promise<BulkMarkResult> {
  const none = { sent: [], failed: [] }
  try {
    if (!(await isAdmin())) return { ...none, error: 'Please sign in as an admin.' }
    const validItems = (items: unknown) =>
      items === undefined ||
      (typeof items === 'object' && items !== null && Object.entries(items).every(([key, n]) => validId(key) && Number.isInteger(n) && n >= 1 && n <= 1000))
    if (!Array.isArray(entries) || !entries.length || entries.length > 25 || !entries.every((entry) => entry && validId(entry.id) && validItems(entry.items))) {
      return { ...none, error: 'Send between 1 and 25 orders at a time.' }
    }
    const admin = createAdminClient()
    // Checked before anything is recorded: without the columns the parcel could not be saved.
    const { error: columnError } = await admin.from('shipments').select('provider,provider_ref').limit(1)
    if (columnError) return { ...none, error: 'One setup step is missing: run shipping-partners-migration.sql in Supabase (SQL Editor).' }

    const at = new Date().toISOString()
    const sent: BulkMarkResult['sent'] = []
    const failed: BulkMarkResult['failed'] = []
    for (const { id, items } of entries) {
      let reference = ''
      try {
        // Same as Ship Selected: a pre-order that is being sent is released for shipping.
        const { error: releaseError } = await admin
          .from('orders')
          .update({ is_preorder: false })
          .eq('id', id)
          .eq('is_preorder', true)
          .neq('order_status', 'cancelled')
        if (releaseError) throw new Error(releaseError.message)
        // `items` is set when only some books of the order go (the book filter); otherwise every book still to send.
        const result = await bookParcel(id, items, 'icc', async (context) => {
          reference = context.reference
          return { awb: '', courier: null, response: { source: 'bulk_csv', at } }
        })
        if (result.status === 'created') sent.push({ id, reference })
        else {
          const reasons: Record<string, string> = {
            already_created: 'Already sent',
            cancelled: 'Cancelled',
            preorder_hold: 'Pre-order, not released',
            already_processing: 'Being processed right now',
          }
          failed.push({ id, reason: ('error' in result && result.error) || reasons[result.status] || 'Not sent' })
        }
      } catch (error) {
        console.error('Recording a bulk Indian Courier order failed', id, error instanceof Error ? error.message : error)
        failed.push({ id, reason: 'Could not be recorded.' })
      }
    }
    if (sent.length) revalidatePath('/admin/orders')
    return { sent, failed }
  } catch (error) {
    console.error('Recording bulk Indian Courier orders failed', error)
    return { ...none, error: 'Something went wrong. Please try again.' }
  }
}

/** "Check for AWB": asks Indian Courier Company about this order's parcels now. */
export async function checkIccOrder(orderId: string): Promise<IccActionResult> {
  try {
    if (!(await isAdmin())) return { ok: false, message: 'Please sign in as an admin.' }
    if (!validId(orderId)) return { ok: false, message: 'Order not found.' }
    const result = await syncIccParcels({ orderId, force: true })
    if (result.limited) return { ok: false, message: 'Their limit of 50 requests in 5 minutes is used up. Try again shortly.' }
    if (result.updated) revalidatePath('/admin/orders')
    return result.updated
      ? { ok: true, message: 'Updated from Indian Courier.' }
      : { ok: true, message: 'No AWB or new status yet. Book the parcel in their panel first.' }
  } catch (error) {
    console.error('Indian Courier check failed', error)
    return { ok: false, message: 'Could not reach Indian Courier. Please try again.' }
  }
}

/**
 * Takes a parcel that has not been picked up off the order, so it can be sent again. Indian Courier has no cancel
 * call, so the admin deletes or cancels it in their panel.
 */
export async function removeIccParcel(parcelId: string): Promise<IccActionResult> {
  try {
    if (!(await isAdmin())) return { ok: false, message: 'Please sign in as an admin.' }
    if (!validId(parcelId)) return { ok: false, message: 'Parcel not found.' }
    const admin = createAdminClient()
    const { data: removed, error } = await admin
      .from('shipments')
      .delete()
      .eq('id', parcelId)
      .eq('provider', 'icc')
      .eq('delivery_status', 'booked')
      .select('order_id,provider_ref')
      .maybeSingle()
    if (error) throw new Error(error.message)
    if (!removed) return { ok: false, message: 'This parcel has already moved on, so it cannot be removed.' }

    const orderId = removed.order_id as string
    const { data: order, error: orderError } = await admin.from('orders').select('awb_number').eq('id', orderId).maybeSingle()
    if (orderError) throw new Error(orderError.message)
    const parcels = (await fetchParcels(admin, [orderId])).sort((a, b) => a.seq - b.seq)
    const { data: items, error: itemsError } = await admin.from('order_items').select('id,product_name,quantity,unit_price').eq('order_id', orderId)
    if (itemsError) throw new Error(itemsError.message)
    const awb = parcels.find((p) => p.awb_number)?.awb_number ?? null
    const [rest] = withParcels(
      [{ id: orderId, awb_number: awb ?? (order?.awb_number as string | null), order_items: (items ?? []) as ShippableItem[] }],
      parcels,
      await fetchPartRefunds(admin, [orderId]),
      await fetchCancellations(admin, [orderId]),
    )
    const { error: updateError } = await admin
      .from('orders')
      .update({
        awb_number: awb,
        shipment_status: !parcels.length ? 'pending' : hasUnshipped(rest) ? 'partial' : 'created',
        ...(parcels.length ? {} : { shipment_id: null }),
        shipment_error: null,
        // The next booking gets a new order number: the old one stays taken at the partner.
        shipment_response: { cancelled_in_ithink: [removed.provider_ref], cleared_at: new Date().toISOString() },
      })
      .eq('id', orderId)
    if (updateError) throw new Error(updateError.message)
    revalidatePath('/admin/orders')
    return { ok: true, message: `Removed. Delete or cancel ${removed.provider_ref} in the Indian Courier panel too.` }
  } catch (error) {
    console.error('Removing an Indian Courier parcel failed', error)
    return { ok: false, message: 'Could not remove the parcel. Please try again.' }
  }
}
