-- Run once in the Supabase SQL editor to add Indian Courier Company as a second shipping partner.
-- Needs shipments-migration.sql. Existing parcels stay on iThink.
alter table public.shipments add column if not exists provider text not null default 'ithink';
alter table public.shipments add column if not exists provider_ref text;    -- the order id we gave the partner
alter table public.shipments add column if not exists checked_at timestamptz; -- last time tracking was asked for

alter table public.shipments drop constraint if exists shipments_provider_check;
alter table public.shipments add constraint shipments_provider_check check (provider in ('ithink', 'icc'));

create index if not exists shipments_provider_open_idx on public.shipments (provider, checked_at) where delivery_status <> 'delivered';
