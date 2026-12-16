'use server'
import { revalidatePath } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { fetchIthinkStatuses, isCancelledStatus } from '@/lib/ithink'
import { fetchParcels, fetchCancellations, fetchPartRefunds, hasUnshipped, withParcels, type Parcel, type ShippableItem } from '@/lib/parcels'
import { isAdmin } from '@/lib/require-admin'
import { partnerOf } from '@/lib/partners'

// Shipments cancelled in iThink's dashboard still look booked here, so "Ship Selected" skips their orders.
// These actions find them and take the dead AWB off the order, so it can be shipped again.

export type CancelledShipment = {
  orderId: string
  orderNumber: string
  customerName: string | null
  total: number
  awbs: { awb: string; courier: string | null }[]
}

export type FindCancelledResult =
  | { success: true; checked: number; unknown: number; orders: CancelledShipment[] }
  | { error: string }

export type ClearCancelledResult =
  | { success: true; cleared: string[]; skipped: { orderNumber: string; reason: string }[] }
  | { error: string }

type OrderRow = {
  id: string
  order_number: string
  customer_name: string | null
  total_amount: number
  awb_number: string | null
  shipment_status: string | null
  order_status: string | null
}

type Admin = ReturnType<typeof createAdminClient>
type OpenAwb = { awb: string; courier: string | null; parcelId: string | null }

const COLUMNS = 'id,order_number,customer_name,total_amount,awb_number,shipment_status,order_status'
const FINISHED = ['delivered', 'cancelled', 'payment_failed']

async function loadOrders(admin: Admin, orderIds?: string[]): Promise<OrderRow[]> {
  const orders: OrderRow[] = []
  if (orderIds) {
    for (let i = 0; i < orderIds.length; i += 100) {
      const { data, error } = await admin.from('orders').select(COLUMNS).in('id', orderIds.slice(i, i + 100))
      if (error) throw new Error(error.message)
      orders.push(...((data ?? []) as OrderRow[]))
    }
    return orders
  }
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin
      .from('orders')
      .select(COLUMNS)
      .not('awb_number', 'is', null)
      .in('shipment_status', ['created', 'partial'])
      .not('order_status', 'in', `(${FINISHED.join(',')})`)
      .order('created_at')
      .range(from, from + 999)
    if (error) throw new Error(error.message)
    orders.push(...((data ?? []) as OrderRow[]))
    if ((data ?? []).length < 1000) break
  }
  return orders
}

/** Orders with an AWB the courier has not picked up yet: only those can have been cancelled in iThink. */
async function loadOpenShipments(admin: Admin, orderIds?: string[]) {
  const orders = await loadOrders(admin, orderIds)
  const parcels = await fetchParcels(admin, orders.map((o) => o.id))
  const byOrder = new Map<string, Parcel[]>()
  for (const parcel of parcels) byOrder.set(parcel.order_id, [...(byOrder.get(parcel.order_id) ?? []), parcel])

  const open = orders.flatMap((order) => {
    if (!order.awb_number || !['created', 'partial'].includes(order.shipment_status ?? '')) return []
    if (FINISHED.includes(order.order_status ?? '')) return []
    const own = byOrder.get(order.id) ?? []
    const awbs: OpenAwb[] = own.length
      ? own.filter((p) => partnerOf(p) === 'ithink' && p.delivery_status === 'booked').map((p) => ({ awb: p.awb_number, courier: p.courier, parcelId: p.id }))
      : order.order_status === 'shipped'
        ? []
        : [{ awb: order.awb_number, courier: null, parcelId: null }]
    return awbs.length ? [{ order, own, awbs }] : []
  })
  return { orders, open }
}

export async function findCancelledShipments(): Promise<FindCancelledResult> {
  try {
    if (!(await isAdmin())) return { error: 'Please sign in as an admin.' }
    const admin = createAdminClient()
    const { open } = await loadOpenShipments(admin)
    const awbs = open.flatMap((o) => o.awbs.map((a) => a.awb))
    const statuses = await fetchIthinkStatuses(awbs)

    const orders = open.flatMap(({ order, awbs: own }) => {
      const gone = own.filter((a) => isCancelledStatus(statuses[a.awb]?.status))
      if (!gone.length) return []
      return [{
        orderId: order.id,
        orderNumber: order.order_number,
        customerName: order.customer_name,
        total: Number(order.total_amount),
        awbs: gone.map((a) => ({ awb: a.awb, courier: statuses[a.awb]?.courier ?? a.courier })),
      }]
    })
    return { success: true, checked: awbs.length, unknown: awbs.filter((a) => !statuses[a]).length, orders }
  } catch (error) {
    console.error('Cancelled-shipment check failed', error)
    return { error: error instanceof Error ? error.message : 'Could not check iThink.' }
  }
}

/** Takes AWBs that iThink reports as cancelled off the given orders. Each one is checked with iThink again first. */
export async function clearCancelledShipments(orderIds: unknown): Promise<ClearCancelledResult> {
  try {
    if (!(await isAdmin())) return { error: 'Please sign in as an admin.' }
    if (
      !Array.isArray(orderIds) ||
      orderIds.length === 0 ||
      orderIds.length > 500 ||
      !orderIds.every((id) => typeof id === 'string' && /^[\w-]{1,64}$/.test(id))
    ) {
      return { error: 'Choose the orders again.' }
    }
    const ids = [...new Set(orderIds as string[])]
    const admin = createAdminClient()
    const { orders, open } = await loadOpenShipments(admin, ids)
    const statuses = await fetchIthinkStatuses(open.flatMap((o) => o.awbs.map((a) => a.awb)))

    const openIds = open.map((o) => o.order.id)
    const items: (ShippableItem & { order_id: string })[] = []
    for (let i = 0; i < openIds.length; i += 100) {
      const { data, error } = await admin.from('order_items').select('id,order_id,product_name,quantity,unit_price').in('order_id', openIds.slice(i, i + 100))
      if (error) throw new Error(error.message)
      items.push(...((data ?? []) as (ShippableItem & { order_id: string })[]))
    }
    const refunds = await fetchPartRefunds(admin, openIds)
    const cancellations = await fetchCancellations(admin, openIds)

    const cleared: string[] = []
    const skipped: { orderNumber: string; reason: string }[] = []
    for (const order of orders) {
      if (!open.some((o) => o.order.id === order.id)) skipped.push({ orderNumber: order.order_number, reason: 'No AWB waiting for pickup.' })
    }

    for (const { order, own, awbs } of open) {
      const gone = awbs.filter((a) => isCancelledStatus(statuses[a.awb]?.status))
      if (!gone.length) {
        const unknown = awbs.some((a) => !statuses[a.awb])
        skipped.push({
          orderNumber: order.order_number,
          reason: unknown ? 'iThink did not answer; try again.' : `Not cancelled in iThink (${statuses[awbs[0].awb]?.status}).`,
        })
        continue
      }

      let goneParcels = gone.flatMap((a) => (a.parcelId ? [a.parcelId] : []))
      if (goneParcels.length) {
        const { data: removed, error } = await admin.from('shipments').delete().in('id', goneParcels).eq('delivery_status', 'booked').select('id')
        if (error) {
          skipped.push({ orderNumber: order.order_number, reason: `Could not remove the AWB: ${error.message}` })
          continue
        }
        // A parcel picked up meanwhile is no longer "booked" and stays.
        goneParcels = (removed ?? []).map((r) => r.id as string)
        if (!goneParcels.length) {
          skipped.push({ orderNumber: order.order_number, reason: 'The parcel moved on meanwhile. Check it in iThink.' })
          continue
        }
      }

      const left = own.filter((p) => !goneParcels.includes(p.id)).sort((a, b) => a.seq - b.seq)
      let patch: Record<string, unknown>
      if (!left.length) {
        patch = { awb_number: null, shipment_id: null, shipment_status: 'pending', shipment_error: null }
      } else {
        const [rest] = withParcels(
          [{ id: order.id, awb_number: left[0].awb_number, order_items: items.filter((i) => i.order_id === order.id) }],
          left,
          refunds.filter((r) => r.order_id === order.id),
          cancellations.filter((c) => c.order_id === order.id),
        )
        // A parcel still waiting to be booked at another partner has no AWB yet.
        patch = { awb_number: left.find((p) => p.awb_number)?.awb_number ?? null, shipment_status: hasUnshipped(rest) ? 'partial' : 'created', shipment_error: null }
      }
      // Tells the next booking to use a new iThink order number (lib/ithink.ts), and keeps a note of what was cancelled.
      patch.shipment_response = { cancelled_in_ithink: gone.map((a) => a.awb), cleared_at: new Date().toISOString() }
      // Only if nothing else touched the order meanwhile (e.g. a shipment being created).
      const { data: updated, error } = await admin
        .from('orders')
        .update(patch)
        .eq('id', order.id)
        .eq('shipment_status', order.shipment_status ?? '')
        .select('id')
      if (error || !updated?.length) {
        skipped.push({ orderNumber: order.order_number, reason: 'The order changed meanwhile. Check it and try again.' })
        continue
      }
      console.info('Cleared iThink-cancelled AWBs', { order: order.order_number, awbs: gone.map((a) => a.awb) })
      cleared.push(order.id)
    }

    revalidatePath('/admin/orders')
    return { success: true, cleared, skipped }
  } catch (error) {
    console.error('Clearing cancelled shipments failed', error)
    return { error: error instanceof Error ? error.message : 'Could not clear the cancelled shipments.' }
  }
}
