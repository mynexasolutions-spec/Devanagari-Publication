'use server'
import { revalidatePath } from 'next/cache'
import { isAdmin } from '@/lib/require-admin'
import { createClient } from '@/lib/supabase/server'
import { isParcelNumber } from '@/lib/shipping-defaults'
import { isPartner } from '@/lib/partners'

export type SaveDefaultsState = { success?: string; error?: string }

/** Saves what new shipments are filled in with. Admin only. */
export async function saveShippingDefaults(_prev: SaveDefaultsState, formData: FormData): Promise<SaveDefaultsState> {
  try {
    if (!(await isAdmin())) return { error: 'Please sign in as an admin.' }
    const sizes: Record<string, string> = {}
    for (const key of ['length', 'width', 'height', 'weight']) {
      const value = String(formData.get(key) ?? '').trim()
      if (!isParcelNumber(value)) return { error: 'Enter the size in cm and the weight in kg, for example 24, 18, 2.3 and 0.700.' }
      sizes[key] = value
    }
    const provider = formData.get('provider')
    if (!isPartner(provider)) return { error: 'Choose the default shipping partner.' }
    const bookIds = formData.getAll('book').filter((id): id is string => typeof id === 'string' && /^[\w-]{1,64}$/.test(id)).slice(0, 200)

    const supabase = await createClient()
    const { error } = await supabase
      .from('admin_settings')
      .upsert({ id: 1, shipping_defaults: { ...sizes, provider, bookIds }, updated_at: new Date().toISOString() }, { onConflict: 'id' })
    if (error) {
      console.error('Saving shipping defaults failed', error)
      return {
        error: error.message.includes('shipping_defaults')
          ? 'One setup step is missing: run shipping-defaults-migration.sql once in Supabase (SQL Editor).'
          : 'Could not save. Please try again.',
      }
    }
    revalidatePath('/admin/settings')
    revalidatePath('/admin/orders')
    return { success: 'Saved. New shipments will be filled in with these.' }
  } catch (error) {
    console.error('Saving shipping defaults failed', error)
    return { error: 'Could not save. Please try again.' }
  }
}
