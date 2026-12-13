'use server'
import { revalidatePath } from 'next/cache'
import { createIthinkShipment, trackIthinkShipment, getIthinkRates, fetchIthinkStatuses, isCancelledStatus, type ShipmentTracking, type CourierRate } from '@/lib/ithink'
import { createAdminClient } from '@/lib/supabase/admin'
import { fetchParcels, fetchPartRefunds, parcelCodAmount, resolveSelection, selectionValue, withParcels, type ShippableItem } from '@/lib/parcels'
import { isAdmin } from '@/lib/require-admin'
import { isParcelNumber } from '@/lib/shipping-defaults'
import { syncOrderStatusesFromIthink } from '@/lib/ithink-sync'

export type CreateShipmentResult =
  | { success: true; waybill: string | null; complete: boolean; note?: string }
  | { error: string }

/** The courier for a "Ship Selected" run. Left out: iThink picks by the account's courier priority. */
export type BulkCourier = { courier: string; serviceType: string; fallback: boolean }

export type TrackShipmentResult =
  | { success: true; tracking: ShipmentTracking }
  | { error: string }

export type CheckRatesResult =
  | { success: true; rates: CourierRate[] }
  | { error: string }

// The books ticked in the dialog, as { orderItemId: copies }.
function chosenItems(formData: FormData): unknown {
  const raw = formData.get('items')
  if (typeof raw !== 'string' || !raw) return undefined
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export async function checkRatesAction(orderId: string, formData: FormData): Promise<CheckRatesResult> {
  const field = (key: string) => ((formData.get(key) as string) || '').trim()
  try {
    if (!(await isAdmin())) return { error: 'Please sign in as an admin.' }
    const admin = createAdminClient()
    const { data: order, error } = await admin.from('orders').select('id,pincode,payment_method,total_amount,shipping_address,landmark,awb_number,order_items(id,product_name,quantity,unit_price)').eq('id', orderId).maybeSingle()
    if (error) throw error
    if (!order?.pincode) return { error: 'This order has no delivery pincode on file.' }
    // The rate API only needs pincodes, but iThink rejects the shipment itself if the address is too short.
    // Catch that here so the admin doesn't pick a courier and only then hit the error.
    const addressLength = `${order.shipping_address ?? ''}${order.landmark ?? ''}`.replace(/\s/g, '').length
    if (addressLength < 10) {
      return { error: 'The delivery address on this order is too short (iThink needs at least 10 characters). Ask the customer for a complete address before creating a shipment.' }
    }

    const items = (order.order_items ?? []) as ShippableItem[]
    const [withSent] = withParcels([{ id: orderId, awb_number: order.awb_number as string | null, order_items: items }], await fetchParcels(admin, [orderId]), await fetchPartRefunds(admin, [orderId]))
    const selection = resolveSelection(withSent, chosenItems(formData))
    const parcelValue = order.payment_method === 'cod'
      ? parcelCodAmount(withSent, Number(order.total_amount ?? 0), selection)
      : selectionValue(items, selection)

    const rates = await getIthinkRates({
      toPincode: order.pincode,
      length: field('length') || '10',
      width: field('width') || '10',
      height: field('height') || '10',
      weight: field('weight') || '0.5',
      paymentMethod: order.payment_method === 'cod' ? 'cod' : 'prepaid',
      productMrp: String(parcelValue),
    })
    return { success: true, rates }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Could not fetch live rates.' }
  }
}

export type SyncIthinkResult =
  | { success: true; checked: number; updated: number; cancelled: number; unknown: number }
  | { error: string }

/** The orders page's "Sync with iThink": pulls live status for every open shipment now, not on the next page load. */
export async function syncWithIthinkAction(): Promise<SyncIthinkResult> {
  try {
    if (!(await isAdmin())) return { error: 'Please sign in as an admin.' }
    if (!process.env.ITHINK_ACCESS_TOKEN?.trim() || !process.env.ITHINK_SECRET_KEY?.trim()) {
      return { error: 'iThink Logistics API credentials are not configured on the server.' }
    }
    const result = await syncOrderStatusesFromIthink({ force: true })
    revalidatePath('/admin/orders')
    return { success: true, checked: result.checked, updated: result.updated, cancelled: result.cancelled ?? 0, unknown: result.unknown ?? 0 }
  } catch (error) {
    console.error('iThink sync failed', error)
    return { error: 'Could not sync with iThink. Please try again.' }
  }
}

export type OrderLiveStatus = { awb: string; status: string; cancelled: boolean }
export type SyncOrderResult =
  | { success: true; changed: boolean; live: OrderLiveStatus[] }
  | { error: string }

/** Order details: live iThink status of this order's AWBs, saving any move to shipped/delivered. */
export async function syncOrderWithIthinkAction(orderId: string): Promise<SyncOrderResult> {
  try {
    if (!(await isAdmin())) return { error: 'Please sign in as an admin.' }
    if (typeof orderId !== 'string' || !/^[\w-]{1,64}$/.test(orderId)) return { error: 'Unknown order.' }
    const admin = createAdminClient()
    const snapshot = async () => {
      const { data: order, error } = await admin.from('orders').select('awb_number,order_status').eq('id', orderId).maybeSingle()
      if (error) throw new Error(error.message)
      const parcels = await fetchParcels(admin, [orderId])
      return { order, parcels, key: JSON.stringify([order?.order_status, parcels.map((p) => p.delivery_status)]) }
    }

    const before = await snapshot()
    if (!before.order) return { error: 'Order not found.' }
    const awbs = before.parcels.length ? before.parcels.map((p) => p.awb_number) : before.order.awb_number ? [before.order.awb_number as string] : []
    if (!awbs.length) return { success: true, changed: false, live: [] }

    const result = await syncOrderStatusesFromIthink({ orderId, force: true })
    const statuses: Record<string, string> = { ...(result.statuses ?? {}) }
    // Delivered parcels and finished orders are not part of the sync; ask about them directly.
    const missing = awbs.filter((awb) => !statuses[awb])
    if (missing.length) {
      for (const [awb, entry] of Object.entries(await fetchIthinkStatuses(missing))) statuses[awb] = entry.status
    }

    const changed = (await snapshot()).key !== before.key
    if (changed) revalidatePath('/admin/orders')
    return {
      success: true,
      changed,
      live: awbs.map((awb) => ({ awb, status: statuses[awb] ?? '', cancelled: isCancelledStatus(statuses[awb]) })),
    }
  } catch (error) {
    console.error('iThink order sync failed', error)
    return { error: 'Could not reach iThink. Please try again.' }
  }
}

export async function trackShipmentAction(awb: string): Promise<TrackShipmentResult> {
  try {
    const tracking = await trackIthinkShipment(awb)
    return { success: true, tracking }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Could not fetch tracking details.' }
  }
}

export async function createShipmentAction(orderId: string, formData: FormData): Promise<CreateShipmentResult> {
  const field = (key: string) => ((formData.get(key) as string) || '').trim() || undefined

  try {
    if (!(await isAdmin())) return { error: 'Please sign in as an admin.' }
    const result = await createIthinkShipment(orderId, {
      length: field('length'),
      width: field('width'),
      height: field('height'),
      weight: field('weight'),
      courier: field('courier'),
      serviceType: field('serviceType'),
      items: chosenItems(formData),
    })
    revalidatePath('/admin/orders')
    return shipmentResult(result)
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Shipment creation failed unexpectedly.' }
  }
}

function shipmentResult(result: Awaited<ReturnType<typeof createIthinkShipment>>): CreateShipmentResult {
    switch (result.status) {
      case 'created':
        return { success: true, waybill: result.waybill ?? null, complete: result.complete }
      case 'already_created':
        return { error: 'Every book in this order has already been shipped.' }
      case 'cancelled':
        return { error: 'This order is cancelled, so it cannot be shipped.' }
      case 'preorder_hold':
        return { error: 'This is a pre-order. Press "Release for shipping" on the order first, then create the shipment.' }
      case 'already_processing':
        return { error: 'A shipment request for this order is already in progress. Try again in a moment.' }
      case 'not_configured':
        return { error: 'iThink Logistics API credentials are not configured on the server.' }
      case 'failed':
        return { error: result.error }
    }
}

const BOX_FIELDS = ['length', 'width', 'height', 'weight'] as const

/**
 * One order of a "Ship Selected" run: every book still to send, in one parcel, with the courier iThink picks.
 * Only paid or Cash on Delivery orders; a held pre-order is released first. Admin only.
 */
export async function bulkShipOrder(
  orderId: string,
  box: Record<string, unknown>,
  choice?: BulkCourier | null,
): Promise<CreateShipmentResult> {
  try {
    if (!(await isAdmin())) return { error: 'Please sign in as an admin.' }
    if (typeof orderId !== 'string' || !orderId) return { error: 'Order not found.' }
    let courier: { courier: string; serviceType: string } | null = null
    if (choice) {
      const name = String(choice.courier ?? '').trim().toLowerCase()
      const serviceType = String(choice.serviceType ?? '').trim().toLowerCase()
      if (!/^[a-z0-9][a-z0-9 ._-]{0,39}$/.test(name) || !/^(surface|air)?$/.test(serviceType)) return { error: 'Choose the courier again.' }
      courier = { courier: name, serviceType }
    }
    const dims: Record<(typeof BOX_FIELDS)[number], string> = { length: '', width: '', height: '', weight: '' }
    for (const key of BOX_FIELDS) {
      const value = String(box?.[key] ?? '').trim()
      if (!isParcelNumber(value)) return { error: 'Enter the box size and weight.' }
      dims[key] = value
    }

    const admin = createAdminClient()
    const { data: order, error } = await admin
      .from('orders')
      .select('payment_method,payment_status,shipping_method,is_preorder')
      .eq('id', orderId)
      .maybeSingle()
    if (error) throw error
    if (!order) return { error: 'Order not found.' }
    const status = String(order.payment_status ?? '')
    const payable = order.payment_method === 'cod' ? status !== 'failed' && !status.startsWith('refund') : status === 'paid'
    if (!payable) return { error: 'Not paid, so it was not shipped.' }
    // Express buyers paid for a faster courier, which has to be picked by hand.
    if (order.shipping_method === 'express') return { error: 'Express order: ship it from its own Create Shipment button.' }

    if (order.is_preorder) {
      const { error: releaseError } = await admin
        .from('orders')
        .update({ is_preorder: false })
        .eq('id', orderId)
        .eq('is_preorder', true)
        .neq('order_status', 'cancelled')
      if (releaseError) throw releaseError
    }

    let result = await createIthinkShipment(orderId, courier ? { ...dims, ...courier } : dims)
    let note: string | undefined
    // The chosen courier does not reach every pincode. Nothing was booked (no AWB in the message),
    // so trying again with iThink's own choice cannot send the parcel twice.
    if (
      courier &&
      choice?.fallback === true &&
      result.status === 'failed' &&
      !result.error.startsWith('Courier booked AWB') &&
      /servic|pincode|not available/i.test(result.error)
    ) {
      result = await createIthinkShipment(orderId, dims)
      note = `${courier.courier} does not deliver here, so iThink chose the courier`
    }
    // No revalidatePath here: it re-renders the whole orders table after every single order of a run.
    // The Ship Selected dialog refreshes the page once, when the run ends.
    const final = shipmentResult(result)
    return 'success' in final && note ? { ...final, note } : final
  } catch (error) {
    console.error('Bulk shipment failed for an order', orderId, error)
    return { error: error instanceof Error ? error.message : 'Shipment creation failed unexpectedly.' }
  }
}
