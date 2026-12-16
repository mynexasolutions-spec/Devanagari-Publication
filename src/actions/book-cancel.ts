'use server'
import { revalidatePath } from 'next/cache'
import { loadRefundableOrder } from '@/lib/part-refund-sync'
import { booksWorth } from '@/lib/part-refunds'
import { PROGRESS_COLUMNS, progressFromParcels, type ProgressOrder } from '@/lib/order-progress'
import { hasUnshipped, resolveSelection, type Cancellation } from '@/lib/parcels'
import { isAdmin } from '@/lib/require-admin'
import { createAdminClient } from '@/lib/supabase/admin'

// Cancelling single books without a refund. No money moves: the books are only taken off the shipment (and off
// the cash to collect on a COD order). To cancel a whole order the admin uses the order status instead.

export type BookCancelResult = { ok: boolean; message: string }

type LockedOrder = NonNullable<Awaited<ReturnType<typeof loadRefundableOrder>>>

const validId = (id: unknown): id is string => typeof id === 'string' && /^[\w-]{1,64}$/.test(id)
const BUSY: BookCancelResult = { ok: false, message: 'This order is being changed just now. Refresh the page and try again.' }

/**
 * Runs `work` while the order is marked "processing", the same lock shipping uses, so no parcel can be booked and
 * no book refunded from under it. `work` returns the shipment status to leave behind, if it changed anything.
 */
async function withOrderLock(
  orderId: string,
  work: (order: LockedOrder) => Promise<{ result: BookCancelResult; shipmentStatus?: string }>,
): Promise<BookCancelResult> {
  const admin = createAdminClient()
  const { data: current, error } = await admin.from('orders').select('shipment_status').eq('id', orderId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!current) return { ok: false, message: 'Order not found.' }
  const before = current.shipment_status as string
  if (!['pending', 'failed', 'partial', 'created'].includes(before)) return BUSY

  const { data: claimed, error: claimError } = await admin
    .from('orders')
    .update({ shipment_status: 'processing' })
    .eq('id', orderId)
    .eq('shipment_status', before)
    .select('id')
  if (claimError) throw new Error(claimError.message)
  if (!claimed?.length) return BUSY

  let next = before
  try {
    const order = await loadRefundableOrder(orderId)
    if (!order) return { ok: false, message: 'Order not found.' }
    const done = await work({ ...order, shipment_status: before })
    next = done.shipmentStatus ?? before
    return done.result
  } finally {
    const { error: releaseError } = await admin.from('orders').update({ shipment_status: next }).eq('id', orderId).eq('shipment_status', 'processing')
    if (releaseError) console.error('Could not unlock the order after a book cancellation', orderId, releaseError.message)
  }
}

/** Takes some books off an order without returning any money. Admin only. */
export async function cancelBooks(orderId: string, chosen: Record<string, number>): Promise<BookCancelResult> {
  try {
    if (!(await isAdmin())) return { ok: false, message: 'Please sign in as an admin.' }
    if (!validId(orderId) || !chosen || typeof chosen !== 'object') return { ok: false, message: 'Choose the books to cancel.' }

    let cancelledAll = false
    const result = await withOrderLock(orderId, async (order) => {
      const refuse = (message: string) => ({ result: { ok: false, message } })
      if (['cancelled', 'payment_failed', 'delivered'].includes(order.order_status)) {
        return refuse('Books cannot be cancelled on a cancelled, failed or delivered order.')
      }
      // An unpaid online order could still be paid in full afterwards.
      if (order.payment_method !== 'cod' && order.payment_status !== 'paid') {
        return refuse('Only COD orders and paid online orders can have single books cancelled.')
      }
      let selection: Record<string, number>
      try {
        selection = resolveSelection(order, chosen)
      } catch {
        return refuse('Choose books that are not yet shipped, refunded or cancelled. Refresh the page and try again.')
      }

      const items = order.order_items
        .filter((item) => selection[item.id])
        .map((item) => ({ order_item_id: item.id, name: item.product_name, quantity: selection[item.id] }))
      const amount = booksWorth(order, Number(order.discount_amount ?? 0), selection)
      const id = crypto.randomUUID()
      const row: Cancellation = { id, order_id: orderId, items, amount, created_at: new Date().toISOString() }
      const left = hasUnshipped({ ...order, cancellations: [...order.cancellations, row] })
      const sent = order.shipments.length > 0 || Boolean(order.awb_number)
      if (!left && !sent) return refuse('No book would be left to send. To cancel the whole order, change its status to "Cancelled".')

      const { error } = await createAdminClient().from('order_cancellations').insert({ id, order_id: orderId, items, amount })
      if (error) {
        console.error('Could not record the cancelled books', error)
        return refuse('Could not cancel the books. Has book-cancel-migration.sql been run?')
      }
      cancelledAll = !left
      const message = order.payment_method === 'cod'
        ? `Cancelled. ₹${amount.toLocaleString('en-IN')} less will be collected on delivery.`
        : 'Cancelled. These books will not be shipped. No money has been refunded.'
      return { result: { ok: true, message }, shipmentStatus: order.shipments.length ? (left ? 'partial' : 'created') : undefined }
    })

    // Everything still on the order may already be on its way or delivered.
    if (result.ok && cancelledAll) await advanceOrder(orderId)
    revalidatePath('/admin/orders')
    return result
  } catch (error) {
    console.error('Book cancellation failed', error)
    return { ok: false, message: 'Something went wrong. Refresh the page and check the order before trying again.' }
  }
}

/** Puts cancelled books back on the order. Admin only. */
export async function undoBookCancel(cancellationId: string): Promise<BookCancelResult> {
  try {
    if (!(await isAdmin())) return { ok: false, message: 'Please sign in as an admin.' }
    if (!validId(cancellationId)) return { ok: false, message: 'Cancellation not found.' }
    const admin = createAdminClient()
    const { data: found, error } = await admin.from('order_cancellations').select('order_id').eq('id', cancellationId).maybeSingle()
    if (error) throw new Error(error.message)
    if (!found) return { ok: false, message: 'These books are already back on the order. Refresh the page.' }
    const orderId = found.order_id as string

    const result = await withOrderLock(orderId, async (order) => {
      if (['cancelled', 'payment_failed'].includes(order.order_status) || order.payment_status?.startsWith('refund')) {
        return { result: { ok: false, message: 'This order is cancelled or refunded, so the books cannot be put back.' } }
      }
      const { error: deleteError } = await admin.from('order_cancellations').delete().eq('id', cancellationId)
      if (deleteError) throw new Error(deleteError.message)
      const rest = { ...order, cancellations: order.cancellations.filter((c) => c.id !== cancellationId) }
      const left = hasUnshipped(rest)
      // There is something to send again, so the order is no longer fully delivered.
      if (left && order.order_status === 'delivered') {
        const { error: statusError } = await admin.from('orders').update({ order_status: 'shipped', delivered_at: null }).eq('id', orderId)
        if (statusError) throw new Error(statusError.message)
      }
      return {
        result: { ok: true, message: 'The books are back on the order.' },
        shipmentStatus: order.shipments.length ? (left ? 'partial' : 'created') : undefined,
      }
    })
    revalidatePath('/admin/orders')
    return result
  } catch (error) {
    console.error('Undoing a book cancellation failed', error)
    return { ok: false, message: 'Something went wrong. Refresh the page and check the order before trying again.' }
  }
}

/** Marks the order shipped or delivered from its parcels, now that nothing else is waiting. */
async function advanceOrder(orderId: string) {
  try {
    const admin = createAdminClient()
    const { data } = await admin.from('orders').select(PROGRESS_COLUMNS).eq('id', orderId).maybeSingle()
    const order = await loadRefundableOrder(orderId)
    if (data && order) await progressFromParcels(data as unknown as ProgressOrder, order.shipments)
  } catch (error) {
    // The books are cancelled either way; the courier sync moves the order on later.
    console.error('Could not update the order status after a cancellation', orderId, error)
  }
}
