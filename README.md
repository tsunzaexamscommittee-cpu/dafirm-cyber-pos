# Cyber & Stationery POS (Kenya)

A modern Point of Sale (POS) web application built with **HTML**, **Tailwind CSS**, **TypeScript**, and **Supabase (PostgreSQL)** tailored for Kenyan cyber cafés, printing & photocopy shops, graphics design studios, passport photo booths, and stationery shops.

## Key Features
- **Kenyan Cyber & Stationery Catalog**: Pre-loaded with KRA iTax, eCitizen, Good Conduct, SHA/HELB, B&W/Color Print & Photocopy, Spiral Binding, Lamination, Graphics Design, Passport Photos, and Stationery items.
- **M-Pesa, Cash & Split Payments**: Supports Cash (with quick KSh 50/100/200/500/1000 note buttons and automatic change), M-Pesa (with transaction code logging & Till/Paybill display), and Split payments.
- **80mm Thermal Receipt Printing**: Clean printable receipt layout with business info, M-Pesa Till/Paybill, itemized list, M-Pesa confirmation code, and change.
- **Graphics & Print Job Orders**: Track custom jobs (posters, logos, bulk binding) with customer phone, deposit paid, balance due, status workflow, and one-click **"Pay Balance in POS"**.
- **Stationery Inventory & Stock Tracking**: Automatic stock deduction on sale, low-stock alerts, stock restoration on voided sales, and quick restocking.
- **Daily Shift Reports & CSV Export**: Today vs All-Time revenue, M-Pesa vs Cash reconciliation, department revenue breakdown, and estimated profit.
- **Instant Local Demo Mode + Live Supabase Mode**: Works immediately in your browser using local storage if `.env` is not configured, and switches seamlessly to Supabase Cloud when you add your project keys.

## Quick Start (Local Development)

```bash
npm install
npm run dev
```

Open the local URL shown in the terminal (usually `http://localhost:5173`).

## Connect to Supabase Database

1. Create a free project at [supabase.com](https://supabase.com).
2. In your Supabase Dashboard, open **SQL Editor → New Query**, paste the contents of `supabase/schema.sql`, and click **Run**.
   - This creates all tables (`shop_settings`, `catalog_items`, `sales`, `sale_items`, `job_orders`, `stock_movements`), Row Level Security (RLS) policies, atomic stock adjustment RPC, and default Kenyan seed data.
3. Copy `.env.example` to `.env` and fill in your credentials from **Project Settings → API**:
   ```env
   VITE_SUPABASE_URL=https://your-project-id.supabase.co
   VITE_SUPABASE_ANON_KEY=your-anon-public-key-here
   ```
4. Restart `npm run dev` and sign in (or register your first staff account right from the login screen).
