export type CategoryKey = 'cyber' | 'printing' | 'graphics' | 'passport' | 'stationery';
export type ItemType = 'service' | 'product';
export type PaymentMethod = 'cash' | 'mpesa' | 'split';
export type SaleStatus = 'completed' | 'voided';
export type JobStatus = 'pending' | 'in_progress' | 'ready' | 'collected' | 'cancelled';
export type UserRole = 'admin' | 'staff';
export type ReportInterval = 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'annual' | 'all';
export type ExpensePaymentMethod = 'cash' | 'mpesa' | 'bank';
export type ExpenseCategory =
  | 'utilities'
  | 'internet'
  | 'rent'
  | 'supplies'
  | 'printing_consumables'
  | 'salaries'
  | 'maintenance'
  | 'transport'
  | 'other';

export interface ExpenseCategoryMeta {
  key: ExpenseCategory;
  label: string;
  badgeClass: string;
}

export const EXPENSE_CATEGORIES: ExpenseCategoryMeta[] = [
  { key: 'utilities', label: 'Electricity / KPLC & Water', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  { key: 'internet', label: 'Internet / Wi-Fi Fiber', badgeClass: 'bg-sky-50 text-sky-800 border-sky-200' },
  { key: 'rent', label: 'Shop Rent', badgeClass: 'bg-purple-50 text-purple-800 border-purple-200' },
  { key: 'printing_consumables', label: 'Toner, Ink & Print Paper', badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  { key: 'supplies', label: 'Stationery Restock / Supplies', badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  { key: 'salaries', label: 'Staff Salaries & Wages', badgeClass: 'bg-pink-50 text-pink-800 border-pink-200' },
  { key: 'maintenance', label: 'Printer / PC Repairs', badgeClass: 'bg-orange-50 text-orange-800 border-orange-200' },
  { key: 'transport', label: 'Transport & Delivery', badgeClass: 'bg-teal-50 text-teal-800 border-teal-200' },
  { key: 'other', label: 'Petty Cash / Other Bills', badgeClass: 'bg-slate-100 text-slate-700 border-slate-200' },
];

export const EXPENSE_CATEGORY_MAP: Record<ExpenseCategory, ExpenseCategoryMeta> = Object.fromEntries(
  EXPENSE_CATEGORIES.map((c) => [c.key, c])
) as Record<ExpenseCategory, ExpenseCategoryMeta>;

export interface Expense {
  id: string;
  expense_no: string;
  title: string;
  category: ExpenseCategory;
  amount: number;
  payment_method: ExpensePaymentMethod;
  mpesa_code?: string | null;
  paid_to?: string | null;
  recorded_by: string;
  notes?: string | null;
  expense_date: string;
  created_at: string;
}

export interface StaffProfile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  created_at?: string;
}

export interface ReorderLine {
  item: CatalogItem;
  orderQty: number;
}

export interface CategoryMeta {
  key: CategoryKey;
  label: string;
  shortLabel: string;
  colorClass: string;
  badgeClass: string;
}

export const CATEGORIES: CategoryMeta[] = [
  {
    key: 'cyber',
    label: 'Cyber & Online',
    shortLabel: 'Cyber',
    colorClass: 'from-sky-500 to-blue-600',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  {
    key: 'printing',
    label: 'Printing & Copy',
    shortLabel: 'Print/Copy',
    colorClass: 'from-indigo-500 to-violet-600',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  {
    key: 'graphics',
    label: 'Graphics Design',
    shortLabel: 'Graphics',
    colorClass: 'from-fuchsia-500 to-pink-600',
    badgeClass: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200',
  },
  {
    key: 'passport',
    label: 'Passport Photos',
    shortLabel: 'Passport',
    colorClass: 'from-amber-500 to-orange-600',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  {
    key: 'stationery',
    label: 'Stationeries',
    shortLabel: 'Stationery',
    colorClass: 'from-emerald-500 to-teal-600',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
];

export const CATEGORY_MAP: Record<CategoryKey, CategoryMeta> = Object.fromEntries(
  CATEGORIES.map((c) => [c.key, c])
) as Record<CategoryKey, CategoryMeta>;

export interface ShopSettings {
  id?: string;
  shop_name: string;
  tagline: string;
  location: string;
  phone: string;
  mpesa_type: 'Till' | 'Paybill' | 'Send Money';
  mpesa_number: string;
  mpesa_account: string;
  receipt_footer: string;
}

export interface CatalogItem {
  id: string;
  name: string;
  sku: string;
  category: CategoryKey;
  item_type: ItemType;
  price: number;
  cost_price: number;
  unit: string;
  stock_qty: number;
  low_stock_threshold: number;
  allow_custom_price: boolean;
  is_active: boolean;
}

export interface CartLine {
  lineId: string;
  catalog_item_id: string | null;
  name: string;
  category: CategoryKey;
  item_type: ItemType;
  unit: string;
  quantity: number;
  unit_price: number;
  cost_price: number;
  notes?: string;
  max_stock?: number;
}

export interface SaleItem {
  id?: string;
  sale_id?: string;
  catalog_item_id: string | null;
  item_name: string;
  category: CategoryKey;
  item_type: ItemType;
  quantity: number;
  unit_price: number;
  cost_price: number;
  line_total: number;
  notes?: string | null;
}

export interface Sale {
  id: string;
  receipt_no: string;
  cashier_name: string;
  customer_name?: string | null;
  customer_phone?: string | null;
  subtotal: number;
  discount: number;
  total: number;
  payment_method: PaymentMethod;
  cash_amount: number;
  mpesa_amount: number;
  amount_tendered: number;
  change_given: number;
  mpesa_code?: string | null;
  status: SaleStatus;
  notes?: string | null;
  created_at: string;
  items: SaleItem[];
}

export interface JobOrder {
  id: string;
  job_no: string;
  customer_name: string;
  customer_phone?: string | null;
  category: 'graphics' | 'printing' | 'passport' | 'cyber';
  title: string;
  details?: string | null;
  total_amount: number;
  deposit_paid: number;
  mpesa_code?: string | null;
  status: JobStatus;
  due_date?: string | null;
  created_at: string;
}

export interface NewSalePayload {
  cashier_name: string;
  customer_name?: string;
  customer_phone?: string;
  subtotal: number;
  discount: number;
  total: number;
  payment_method: PaymentMethod;
  cash_amount: number;
  mpesa_amount: number;
  amount_tendered: number;
  change_given: number;
  mpesa_code?: string;
  notes?: string;
  items: SaleItem[];
}
