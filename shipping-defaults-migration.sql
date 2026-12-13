-- Default parcel size, weight and books for new shipments. Editable in Admin > Settings > Shipping defaults.
-- Kept in admin_settings, which only admins can read or write. Run order-notify-migration.sql first.
alter table public.admin_settings add column if not exists shipping_defaults jsonb;
