-- Run once in the Supabase SQL editor BEFORE cancelling single books (cancel without refund). Needs
-- public.is_admin() from rls-policies-migration.sql. One row per cancellation; undoing one deletes its row.
create table if not exists public.order_cancellations (
  id text primary key,
  order_id text not null references public.orders(id) on delete cascade,
  items jsonb not null, -- [{ "order_item_id": "...", "name": "...", "quantity": 1 }]
  amount numeric not null default 0 check (amount >= 0), -- value of these books; not collected on a COD order
  created_at timestamptz default timezone('utc'::text, now()) not null
);

create index if not exists order_cancellations_order_idx on public.order_cancellations (order_id);

alter table public.order_cancellations enable row level security;
revoke all on public.order_cancellations from anon, authenticated;
-- Admins may read; only the server (service role) writes, after checking the order.
grant select on public.order_cancellations to authenticated;
grant all on public.order_cancellations to service_role;

drop policy if exists "Admins read order cancellations" on public.order_cancellations;
create policy "Admins read order cancellations" on public.order_cancellations for select to authenticated using (public.is_admin());
