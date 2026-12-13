import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { card, inputCls, labelCls } from "@/components/admin/ui";
import { SettingsForm, type SettingsState } from "@/components/admin/SettingsForm";
import { PageHeader } from "@/components/admin/PageHeader";
import { ShippingDefaultsForm } from "@/components/admin/ShippingDefaultsForm";
import { parseShippingDefaults } from "@/lib/shipping-defaults";
import { SITE_DEFAULTS } from "@/lib/site-settings";
import { MAX_NOTIFY_RECIPIENTS, parseNotifyEmails } from "@/lib/order-notify";

// ponytail: one upsert (id=1), no per-field actions/validation lib until admin needs it
async function saveSiteSettings(_prev: SettingsState, formData: FormData): Promise<SettingsState> {
  "use server";
  const supabase = await createClient();
  const str = (k: string) => ((formData.get(k) as string) || "").trim() || null;
  const bool = (k: string) => formData.get(k) === "on";
  const num = (k: string, fallback: number) => {
    const v = formData.get(k) as string;
    const n = Number(v);
    return v?.trim() && !Number.isNaN(n) ? n : fallback;
  };
  const numOrNull = (k: string) => {
    const v = (formData.get(k) as string)?.trim();
    if (!v) return null;
    const n = Number(v);
    return Number.isNaN(n) ? null : n;
  };

  const notify = parseNotifyEmails((formData.get("order_notify_email") as string) || "");
  if (notify.error) return { error: notify.error, at: Date.now() };

  const preorderOnline = bool("preorder_online_enabled");
  const preorderCod = bool("preorder_cod_enabled");
  if (!preorderOnline && !preorderCod) {
    return { error: "Keep at least one payment mode on for pre-orders, otherwise customers cannot pre-order.", at: Date.now() };
  }

  const { error } = await supabase.from("site_settings").upsert(
    {
      id: 1,
      full_name: str("full_name"),
      email: str("email"),
      phones: str("phones"),
      address: str("address"),
      youtube_url: str("youtube_url"),
      whatsapp_url: str("whatsapp_url"),
      instagram_url: str("instagram_url"),
      telegram_url: str("telegram_url"),
      shipping_flat_rate: num("shipping_flat_rate", SITE_DEFAULTS.shipping_flat_rate),
      free_shipping_enabled: bool("free_shipping_enabled"),
      free_shipping_threshold: num("free_shipping_threshold", SITE_DEFAULTS.free_shipping_threshold),
      express_shipping_enabled: bool("express_shipping_enabled"),
      express_shipping_rate: num("express_shipping_rate", SITE_DEFAULTS.express_shipping_rate),
      standard_delivery_days: str("standard_delivery_days") ?? SITE_DEFAULTS.standard_delivery_days,
      express_delivery_days: str("express_delivery_days") ?? SITE_DEFAULTS.express_delivery_days,
      cod_enabled: bool("cod_enabled"),
      cod_fee: num("cod_fee", SITE_DEFAULTS.cod_fee),
      cod_min_order: numOrNull("cod_min_order"),
      cod_max_order: numOrNull("cod_max_order"),
      upi_enabled: bool("upi_enabled"),
      card_enabled: bool("card_enabled"),
      preorder_online_enabled: preorderOnline,
      preorder_cod_enabled: preorderCod,
      whats_new_enabled: bool("whats_new_enabled"),
      hero_stat1_value: str("hero_stat1_value") ?? SITE_DEFAULTS.hero_stat1_value,
      hero_stat1_label: str("hero_stat1_label") ?? SITE_DEFAULTS.hero_stat1_label,
      hero_stat2_value: str("hero_stat2_value") ?? SITE_DEFAULTS.hero_stat2_value,
      hero_stat2_label: str("hero_stat2_label") ?? SITE_DEFAULTS.hero_stat2_label,
      hero_stat3_value: str("hero_stat3_value") ?? SITE_DEFAULTS.hero_stat3_value,
      hero_stat3_label: str("hero_stat3_label") ?? SITE_DEFAULTS.hero_stat3_label,
      hero_stat4_value: str("hero_stat4_value") ?? SITE_DEFAULTS.hero_stat4_value,
      hero_stat4_label: str("hero_stat4_label") ?? SITE_DEFAULTS.hero_stat4_label,
    },
    { onConflict: "id" }
  );
  if (error) return { error: `Could not save settings: ${error.message}`, at: Date.now() };
  // Separate admin-only table: the address is never readable by visitors (site_settings is public).
  const { error: notifyError } = await supabase
    .from("admin_settings")
    .upsert({ id: 1, order_notify_email: notify.emails.join(", ") || null, updated_at: new Date().toISOString() }, { onConflict: "id" });
  if (notifyError) return { error: `Settings saved, but the order notification email could not be saved: ${notifyError.message}`, at: Date.now() };
  revalidatePath("/", "layout");
  revalidatePath("/admin/settings");
  return { success: "Settings saved. The changes are live on the store.", at: Date.now() };
}

export default async function SettingsPage() {
  const supabase = await createClient();
  const { data } = await supabase.from("site_settings").select("*").eq("id", 1).maybeSingle();
  const s = { ...SITE_DEFAULTS, ...(data ?? {}) };
  const { data: adminRow } = await supabase.from("admin_settings").select("order_notify_email").eq("id", 1).maybeSingle();
  // Read on its own, so a database without the new column still shows the rest of the settings.
  const { data: shipping } = await supabase.from("admin_settings").select("shipping_defaults").eq("id", 1).maybeSingle();
  const { data: books } = await supabase.from("books").select("id, title").order("title");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Your contact details, shipping, payments and homepage options. Changes apply to the whole store once you save."
      />
      <SettingsForm action={saveSiteSettings}>
        <div className={card + " border-2 border-brand-200 p-6"}>
          <h2 className="mb-1 text-lg font-semibold text-gray-900">Homepage Sections</h2>
          <p className="mb-4 text-xs text-gray-500">Show or hide optional sections on the homepage.</p>
          <label className="flex items-center justify-between gap-4 rounded-md border border-gray-200 bg-gray-50 p-4">
            <span className="text-sm font-medium text-gray-900">
              &quot;What&apos;s New&quot; carousel &amp; Latest Updates panel
            </span>
            <input
              type="checkbox"
              name="whats_new_enabled"
              defaultChecked={s.whats_new_enabled}
              className="h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full bg-gray-300 transition-colors checked:bg-brand-600 relative before:absolute before:left-0.5 before:top-0.5 before:h-5 before:w-5 before:rounded-full before:bg-white before:transition-transform checked:before:translate-x-5"
            />
          </label>
        </div>

        <div className={card + " border-2 border-brand-200 p-6"}>
          <h2 className="mb-1 text-lg font-semibold text-gray-900">Order Notifications</h2>
          <p className="mb-4 text-xs text-gray-500">
            Every new order sends an alert email to the address(es) below. You can change them any time; no redeploy needed.
            Separate several addresses with commas (up to {MAX_NOTIFY_RECIPIENTS}). Leave empty to turn alerts off.
          </p>
          <label className={labelCls} htmlFor="order_notify_email">Email for new-order alerts</label>
          <input
            id="order_notify_email"
            name="order_notify_email"
            type="text"
            autoComplete="off"
            defaultValue={adminRow?.order_notify_email ?? ""}
            placeholder="you@example.com, partner@example.com"
            className={inputCls + " mt-1"}
          />
        </div>

        <div className={card + " p-6"}>
          <h2 className="mb-4 text-lg font-semibold text-gray-900">Manage Profile</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className={labelCls} htmlFor="full_name">Full Name</label>
              <input id="full_name" name="full_name" defaultValue={s.full_name} className={inputCls + " mt-1"} />
            </div>
            <div>
              <label className={labelCls} htmlFor="email">Email Address</label>
              <input id="email" name="email" type="email" defaultValue={s.email} className={inputCls + " mt-1"} />
            </div>
          </div>
          <div className="mt-4">
            <label className={labelCls} htmlFor="phones">Phone Numbers <span className="font-normal text-gray-400">(comma or newline separated)</span></label>
            <textarea id="phones" name="phones" rows={2} defaultValue={s.phones} className={inputCls + " mt-1"} />
          </div>
          <div className="mt-4">
            <label className={labelCls} htmlFor="address">Address</label>
            <textarea id="address" name="address" rows={2} defaultValue={s.address} className={inputCls + " mt-1"} />
          </div>
        </div>

        <div className={card + " p-6"}>
          <h2 className="mb-4 text-lg font-semibold text-gray-900">Connect With Us</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className={labelCls} htmlFor="youtube_url">YouTube URL</label>
              <input id="youtube_url" name="youtube_url" defaultValue={s.youtube_url} className={inputCls + " mt-1"} />
            </div>
            <div>
              <label className={labelCls} htmlFor="whatsapp_url">WhatsApp URL</label>
              <input id="whatsapp_url" name="whatsapp_url" defaultValue={s.whatsapp_url} className={inputCls + " mt-1"} />
            </div>
            <div>
              <label className={labelCls} htmlFor="instagram_url">Instagram URL</label>
              <input id="instagram_url" name="instagram_url" defaultValue={s.instagram_url} className={inputCls + " mt-1"} />
            </div>
            <div>
              <label className={labelCls} htmlFor="telegram_url">Telegram URL</label>
              <input id="telegram_url" name="telegram_url" defaultValue={s.telegram_url} className={inputCls + " mt-1"} />
            </div>
          </div>
        </div>

        <div className={card + " p-6"}>
          <h2 className="mb-1 text-lg font-semibold text-gray-900">Shipping &amp; Delivery</h2>
          <p className="mb-4 text-xs text-gray-500">Controls the delivery charges and estimates shown in cart &amp; checkout.</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className={labelCls} htmlFor="shipping_flat_rate">Standard Shipping Charge (₹)</label>
              <input id="shipping_flat_rate" name="shipping_flat_rate" type="number" min="0" step="1" defaultValue={s.shipping_flat_rate} className={inputCls + " mt-1"} />
            </div>
            <div>
              <label className={labelCls} htmlFor="standard_delivery_days">Standard Delivery Estimate</label>
              <input id="standard_delivery_days" name="standard_delivery_days" defaultValue={s.standard_delivery_days} placeholder="3-5 days" className={inputCls + " mt-1"} />
            </div>
          </div>

          <div className="mt-4 flex items-center gap-6">
            <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
              <input type="checkbox" name="free_shipping_enabled" defaultChecked={s.free_shipping_enabled} className="h-4 w-4 rounded border-gray-300" />
              Enable free shipping above a threshold
            </label>
          </div>
          <div className="mt-4">
            <label className={labelCls} htmlFor="free_shipping_threshold">Free Shipping Threshold (₹)</label>
            <input id="free_shipping_threshold" name="free_shipping_threshold" type="number" min="0" step="1" defaultValue={s.free_shipping_threshold} className={inputCls + " mt-1 sm:max-w-xs"} />
          </div>

          <div className="mt-6 border-t border-gray-100 pt-4">
            <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
              <input type="checkbox" name="express_shipping_enabled" defaultChecked={s.express_shipping_enabled} className="h-4 w-4 rounded border-gray-300" />
              Offer express shipping
            </label>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className={labelCls} htmlFor="express_shipping_rate">Express Shipping Charge (₹)</label>
                <input id="express_shipping_rate" name="express_shipping_rate" type="number" min="0" step="1" defaultValue={s.express_shipping_rate} className={inputCls + " mt-1"} />
              </div>
              <div>
                <label className={labelCls} htmlFor="express_delivery_days">Express Delivery Estimate</label>
                <input id="express_delivery_days" name="express_delivery_days" defaultValue={s.express_delivery_days} placeholder="1-2 days" className={inputCls + " mt-1"} />
              </div>
            </div>
          </div>
        </div>

        <div className={card + " p-6"}>
          <h2 className="mb-1 text-lg font-semibold text-gray-900">Cash on Delivery</h2>
          <p className="mb-4 text-xs text-gray-500">When disabled, the COD option is hidden from checkout.</p>
          <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
            <input type="checkbox" name="cod_enabled" defaultChecked={s.cod_enabled} className="h-4 w-4 rounded border-gray-300" />
            Enable Cash on Delivery
          </label>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className={labelCls} htmlFor="cod_fee">COD Handling Fee (₹)</label>
              <input id="cod_fee" name="cod_fee" type="number" min="0" step="1" defaultValue={s.cod_fee} className={inputCls + " mt-1"} />
            </div>
            <div>
              <label className={labelCls} htmlFor="cod_min_order">Minimum Order for COD (₹)</label>
              <input id="cod_min_order" name="cod_min_order" type="number" min="0" step="1" defaultValue={s.cod_min_order ?? ""} placeholder="No minimum" className={inputCls + " mt-1"} />
            </div>
            <div>
              <label className={labelCls} htmlFor="cod_max_order">Maximum Order for COD (₹)</label>
              <input id="cod_max_order" name="cod_max_order" type="number" min="0" step="1" defaultValue={s.cod_max_order ?? ""} placeholder="No maximum" className={inputCls + " mt-1"} />
            </div>
          </div>
        </div>

        <div className={card + " p-6"}>
          <h2 className="mb-1 text-lg font-semibold text-gray-900">Homepage Stats</h2>
          <p className="mb-4 text-xs text-gray-500">The 4 stats shown under the home page banner and in the scrolling trust ticker.</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex gap-2">
              <div className="w-24">
                <label className={labelCls} htmlFor="hero_stat1_value">Value</label>
                <input id="hero_stat1_value" name="hero_stat1_value" defaultValue={s.hero_stat1_value} className={inputCls + " mt-1"} />
              </div>
              <div className="flex-1">
                <label className={labelCls} htmlFor="hero_stat1_label">Label</label>
                <input id="hero_stat1_label" name="hero_stat1_label" defaultValue={s.hero_stat1_label} className={inputCls + " mt-1"} />
              </div>
            </div>
            <div className="flex gap-2">
              <div className="w-24">
                <label className={labelCls} htmlFor="hero_stat2_value">Value</label>
                <input id="hero_stat2_value" name="hero_stat2_value" defaultValue={s.hero_stat2_value} className={inputCls + " mt-1"} />
              </div>
              <div className="flex-1">
                <label className={labelCls} htmlFor="hero_stat2_label">Label</label>
                <input id="hero_stat2_label" name="hero_stat2_label" defaultValue={s.hero_stat2_label} className={inputCls + " mt-1"} />
              </div>
            </div>
            <div className="flex gap-2">
              <div className="w-24">
                <label className={labelCls} htmlFor="hero_stat3_value">Value</label>
                <input id="hero_stat3_value" name="hero_stat3_value" defaultValue={s.hero_stat3_value} className={inputCls + " mt-1"} />
              </div>
              <div className="flex-1">
                <label className={labelCls} htmlFor="hero_stat3_label">Label</label>
                <input id="hero_stat3_label" name="hero_stat3_label" defaultValue={s.hero_stat3_label} className={inputCls + " mt-1"} />
              </div>
            </div>
            <div className="flex gap-2">
              <div className="w-24">
                <label className={labelCls} htmlFor="hero_stat4_value">Value</label>
                <input id="hero_stat4_value" name="hero_stat4_value" defaultValue={s.hero_stat4_value} className={inputCls + " mt-1"} />
              </div>
              <div className="flex-1">
                <label className={labelCls} htmlFor="hero_stat4_label">Label</label>
                <input id="hero_stat4_label" name="hero_stat4_label" defaultValue={s.hero_stat4_label} className={inputCls + " mt-1"} />
              </div>
            </div>
          </div>
        </div>

        <div className={card + " border-2 border-amber-300 p-6"}>
          <h2 className="mb-1 text-lg font-semibold text-gray-900">Pre-order Payments</h2>
          <p className="mb-4 text-xs text-gray-500">
            Choose which payment modes customers can use when they pre-order a book. These apply only to pre-order books
            and sit on top of the general settings above (for example, Online is still off if UPI and Cards are both
            disabled, and Cash on Delivery still follows its minimum/maximum order limits and handling fee). At least one
            must stay on.
          </p>
          <div className="space-y-3">
            <label className="flex items-center justify-between gap-4 rounded-md border border-gray-200 bg-gray-50 p-4">
              <span className="text-sm font-medium text-gray-900">Allow Online payment (UPI, Cards, NetBanking) for pre-orders</span>
              <input
                type="checkbox"
                name="preorder_online_enabled"
                defaultChecked={s.preorder_online_enabled}
                className="h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full bg-gray-300 transition-colors checked:bg-brand-600 relative before:absolute before:left-0.5 before:top-0.5 before:h-5 before:w-5 before:rounded-full before:bg-white before:transition-transform checked:before:translate-x-5"
              />
            </label>
            <label className="flex items-center justify-between gap-4 rounded-md border border-gray-200 bg-gray-50 p-4">
              <span className="text-sm font-medium text-gray-900">Allow Cash on Delivery for pre-orders</span>
              <input
                type="checkbox"
                name="preorder_cod_enabled"
                defaultChecked={s.preorder_cod_enabled}
                className="h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full bg-gray-300 transition-colors checked:bg-brand-600 relative before:absolute before:left-0.5 before:top-0.5 before:h-5 before:w-5 before:rounded-full before:bg-white before:transition-transform checked:before:translate-x-5"
              />
            </label>
          </div>
        </div>

        <div className={card + " p-6"}>
          <h2 className="mb-1 text-lg font-semibold text-gray-900">Online Payments</h2>
          <p className="mb-4 text-xs text-gray-500">Choose which payment options appear at checkout. Gateway credentials are managed separately via environment variables.</p>
          <div className="flex items-center gap-6">
            <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
              <input type="checkbox" name="upi_enabled" defaultChecked={s.upi_enabled} className="h-4 w-4 rounded border-gray-300" />
              Enable UPI
            </label>
            <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
              <input type="checkbox" name="card_enabled" defaultChecked={s.card_enabled} className="h-4 w-4 rounded border-gray-300" />
              Enable Cards
            </label>
          </div>
        </div>

      </SettingsForm>
      <ShippingDefaultsForm defaults={parseShippingDefaults(shipping?.shipping_defaults)} books={books ?? []} />
    </div>
  );
}
