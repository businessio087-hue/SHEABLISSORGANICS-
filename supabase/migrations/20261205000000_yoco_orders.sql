create table if not exists public.yoco_orders (
  id uuid primary key default gen_random_uuid(),
  order_id text not null unique,
  reference_number text not null unique,
  checkout_id text unique,
  payment_id text,
  provider_event_id text,
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'failed', 'checkout_error', 'amount_mismatch')),
  amount_cents integer not null check (amount_cents >= 200),
  currency char(3) not null default 'ZAR',
  customer_name text not null,
  customer_email text not null,
  customer_phone text not null,
  delivery_address text not null,
  items jsonb not null,
  provider_mode text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.yoco_orders enable row level security;
