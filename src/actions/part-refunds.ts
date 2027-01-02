'use server'
import { revalidatePath } from 'next/cache'
import { resolveSelection } from '@/lib/parcels'
import { bulkRefundBlocker, matchRefunds, partRefundAmount, refundableQuantities, unsentQuantities } from '@/lib/part-refunds'
import { loadRefundableOrder, reconcilePartRefunds, settleOrderAfterRefunds } from '@/lib/part-refund-sync'
import { getPayuRefunds, requestPayuRefund } from '@/lib/payu'
import { isAdmin } from '@/lib/require-admin'
import { createAdminClient } from '@/lib/supabase/admin'

// A refund row moves: processing -> pending -> completed. It only becomes "failed" (which frees the books for
// another attempt) when PayU shows that no money is on its way, so an unclear answer can never pay twice.

export type PartRefundResult = { ok: boolean; message: string }

const money = (value: number) => `₹${value.toLocaleString('en-IN')}`
const UNCLEAR: PartRefundResult = {
  ok: false,
  message: 'PayU did not give a clear answer. The refund is held as "Checking". Press "Check Status" after a few minutes before doing anything else.',
}

/** Returns the money for some books of a paid online order through PayU. The rest of the order carries on. Admin only. */
export async function refundBooks(orderId: string, chosen: Record<string, number>): Promise<PartRefundResult> {
  const result = await sendRefund(orderId, chosen)
  revalidatePath('/admin/orders')
  return result
}

/**
 * One order of a bulk refund. Stricter than refundBooks: only copies that have not been sent, and only if the
 * amount is still the one the admin saw. Admin only.
 */
export async function bulkRefundBooks(orderId: string, chosen: Record<string, number>, expected: number): Promise<PartRefundResult> {
  if (typeof expected !== 'number' || !(expected > 0)) return { ok: false, message: 'Choose the books to refund.' }
  // No revalidatePath here: it would load the whole orders list again after every single order of a run.
  return sendRefund(orderId, chosen, expected)
}

/** `expected` is the amount shown to the admin in a bulk refund, which also limits it to copies not sent yet. */
async function sendRefund(orderId: string, chosen: Record<string, number>, expected?: number): Promise<PartRefundResult> {
  const bulk = expected !== undefined
  const limits = bulk ? unsentQuantities : refundableQuantities
  try {
    if (!(await isAdmin())) return { ok: false, message: 'Please sign in as an admin.' }
    if (typeof orderId !== 'string' || !chosen || typeof chosen !== 'object') return { ok: false, message: 'Choose the books to refund.' }

    const order = await loadRefundableOrder(orderId)
    if (!order) return { ok: false, message: 'Order not found.' }
    if (order.payment_method !== 'online' || order.payment_status !== 'paid' || !order.payment_id) {
      return { ok: false, message: 'Only paid online orders can be refunded here.' }
    }
    if (order.shipment_status === 'processing') return { ok: false, message: 'A shipment is being created for this order. Try again in a moment.' }
    if (order.part_refunds.some((r) => r.status === 'processing')) {
      return { ok: false, message: 'An earlier refund on this order is still being checked. Press "Check Status" first.' }
    }

    const blocked = bulk ? bulkRefundBlocker(order) : null
    if (blocked) return { ok: false, message: `${blocked}, so it was left out.` }

    let selection: Record<string, number>
    try {
      selection = resolveSelection(order, chosen, limits(order))
    } catch {
      if (bulk) return { ok: false, message: 'These books were sent, refunded or cancelled in the meantime. No money was sent.' }
      return { ok: false, message: 'These books cannot be refunded. A book in a parcel can be refunded once the parcel is shipped. Refresh the page and try again.' }
    }
    const discount = Number(order.discount_amount ?? 0)
    const amount = partRefundAmount(order, Number(order.total_amount), discount, selection)
    if (amount <= 0) return { ok: false, message: 'There is no money left to refund for these books.' }
    if (bulk && Math.abs(amount - expected) >= 0.01) {
      return { ok: false, message: `The amount is now ${money(amount)}, not ${money(expected)}. No money was sent. Refresh the page and check this order.` }
    }

    // Money refunded from the PayU dashboard is not recorded here, so the sum could not be trusted.
    if (matchRefunds(order.part_refunds, await getPayuRefunds(order.payment_id), Date.now()).unknown.length) {
      return { ok: false, message: 'PayU shows a refund on this order that was not made here. Please handle this order in the PayU dashboard.' }
    }

    // Claim first: the database allows only one "processing" refund per order, and the books can no longer be shipped.
    const admin = createAdminClient()
    const id = crypto.randomUUID()
    const token = `P${id.replace(/-/g, '').slice(0, 22)}`
    const items = order.order_items
      .filter((item) => selection[item.id])
      .map((item) => ({ order_item_id: item.id, name: item.product_name, quantity: selection[item.id] }))
    const { error: claimError } = await admin.from('order_refunds').insert({ id, order_id: orderId, items, amount, token })
    if (claimError) {
      if (claimError.code === '23505') return { ok: false, message: 'Another refund on this order has just started. Refresh the page.' }
      console.error('Could not record the refund', claimError)
      return { ok: false, message: 'Could not record the refund, so no money was sent. Has part-refunds-migration.sql been run?' }
    }

    // Look again now that the claim is in place: a shipment or a full refund may have started in between.
    let unchanged = false
    try {
      const fresh = await loadRefundableOrder(orderId)
      if (fresh && fresh.payment_status === 'paid' && fresh.shipment_status !== 'processing' && !(bulk && bulkRefundBlocker(fresh, id))) {
        const others = { ...fresh, part_refunds: fresh.part_refunds.filter((r) => r.id !== id) }
        resolveSelection(others, selection, limits(others))
        unchanged = partRefundAmount(others, Number(fresh.total_amount), discount, selection) === amount
      }
    } catch (error) {
      console.error('Order could not be re-checked before refunding', error)
    }
    if (!unchanged) {
      await admin.from('order_refunds').delete().eq('id', id)
      return { ok: false, message: 'This order changed just now, so no money was sent. Refresh the page and check it again.' }
    }

    let reply: { accepted: boolean; message: string; requestId: string | null }
    try {
      reply = await requestPayuRefund(order.payment_id, token, amount)
    } catch (error) {
      console.error('PayU refund request failed', error)
      return UNCLEAR
    }

    if (reply.accepted) {
      const { error } = await admin.from('order_refunds').update({ status: 'pending', request_id: reply.requestId }).eq('id', id)
      if (error) throw error
      await settleOrderAfterRefunds(orderId)
      return { ok: true, message: `Refund of ${money(amount)} started. PayU says: "${reply.message}". It usually reaches the customer in 5-7 working days.` }
    }

    // Rejected. Free the books only if PayU also shows nothing on the way.
    if (/pending|token|already/i.test(reply.message)) return UNCLEAR
    if (matchRefunds(order.part_refunds, await getPayuRefunds(order.payment_id), Date.now()).unknown.length) return UNCLEAR
    await admin.from('order_refunds').update({ status: 'failed' }).eq('id', id)
    return { ok: false, message: `PayU did not accept the refund: "${reply.message}". No money was sent.` }
  } catch (error) {
    console.error('Book refund failed', error)
    return { ok: false, message: 'Something went wrong. Refresh the page and check the order before trying again.' }
  }
}

/** Reads this order's book-wise refunds from PayU. Admin only. */
export async function checkBookRefunds(orderId: string): Promise<PartRefundResult> {
  try {
    if (!(await isAdmin())) return { ok: false, message: 'Please sign in as an admin.' }
    if (typeof orderId !== 'string') return { ok: false, message: 'Order not found.' }
    await reconcilePartRefunds(orderId)
    revalidatePath('/admin/orders')
    return { ok: true, message: 'Checked with PayU. The list above shows the latest status.' }
  } catch (error) {
    console.error('Book refund status check failed', error)
    return { ok: false, message: 'Could not reach PayU. Please try again.' }
  }
}
