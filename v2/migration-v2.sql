-- خزينة بهاء v2: piece name, value before discount, where the money came from / went to.
-- Run only after Baha approves (his rule: ask before any change in Supabase).
alter table public.tx
  add column if not exists item text,
  add column if not exists gross_lyd numeric check (gross_lyd >= 0),
  add column if not exists funding text,
  add column if not exists from_balance boolean not null default true;

-- karat becomes optional for gold (older pieces where the karat isn't known)
alter table public.tx drop constraint if exists tx_shape;
alter table public.tx add constraint tx_shape check (
  (asset = 'gold' and kind in ('buy','sell') and condition is not null and unit_price is not null) or
  (asset = 'usd'  and kind in ('buy','sell') and usd_type is not null and unit_price is not null) or
  (asset = 'lyd'  and kind in ('in','out'))
);
