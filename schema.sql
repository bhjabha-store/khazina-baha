-- خزينة بهاء: database schema (run once in the new Supabase project)
create table if not exists public.tx (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  tx_date date not null default current_date,
  asset text not null check (asset in ('gold','usd','lyd')),
  kind text not null check (kind in ('buy','sell','in','out')),
  karat int check (karat in (18,21,24)),
  condition text check (condition in ('new','used','scrap')),
  usd_type text check (usd_type in ('cash','card')),
  qty numeric not null check (qty > 0),
  unit_price numeric check (unit_price >= 0),
  total_lyd numeric not null check (total_lyd >= 0),
  note text,
  item text,
  funding text,
  from_balance boolean not null default true,
  constraint tx_shape check (
    (asset = 'gold' and kind in ('buy','sell') and condition is not null and unit_price is not null) or
    (asset = 'usd'  and kind in ('buy','sell') and usd_type is not null and unit_price is not null) or
    (asset = 'lyd'  and kind in ('in','out'))
  )
);
create index if not exists tx_user_date on public.tx (user_id, tx_date, created_at);

create table if not exists public.prices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  gold18 numeric check (gold18 >= 0),
  gold21 numeric check (gold21 >= 0),
  gold24 numeric check (gold24 >= 0),
  usd_cash numeric check (usd_cash >= 0),
  usd_card numeric check (usd_card >= 0)
);
create index if not exists prices_user_time on public.prices (user_id, created_at desc);

alter table public.tx enable row level security;
alter table public.prices enable row level security;

create policy "own tx" on public.tx for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own prices" on public.prices for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.tx, public.prices from anon;
grant select, insert, update, delete on public.tx, public.prices to authenticated;
