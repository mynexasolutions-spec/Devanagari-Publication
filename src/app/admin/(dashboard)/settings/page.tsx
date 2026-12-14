import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { Bell, CalendarClock, Home, Package, Store, Truck, Wallet } from "lucide-react";
import { card, inputCls, labelCls } from "@/components/admin/ui";
import { Field, GroupTitle, SettingsSection, ToggleRow } from "@/components/admin/SettingsUI";
import { SettingsForm, type SettingsState } from "@/components/admin/SettingsForm";
import { PageHeader } from "@/components/admin/PageHeader";
import { ShippingDefaultsForm } from "@/components/admin/ShippingDefaultsForm";
import { parseShippingDefaults } from "@/lib/shipping-defaults";
import { iccConfig } from "@/lib/icc";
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

  const sections = [
    { id: "profile", label: "Store profile", icon: Store },
    { id: "alerts", label: "Order alerts", icon: Bell },
    { id: "delivery", label: "Delivery charges", icon: Truck },
    { id: "payments", label: "Payments", icon: Wallet },
    { id: "preorders", label: "Pre-orders", icon: CalendarClock },
    { id: "homepage", label: "Homepage", icon: Home },
    { id: "shipping-defaults", label: "Parcel defaults", icon: Package },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Your contact details, shipping, payments and homepage options. Changes apply to the whole store once you save."
      />
      <div className="space-y-6 lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:items-start lg:gap-8 lg:space-y-0">
        <nav aria-label="Settings sections" className={card + " p-2 lg:sticky lg:top-24"}>
          <ul className="flex flex-wrap gap-1 lg:flex-col">
            {sections.map(({ id, label, icon: Icon }) => (
              <li key={id}>
                <a href={`#${id}`} className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-gray-600 transition hover:bg-brand-50 hover:text-brand-700">
                  <Icon className="h-4 w-4 shrink-0" />
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="min-w-0 max-w-4xl space-y-6">
          <SettingsForm action={saveSiteSettings}>
            <SettingsSection id="profile" icon={Store} title="Store profile" description="Contact details and social links shown to customers.">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Full name" name="full_name" defaultValue={s.full_name} />
                <Field label="Email address" name="email" type="email" defaultValue={s.email} />
                <label className={labelCls}>
                  Phone numbers
                  <textarea name="phones" rows={3} defaultValue={s.phones} className={inputCls + " mt-1 font-normal"} />
                  <span className="mt-1 block text-xs font-normal text-gray-500">Separate with commas or new lines.</span>
                </label>
                <label className={labelCls}>
                  Address
                  <textarea name="address" rows={3} defaultValue={s.address} className={inputCls + " mt-1 font-normal"} />
                </label>
              </div>
              <div className="border-t border-gray-100 pt-5">
                <GroupTitle>Connect with us</GroupTitle>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="YouTube URL" name="youtube_url" defaultValue={s.youtube_url} />
                  <Field label="WhatsApp URL" name="whatsapp_url" defaultValue={s.whatsapp_url} />
                  <Field label="Instagram URL" name="instagram_url" defaultValue={s.instagram_url} />
                  <Field label="Telegram URL" name="telegram_url" defaultValue={s.telegram_url} />
                </div>
              </div>
            </SettingsSection>

            <SettingsSection id="alerts" icon={Bell} title="Order alerts" description="Every new order sends an alert email. You can change the address any time; no redeploy needed.">
              <div>
                <Field
                  label="Email for new-order alerts"
                  name="order_notify_email"
                  type="text"
                  autoComplete="off"
                  defaultValue={adminRow?.order_notify_email ?? ""}
                  placeholder="you@example.com, partner@example.com"
                />
                <p className="mt-1 text-xs text-gray-500">
                  Separate several addresses with commas (up to {MAX_NOTIFY_RECIPIENTS}). Leave empty to turn alerts off.
                </p>
              </div>
            </SettingsSection>

            <SettingsSection id="delivery" icon={Truck} title="Delivery charges" description="Charges and estimates shown in the cart and at checkout.">
              <div>
                <GroupTitle>Standard delivery</GroupTitle>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Shipping charge" name="shipping_flat_rate" type="number" min="0" step="1" lead="₹" defaultValue={s.shipping_flat_rate} />
                  <Field label="Delivery estimate" name="standard_delivery_days" defaultValue={s.standard_delivery_days} placeholder="3-5 days" />
                </div>
              </div>
              <div className="space-y-3 border-t border-gray-100 pt-5">
                <GroupTitle>Free shipping</GroupTitle>
                <ToggleRow name="free_shipping_enabled" label="Free shipping above a threshold" defaultChecked={s.free_shipping_enabled} />
                <Field label="Free above" name="free_shipping_threshold" type="number" min="0" step="1" lead="₹" defaultValue={s.free_shipping_threshold} wrapperClass="sm:max-w-xs" />
              </div>
              <div className="space-y-3 border-t border-gray-100 pt-5">
                <GroupTitle>Express delivery</GroupTitle>
                <ToggleRow name="express_shipping_enabled" label="Offer express shipping" defaultChecked={s.express_shipping_enabled} />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Express charge" name="express_shipping_rate" type="number" min="0" step="1" lead="₹" defaultValue={s.express_shipping_rate} />
                  <Field label="Express estimate" name="express_delivery_days" defaultValue={s.express_delivery_days} placeholder="1-2 days" />
                </div>
              </div>
            </SettingsSection>

            <SettingsSection id="payments" icon={Wallet} title="Payments" description="What customers can pay with at checkout. Gateway credentials are managed separately via environment variables.">
              <div>
                <GroupTitle>Online payment</GroupTitle>
                <div className="grid gap-3 sm:grid-cols-2">
                  <ToggleRow name="upi_enabled" label="UPI" defaultChecked={s.upi_enabled} />
                  <ToggleRow name="card_enabled" label="Cards" defaultChecked={s.card_enabled} />
                </div>
              </div>
              <div className="space-y-3 border-t border-gray-100 pt-5">
                <GroupTitle>Cash on Delivery</GroupTitle>
                <ToggleRow name="cod_enabled" label="Cash on Delivery" hint="When off, COD is hidden from checkout." defaultChecked={s.cod_enabled} />
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label="Handling fee" name="cod_fee" type="number" min="0" step="1" lead="₹" defaultValue={s.cod_fee} />
                  <Field label="Minimum order" name="cod_min_order" type="number" min="0" step="1" lead="₹" defaultValue={s.cod_min_order ?? ""} placeholder="No minimum" />
                  <Field label="Maximum order" name="cod_max_order" type="number" min="0" step="1" lead="₹" defaultValue={s.cod_max_order ?? ""} placeholder="No maximum" />
                </div>
              </div>
            </SettingsSection>

            <SettingsSection
              id="preorders"
              icon={CalendarClock}
              title="Pre-order payments"
              description="Payment modes for pre-order books. At least one must stay on."
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <ToggleRow name="preorder_online_enabled" label="Online payment" hint="UPI, Cards, NetBanking" defaultChecked={s.preorder_online_enabled} />
                <ToggleRow name="preorder_cod_enabled" label="Cash on Delivery" hint="For pre-order books" defaultChecked={s.preorder_cod_enabled} />
              </div>
              <p className="rounded-lg bg-amber-50 px-4 py-3 text-xs text-amber-800 ring-1 ring-amber-200">
                These sit on top of the general payment settings: Online stays off if UPI and Cards are both off, and Cash on
                Delivery still follows its order limits and handling fee.
              </p>
            </SettingsSection>

            <SettingsSection id="homepage" icon={Home} title="Homepage" description="Optional sections and the numbers shown on the home page.">
              <ToggleRow name="whats_new_enabled" label={<>&quot;What&apos;s New&quot; carousel &amp; Latest Updates panel</>} defaultChecked={s.whats_new_enabled} />
              <div className="border-t border-gray-100 pt-5">
                <GroupTitle>Stats under the banner and in the trust ticker</GroupTitle>
                <div className="grid gap-3 sm:grid-cols-2">
                  {([1, 2, 3, 4] as const).map((n) => (
                    <div key={n} className="flex gap-2 rounded-lg border border-gray-200 bg-gray-50/60 p-3">
                      <Field label="Value" name={`hero_stat${n}_value`} defaultValue={s[`hero_stat${n}_value`]} wrapperClass="w-24 shrink-0" />
                      <Field label={`Label ${n}`} name={`hero_stat${n}_label`} defaultValue={s[`hero_stat${n}_label`]} wrapperClass="min-w-0 flex-1" />
                    </div>
                  ))}
                </div>
              </div>
            </SettingsSection>
          </SettingsForm>
          <ShippingDefaultsForm defaults={parseShippingDefaults(shipping?.shipping_defaults)} books={books ?? []} iccReady={Boolean(iccConfig())} />
        </div>
      </div>
    </div>
  );
}
