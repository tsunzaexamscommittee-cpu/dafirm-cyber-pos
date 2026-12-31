-- ============================================================================
-- Cyber Café & Stationery POS (Kenya) — Supabase PostgreSQL Schema & Seed Data
-- Run this entire script in your Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

-- 1. Shop Settings
create table if not exists public.shop_settings (
  id uuid primary key default gen_random_uuid(),
  shop_name text not null default 'Karibu Cyber & Stationery',
  tagline text not null default 'Cyber Services • Printing • Graphics • Passport Photos • Stationeries',
  location text not null default 'Nairobi, Kenya',
  phone text not null default '+254 700 000 000',
  mpesa_type text not null default 'Till' check (mpesa_type in ('Till', 'Paybill', 'Send Money')),
  mpesa_number text not null default '123456',
  mpesa_account text not null default '',
  receipt_footer text not null default 'Thank you for visiting! Karibu tena.',
  updated_at timestamptz not null default now()
);

-- 2. Catalog Items (Services + Stationery Products)
create table if not exists public.catalog_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sku text unique,
  category text not null check (category in ('cyber', 'printing', 'graphics', 'passport', 'stationery')),
  item_type text not null check (item_type in ('service', 'product')),
  price numeric(12, 2) not null check (price >= 0),
  cost_price numeric(12, 2) not null default 0 check (cost_price >= 0),
  unit text not null default 'pcs',
  stock_qty integer not null default 0,
  low_stock_threshold integer not null default 5,
  allow_custom_price boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_catalog_items_category on public.catalog_items(category);
create index if not exists idx_catalog_items_active on public.catalog_items(is_active);

-- 3. Sales Header
create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  receipt_no text not null unique,
  cashier_name text not null default 'Cashier',
  customer_name text,
  customer_phone text,
  subtotal numeric(12, 2) not null check (subtotal >= 0),
  discount numeric(12, 2) not null default 0 check (discount >= 0),
  total numeric(12, 2) not null check (total >= 0),
  payment_method text not null check (payment_method in ('cash', 'mpesa', 'split')),
  cash_amount numeric(12, 2) not null default 0,
  mpesa_amount numeric(12, 2) not null default 0,
  amount_tendered numeric(12, 2) not null default 0,
  change_given numeric(12, 2) not null default 0,
  mpesa_code text,
  status text not null default 'completed' check (status in ('completed', 'voided')),
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_sales_created_at on public.sales(created_at desc);
create index if not exists idx_sales_payment_method on public.sales(payment_method);

-- 4. Sale Line Items
create table if not exists public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete cascade,
  catalog_item_id uuid references public.catalog_items(id) on delete set null,
  item_name text not null,
  category text not null,
  item_type text not null,
  quantity numeric(12, 2) not null check (quantity > 0),
  unit_price numeric(12, 2) not null check (unit_price >= 0),
  cost_price numeric(12, 2) not null default 0,
  line_total numeric(12, 2) not null check (line_total >= 0),
  notes text
);

create index if not exists idx_sale_items_sale_id on public.sale_items(sale_id);

-- 5. Job Orders (Graphics Design, Bulk Printing, Passport Edits, Cyber Tasks)
create table if not exists public.job_orders (
  id uuid primary key default gen_random_uuid(),
  job_no text not null unique,
  customer_name text not null,
  customer_phone text,
  category text not null check (category in ('graphics', 'printing', 'passport', 'cyber')),
  title text not null,
  details text,
  total_amount numeric(12, 2) not null default 0 check (total_amount >= 0),
  deposit_paid numeric(12, 2) not null default 0 check (deposit_paid >= 0),
  mpesa_code text,
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'ready', 'collected', 'cancelled')),
  due_date timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_job_orders_status on public.job_orders(status);

-- 6. Stock Movements (Audit trail for stationery inventory)
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  catalog_item_id uuid not null references public.catalog_items(id) on delete cascade,
  change_qty integer not null,
  reason text not null,
  reference_id text,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- Helper Function: Atomic Stock Adjustment
-- ============================================================================
create or replace function public.adjust_item_stock(
  p_item_id uuid,
  p_delta integer,
  p_reason text default 'sale',
  p_ref text default null
)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_new_qty integer;
begin
  update public.catalog_items
  set stock_qty = greatest(0, stock_qty + p_delta),
      updated_at = now()
  where id = p_item_id
    and item_type = 'product'
  returning stock_qty into v_new_qty;

  if found then
    insert into public.stock_movements (catalog_item_id, change_qty, reason, reference_id)
    values (p_item_id, p_delta, p_reason, p_ref);
  end if;

  return coalesce(v_new_qty, 0);
end;
$$;

-- ============================================================================
-- Row Level Security (RLS)
-- Allows signed-in staff (Supabase Auth -> Users) full POS access.
-- ============================================================================
alter table public.shop_settings enable row level security;
alter table public.catalog_items enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.job_orders enable row level security;
alter table public.stock_movements enable row level security;

create policy "Authenticated staff full access on shop_settings"
  on public.shop_settings for all to authenticated using (true) with check (true);

create policy "Authenticated staff full access on catalog_items"
  on public.catalog_items for all to authenticated using (true) with check (true);

create policy "Authenticated staff full access on sales"
  on public.sales for all to authenticated using (true) with check (true);

create policy "Authenticated staff full access on sale_items"
  on public.sale_items for all to authenticated using (true) with check (true);

create policy "Authenticated staff full access on job_orders"
  on public.job_orders for all to authenticated using (true) with check (true);

create policy "Authenticated staff full access on stock_movements"
  on public.stock_movements for all to authenticated using (true) with check (true);

-- ============================================================================
-- Seed Data: Default Shop Settings + Kenyan Cyber & Stationery Catalog
-- ============================================================================
insert into public.shop_settings (shop_name, tagline, location, phone, mpesa_type, mpesa_number, receipt_footer)
select
  'Karibu Cyber & Stationery',
  'Cyber Services • Printing • Graphics • Passport Photos • Stationeries',
  'Nairobi, Kenya',
  '+254 712 345 678',
  'Till',
  '543210',
  'Asante! Thank you for choosing Karibu Cyber & Stationery.'
where not exists (select 1 from public.shop_settings);

insert into public.catalog_items (name, sku, category, item_type, price, cost_price, unit, stock_qty, low_stock_threshold, allow_custom_price)
values
  -- Cyber & Online Services (Kenya)
  ('Internet Browsing (30 Mins)', 'CYB-001', 'cyber', 'service', 30, 0, '30min', 0, 0, true),
  ('Internet Browsing (1 Hour)', 'CYB-002', 'cyber', 'service', 60, 0, 'hr', 0, 0, true),
  ('KRA Nil Returns Filing', 'CYB-003', 'cyber', 'service', 100, 0, 'service', 0, 0, false),
  ('KRA PIN Registration / Retrieval', 'CYB-004', 'cyber', 'service', 200, 0, 'service', 0, 0, false),
  ('eCitizen Service Assistance', 'CYB-005', 'cyber', 'service', 200, 0, 'service', 0, 0, true),
  ('Good Conduct Application', 'CYB-006', 'cyber', 'service', 300, 0, 'service', 0, 0, false),
  ('SHA / NSSF / HELB Portal Service', 'CYB-007', 'cyber', 'service', 150, 0, 'service', 0, 0, true),
  ('Document Scanning & Email', 'CYB-008', 'cyber', 'service', 30, 0, 'page', 0, 0, false),
  ('CV Typing & Formatting', 'CYB-009', 'cyber', 'service', 150, 0, 'page', 0, 0, true),

  -- Printing, Photocopy, Binding & Lamination
  ('B&W Photocopy (A4)', 'PRT-001', 'printing', 'service', 5, 1, 'page', 0, 0, false),
  ('B&W Printing (A4)', 'PRT-002', 'printing', 'service', 10, 2, 'page', 0, 0, false),
  ('Color Printing (A4)', 'PRT-003', 'printing', 'service', 30, 8, 'page', 0, 0, false),
  ('Color Photocopy (A4)', 'PRT-004', 'printing', 'service', 20, 6, 'page', 0, 0, false),
  ('A3 Printing / Photocopy', 'PRT-005', 'printing', 'service', 50, 12, 'page', 0, 0, false),
  ('Spiral Binding (Standard)', 'PRT-006', 'printing', 'service', 100, 25, 'book', 0, 0, true),
  ('A4 Lamination', 'PRT-007', 'printing', 'service', 50, 15, 'sheet', 0, 0, false),
  ('ID / Card Lamination', 'PRT-008', 'printing', 'service', 30, 8, 'card', 0, 0, false),

  -- Graphics Design
  ('Poster / Flyer Design', 'GFX-001', 'graphics', 'service', 500, 0, 'job', 0, 0, true),
  ('Business Card Design', 'GFX-002', 'graphics', 'service', 400, 0, 'job', 0, 0, true),
  ('Logo Design', 'GFX-003', 'graphics', 'service', 1500, 0, 'job', 0, 0, true),
  ('Banner / Roll-up Design', 'GFX-004', 'graphics', 'service', 1000, 0, 'job', 0, 0, true),
  ('Invitation / Program Design', 'GFX-005', 'graphics', 'service', 500, 0, 'job', 0, 0, true),

  -- Passport Photos
  ('Passport Photos (2 Copies)', 'PAS-001', 'passport', 'service', 100, 20, 'set', 0, 0, false),
  ('Passport Photos (4 Copies)', 'PAS-002', 'passport', 'service', 150, 30, 'set', 0, 0, false),
  ('Passport Photos (6 Copies)', 'PAS-003', 'passport', 'service', 200, 40, 'set', 0, 0, false),
  ('Digital Passport Softcopy (eCitizen/VISA)', 'PAS-004', 'passport', 'service', 100, 0, 'file', 0, 0, false),

  -- Stationeries (Stock-tracked Products)
  ('Bic Ballpoint Pen (Blue/Black)', 'STN-001', 'stationery', 'product', 20, 12, 'pcs', 120, 20, false),
  ('A4 Exercise Book (200 Pages)', 'STN-002', 'stationery', 'product', 120, 85, 'pcs', 45, 10, false),
  ('A4 Exercise Book (120 Pages)', 'STN-003', 'stationery', 'product', 75, 50, 'pcs', 60, 10, false),
  ('A4 Photocopy Paper Rim (500 Sheets)', 'STN-004', 'stationery', 'product', 850, 680, 'rim', 15, 4, false),
  ('Spring File (Plastic)', 'STN-005', 'stationery', 'product', 80, 50, 'pcs', 35, 8, false),
  ('A4 Brown Envelope', 'STN-006', 'stationery', 'product', 20, 10, 'pcs', 80, 15, false),
  ('DL / Letter Envelope', 'STN-007', 'stationery', 'product', 10, 5, 'pcs', 100, 20, false),
  ('HB Pencil with Eraser', 'STN-008', 'stationery', 'product', 15, 8, 'pcs', 75, 15, false),
  ('30cm Clear Ruler', 'STN-009', 'stationery', 'product', 40, 22, 'pcs', 30, 6, false),
  ('Permanent Marker', 'STN-010', 'stationery', 'product', 60, 35, 'pcs', 25, 6, false),
  ('Glue Stick (21g)', 'STN-011', 'stationery', 'product', 80, 50, 'pcs', 18, 5, false),
  ('USB Flash Drive 16GB', 'STN-012', 'stationery', 'product', 650, 450, 'pcs', 10, 3, false)
on conflict (sku) do nothing;
