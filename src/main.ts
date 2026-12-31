import './style.css';
import { createIcons, icons } from 'lucide';
import { repo } from './store';
import { isSupabaseConfigured } from './supabaseClient';
import {
  CATEGORIES,
  CATEGORY_MAP,
  EXPENSE_CATEGORIES,
  type CartLine,
  type CatalogItem,
  type CategoryKey,
  type Expense,
  type ExpenseCategory,
  type ExpensePaymentMethod,
  type JobOrder,
  type JobStatus,
  type PaymentMethod,
  type ReorderLine,
  type ReportInterval,
  type Sale,
  type ShopSettings,
  type StaffProfile,
  type UserRole,
} from './types';
import { DEFAULT_SETTINGS } from './seedData';
import {
  escapeHtml,
  exportExpensesCSV,
  exportReorderListCSV,
  exportSalesCSV,
  formatDateTime,
  formatKES,
  formatReorderWhatsAppText,
} from './utils';
import { printReceipt, printReorderList, renderReceiptHtml } from './receipt';
import { exportReorderListPDF } from './orderPdf';
import { renderAdminReportsView, renderBillsView } from './reportsView';

type TabKey = 'pos' | 'jobs' | 'services' | 'stock' | 'bills' | 'reports' | 'settings';

interface AppState {
  loading: boolean;
  isAuthenticated: boolean;
  userId: string;
  userEmail: string;
  userRole: UserRole;
  cashierName: string;
  activeTab: TabKey;
  settings: ShopSettings;
  catalog: CatalogItem[];
  sales: Sale[];
  jobs: JobOrder[];
  expenses: Expense[];
  staffProfiles: StaffProfile[];

  // POS Register state
  posGroup: 'all' | 'service' | 'product';
  selectedCategory: CategoryKey | 'all';
  searchQuery: string;
  cart: CartLine[];
  discount: number;

  // Services tab state
  serviceCategoryFilter: CategoryKey | 'all';
  serviceSearch: string;

  // Stock tab state
  stockFilter: 'all' | 'low_stock' | 'out_of_stock';
  stockSearch: string;

  // Bills tab state
  billsPeriod: 'today' | 'all';
  billsSearch: string;

  // Reports filter
  reportInterval: ReportInterval;
  reportMethod: 'all' | PaymentMethod;
  reportSearch: string;

  // Active modals
  modal:
    | null
    | {
        type: 'checkout';
        method: PaymentMethod;
        cashTendered: number;
        mpesaAmount: number;
        mpesaCode: string;
        customerName: string;
        customerPhone: string;
        notes: string;
      }
    | { type: 'custom_service' }
    | { type: 'receipt_preview'; sale: Sale }
    | { type: 'item_form'; item?: CatalogItem; defaultType: 'service' | 'product' }
    | { type: 'restock'; item: CatalogItem }
    | { type: 'reorder_list'; lines: ReorderLine[] }
    | { type: 'expense_form' }
    | { type: 'job_form' };

  toast: { message: string; kind: 'success' | 'error' | 'info' } | null;
}

const state: AppState = {
  loading: true,
  isAuthenticated: !isSupabaseConfigured,
  userId: isSupabaseConfigured ? '' : 'demo-user',
  userEmail: isSupabaseConfigured ? '' : 'demo@karibucyber.co.ke',
  userRole: isSupabaseConfigured ? 'staff' : 'admin',
  cashierName: localStorage.getItem('cyberpos_cashier_name') || 'Staff',
  activeTab: 'pos',
  settings: DEFAULT_SETTINGS,
  catalog: [],
  sales: [],
  jobs: [],
  expenses: [],
  staffProfiles: [],

  posGroup: 'all',
  selectedCategory: 'all',
  searchQuery: '',
  cart: [],
  discount: 0,

  serviceCategoryFilter: 'all',
  serviceSearch: '',

  stockFilter: 'all',
  stockSearch: '',

  billsPeriod: 'today',
  billsSearch: '',

  reportInterval: 'daily',
  reportMethod: 'all',
  reportSearch: '',

  modal: null,
  toast: null,
};

function isAdmin(): boolean {
  return state.userRole === 'admin';
}

let toastTimer: number | null = null;

function showToast(message: string, kind: 'success' | 'error' | 'info' = 'success') {
  state.toast = { message, kind };
  render();
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    state.toast = null;
    render();
  }, 3500);
}

async function loadAllData() {
  state.loading = true;
  render();
  try {
    const profile = await repo.ensureStaffProfile(state.userId, state.userEmail);
    state.userRole = profile.role;
    state.cashierName = profile.full_name || state.cashierName;
    localStorage.setItem('cyberpos_cashier_name', state.cashierName);

    const [settings, catalog, sales, jobs, expenses, staffProfiles] = await Promise.all([
      repo.getSettings(),
      repo.getCatalog(),
      repo.getSales(),
      repo.getJobOrders(),
      repo.getExpenses(),
      repo.getStaffProfiles(),
    ]);
    state.settings = settings;
    state.catalog = catalog;
    state.sales = sales;
    state.jobs = jobs;
    state.expenses = expenses;
    state.staffProfiles = staffProfiles;
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Failed to load data', 'error');
  } finally {
    state.loading = false;
    render();
  }
}

async function bootstrap() {
  if (isSupabaseConfigured) {
    const session = await repo.getSession();
    if (session && 'user' in session && session.user) {
      state.isAuthenticated = true;
      state.userId = session.user.id;
      state.userEmail = session.user.email || '';
      await loadAllData();
      return;
    } else {
      state.isAuthenticated = false;
      state.loading = false;
      render();
      return;
    }
  }
  await loadAllData();
}

// ============================================================================
// Cart & Reorder Helpers
// ============================================================================
function getCartSubtotal(): number {
  return state.cart.reduce((sum, line) => sum + line.quantity * line.unit_price, 0);
}

function getCartTotal(): number {
  const effectiveDiscount = isAdmin() ? Math.max(0, state.discount) : 0;
  return Math.max(0, getCartSubtotal() - effectiveDiscount);
}

function addItemToCart(item: CatalogItem) {
  if (item.item_type === 'product' && item.stock_qty <= 0) {
    showToast(`${item.name} is out of stock! Restock in the Stock tab first.`, 'error');
    return;
  }

  const existing = state.cart.find(
    (line) => line.catalog_item_id === item.id && !line.notes && line.unit_price === item.price
  );

  if (existing) {
    if (item.item_type === 'product' && existing.quantity + 1 > item.stock_qty) {
      showToast(`Only ${item.stock_qty} ${item.unit} left in stock.`, 'error');
      return;
    }
    existing.quantity += 1;
  } else {
    state.cart.push({
      lineId: `line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      catalog_item_id: item.id,
      name: item.name,
      category: item.category,
      item_type: item.item_type,
      unit: item.unit,
      quantity: 1,
      unit_price: item.price,
      cost_price: item.cost_price,
      max_stock: item.item_type === 'product' ? item.stock_qty : undefined,
    });
  }
  render();
}

function addCustomLineToCart(
  name: string,
  category: CategoryKey,
  price: number,
  quantity: number,
  notes?: string
) {
  state.cart.push({
    lineId: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    catalog_item_id: null,
    name,
    category,
    item_type: 'service',
    unit: 'job',
    quantity,
    unit_price: price,
    cost_price: 0,
    notes,
  });
  state.modal = null;
  state.activeTab = 'pos';
  showToast(`Added "${name}" to cart`);
}

function updateCartQty(lineId: string, delta: number) {
  const line = state.cart.find((l) => l.lineId === lineId);
  if (!line) return;
  const nextQty = line.quantity + delta;
  if (nextQty <= 0) {
    state.cart = state.cart.filter((l) => l.lineId !== lineId);
  } else if (line.max_stock !== undefined && nextQty > line.max_stock) {
    showToast(`Only ${line.max_stock} available in stock.`, 'error');
    return;
  } else {
    line.quantity = nextQty;
  }
  render();
}

function openCheckoutModal() {
  if (state.cart.length === 0) {
    showToast('Add at least one service or stock item to cart first.', 'info');
    return;
  }
  const total = getCartTotal();
  state.modal = {
    type: 'checkout',
    method: 'mpesa',
    cashTendered: total,
    mpesaAmount: total,
    mpesaCode: '',
    customerName: '',
    customerPhone: '',
    notes: '',
  };
  render();
}

function openReorderListModal() {
  const lowItems = state.catalog
    .filter((i) => i.item_type === 'product' && i.stock_qty <= i.low_stock_threshold)
    .sort((a, b) => a.stock_qty - b.stock_qty);

  const lines: ReorderLine[] = lowItems.map((item) => ({
    item,
    orderQty: Math.max(item.low_stock_threshold * 2 - item.stock_qty, 10),
  }));

  state.modal = { type: 'reorder_list', lines };
  render();
}

// ============================================================================
// Rendering
// ============================================================================
function renderAuthScreen(): string {
  return `
    <div class="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-950 via-blue-950 to-sky-950 p-4">
      <div class="w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden border border-slate-200">
        <div class="h-1.5 dafirm-accent-bar"></div>
        <div class="p-8">
          <div class="text-center mb-6">
            <img src="/logo.jpeg" alt="Dafirm Cyber Logo"
              class="h-20 w-auto mx-auto object-contain mb-3" />
            <p class="text-xs font-semibold uppercase tracking-wider text-sky-700">POS &amp; Stationery Management</p>
          </div>

          <form id="auth-form" class="space-y-4">
            <div>
              <label class="block text-xs font-semibold text-slate-600 uppercase mb-1">Username or Email</label>
              <input name="email" type="text" required placeholder="e.g. cashier or admin@yourcyber.co.ke"
                class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:border-sky-500 focus:ring-2 focus:ring-sky-200 outline-none text-sm" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-600 uppercase mb-1">Password</label>
              <input name="password" type="password" required minlength="6" placeholder="Enter password"
                class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:border-sky-500 focus:ring-2 focus:ring-sky-200 outline-none text-sm" />
            </div>
            <div class="pt-2">
              <button type="submit"
                class="w-full bg-gradient-to-r from-blue-700 to-sky-600 hover:from-blue-800 hover:to-sky-700 text-white font-bold py-2.5 rounded-xl shadow-md shadow-sky-600/20 transition cursor-pointer">
                Sign In
              </button>
            </div>
          </form>

          <p class="text-xs text-slate-500 mt-5 text-center leading-relaxed">
            Authorized staff only. Contact your shop Admin if you need login credentials.
          </p>
        </div>
      </div>
    </div>
  `;
}

function renderHeader(): string {
  const lowStockCount = state.catalog.filter(
    (i) => i.item_type === 'product' && i.stock_qty <= i.low_stock_threshold
  ).length;
  const activeJobsCount = state.jobs.filter(
    (j) => j.status === 'pending' || j.status === 'in_progress' || j.status === 'ready'
  ).length;

  const navBtn = (tab: TabKey, label: string, icon: string, badge?: number, badgeColor = 'bg-orange-500') => {
    const active = state.activeTab === tab;
    return `
      <button data-nav="${tab}" class="relative flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold transition cursor-pointer ${
        active
          ? 'bg-gradient-to-r from-blue-700 to-sky-600 text-white shadow-sm shadow-sky-600/25'
          : 'text-slate-600 hover:bg-sky-50 hover:text-blue-900'
      }">
        <i data-lucide="${icon}" class="w-4 h-4"></i>
        <span class="hidden md:inline">${label}</span>
        ${
          badge && badge > 0
            ? `<span class="ml-0.5 px-1.5 py-0.5 text-[10px] font-bold rounded-full ${
                active ? 'bg-white text-blue-800' : `${badgeColor} text-white`
              }">${badge}</span>`
            : ''
        }
      </button>
    `;
  };

  return `
    <header class="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
      <div class="h-1 dafirm-accent-bar"></div>
      <div class="max-w-[1600px] mx-auto px-4 py-2 flex items-center justify-between gap-2">
        <div class="flex items-center gap-3 min-w-0">
          <img src="/logo.jpeg" alt="Dafirm Cyber Logo"
            class="h-10 w-auto object-contain shrink-0 rounded-lg" />
          <div class="min-w-0 hidden sm:block">
            <h1 class="text-sm font-extrabold text-slate-900 truncate tracking-tight">${escapeHtml(state.settings.shop_name)}</h1>
            <div class="flex items-center gap-2 text-[11px] text-slate-500">
              <span class="inline-flex items-center gap-1 font-medium ${
                isSupabaseConfigured ? 'text-sky-700' : 'text-amber-700'
              }">
                <span class="w-1.5 h-1.5 rounded-full ${
                  isSupabaseConfigured ? 'bg-sky-500' : 'bg-amber-500'
                }"></span>
                ${isSupabaseConfigured ? 'Live' : 'Demo'}
              </span>
              <span class="hidden xl:inline">&bull;</span>
              <span class="hidden xl:inline font-medium text-slate-600">M-Pesa ${escapeHtml(
                state.settings.mpesa_type
              )}: ${escapeHtml(state.settings.mpesa_number)}</span>
            </div>
          </div>
        </div>

        <nav class="flex items-center gap-1">
          ${navBtn('pos', 'POS', 'shopping-cart')}
          ${navBtn('services', 'Services', 'sparkles')}
          ${navBtn('stock', 'Stock', 'package', lowStockCount, 'bg-amber-500')}
          ${navBtn('bills', 'Bills', 'receipt-text')}
          ${navBtn('jobs', 'Jobs', 'briefcase', activeJobsCount, 'bg-indigo-600')}
          ${isAdmin() ? navBtn('reports', 'Reports', 'bar-chart-3') : ''}
          ${isAdmin() ? navBtn('settings', 'Settings', 'settings') : ''}
        </nav>

        <div class="flex items-center gap-2 pl-2 border-l border-slate-200">
          <div class="hidden sm:block text-right">
            <div class="flex items-center justify-end gap-1.5">
              <span class="text-xs font-semibold text-slate-800">${escapeHtml(state.cashierName)}</span>
              <span class="px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                isAdmin()
                  ? 'bg-indigo-100 text-indigo-800'
                  : 'bg-sky-100 text-sky-800'
              }">${isAdmin() ? 'Admin' : 'Sales Staff'}</span>
            </div>
            <div class="text-[10px] text-slate-500">${escapeHtml(state.userEmail)}</div>
          </div>
          ${
            isSupabaseConfigured
              ? `<button id="signout-btn" title="Sign Out" class="p-2 rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600 transition cursor-pointer">
                   <i data-lucide="log-out" class="w-4 h-4"></i>
                 </button>`
              : ''
          }
        </div>
      </div>
    </header>
  `;
}

function renderPosView(): string {
  const q = state.searchQuery.trim().toLowerCase();
  const filtered = state.catalog.filter((item) => {
    const matchGroup = state.posGroup === 'all' || item.item_type === state.posGroup;
    const matchCat = state.selectedCategory === 'all' || item.category === state.selectedCategory;
    const matchQ =
      !q ||
      (item.name || '').toLowerCase().includes(q) ||
      (item.sku || '').toLowerCase().includes(q) ||
      (item.category || '').toLowerCase().includes(q);
    return matchGroup && matchCat && matchQ;
  });

  const subtotal = getCartSubtotal();
  const total = getCartTotal();
  const totalItems = state.cart.reduce((s, l) => s + l.quantity, 0);
  const serviceCount = state.catalog.filter((i) => i.item_type === 'service').length;
  const stockCount = state.catalog.filter((i) => i.item_type === 'product').length;

  return `
    <div class="max-w-[1600px] w-full mx-auto flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 p-4">
      <!-- Left: Catalog -->
      <section class="lg:col-span-8 flex flex-col gap-3 min-h-0">
        <!-- Top Bar: Services / Stock Switch + Search + Custom Charge -->
        <div class="flex flex-col sm:flex-row gap-2">
          <div class="inline-flex bg-white border border-slate-200 rounded-xl p-1 shrink-0 shadow-xs">
            <button data-pos-group="all" class="px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
              state.posGroup === 'all' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }">All</button>
            <button data-pos-group="service" class="px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
              state.posGroup === 'service' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'
            }">Services (${serviceCount})</button>
            <button data-pos-group="product" class="px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
              state.posGroup === 'product' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100'
            }">Stock (${stockCount})</button>
          </div>

          <div class="relative flex-1">
            <i data-lucide="search" class="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"></i>
            <input id="pos-search" type="text" value="${escapeHtml(state.searchQuery)}"
              placeholder="Search KRA, photocopy, passport, poster, Bic pen, SKU..."
              class="w-full pl-10 pr-4 py-2.5 bg-white rounded-xl border border-slate-200 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 outline-none text-sm shadow-xs" />
          </div>

          ${
            isAdmin()
              ? `<button id="open-custom-service-btn"
                   class="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-xl transition cursor-pointer shrink-0 shadow-xs">
                   <i data-lucide="plus-circle" class="w-4 h-4"></i>
                   <span>Custom Charge</span>
                 </button>`
              : ''
          }
        </div>

        <!-- Category Pills -->
        <div class="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button data-cat="all" class="px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition cursor-pointer border ${
            state.selectedCategory === 'all'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
          }">All Departments</button>
          ${CATEGORIES.filter((cat) =>
            state.posGroup === 'product'
              ? cat.key === 'stationery'
              : state.posGroup === 'service'
              ? cat.key !== 'stationery'
              : true
          )
            .map((cat) => {
              const count = state.catalog.filter(
                (i) =>
                  i.category === cat.key &&
                  (state.posGroup === 'all' || i.item_type === state.posGroup)
              ).length;
              const active = state.selectedCategory === cat.key;
              return `
                <button data-cat="${cat.key}" class="px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition cursor-pointer border ${
                  active
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }">${cat.label} (${count})</button>
              `;
            })
            .join('')}
        </div>

        <!-- Catalog Grid -->
        <div class="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5 overflow-y-auto pr-1 pb-4">
          ${
            filtered.length === 0
              ? `<div class="col-span-full bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center text-slate-500">
                   <p class="font-semibold text-slate-700">No services or stock items found</p>
                   <p class="text-xs mt-1">Try another search or switch between Services and Stock.</p>
                 </div>`
              : filtered
                  .map((item) => {
                    const cat = CATEGORY_MAP[item.category];
                    const isOut = item.item_type === 'product' && item.stock_qty <= 0;
                    const isLow =
                      item.item_type === 'product' &&
                      item.stock_qty > 0 &&
                      item.stock_qty <= item.low_stock_threshold;
                    return `
                      <button data-add-item="${item.id}" ${isOut ? 'disabled' : ''}
                        class="group text-left bg-white rounded-2xl border border-slate-200 p-3.5 hover:border-emerald-400 hover:shadow-md transition flex flex-col justify-between gap-2.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
                        <div>
                          <div class="flex items-center justify-between gap-1 mb-1.5">
                            <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full border ${cat.badgeClass}">
                              ${cat.shortLabel}
                            </span>
                            ${
                              item.item_type === 'product'
                                ? `<span class="text-[10px] font-semibold px-1.5 py-0.5 rounded-md ${
                                    isOut
                                      ? 'bg-rose-100 text-rose-700'
                                      : isLow
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-slate-100 text-slate-600'
                                  }">${isOut ? 'Out' : `${item.stock_qty} left`}</span>`
                                : `<span class="text-[10px] text-slate-400 font-medium">Service</span>`
                            }
                          </div>
                          <div class="font-semibold text-sm text-slate-900 leading-snug group-hover:text-emerald-700 transition">
                            ${escapeHtml(item.name)}
                          </div>
                        </div>

                        <div class="flex items-baseline justify-between pt-1 border-t border-slate-100">
                          <span class="text-base font-extrabold text-slate-900">${formatKES(item.price)}</span>
                          <span class="text-[11px] text-slate-400">/${escapeHtml(item.unit)}</span>
                        </div>
                      </button>
                    `;
                  })
                  .join('')
          }
        </div>
      </section>

      <!-- Right: Active Cart -->
      <aside class="lg:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col overflow-hidden lg:sticky lg:top-[68px] lg:h-[calc(100vh-92px)]">
        <div class="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <div class="flex items-center gap-2">
            <i data-lucide="receipt" class="w-4 h-4 text-emerald-600"></i>
            <h2 class="font-bold text-sm text-slate-900">Current Sale</h2>
            <span class="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">${totalItems}</span>
          </div>
          ${
            state.cart.length > 0
              ? `<button id="clear-cart-btn" class="text-xs font-semibold text-rose-600 hover:text-rose-700 cursor-pointer">Clear</button>`
              : ''
          }
        </div>

        <!-- Cart Lines -->
        <div class="flex-1 overflow-y-auto divide-y divide-slate-100 px-4">
          ${
            state.cart.length === 0
              ? `<div class="h-full min-h-[220px] flex flex-col items-center justify-center text-center text-slate-400 py-10">
                   <div class="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center mb-3">
                     <i data-lucide="shopping-bag" class="w-6 h-6 text-slate-400"></i>
                   </div>
                   <p class="text-sm font-semibold text-slate-600">Cart is empty</p>
                   <p class="text-xs mt-1 max-w-[220px]">Tap any service or stationery item to start a sale.</p>
                 </div>`
              : state.cart
                  .map(
                    (line) => `
                    <div class="py-3 flex flex-col gap-2">
                      <div class="flex items-start justify-between gap-2">
                        <div class="min-w-0">
                          <div class="text-sm font-semibold text-slate-900 leading-tight">${escapeHtml(line.name)}</div>
                          ${
                            line.notes
                              ? `<div class="text-[11px] text-slate-500 mt-0.5">${escapeHtml(line.notes)}</div>`
                              : ''
                          }
                        </div>
                        <button data-remove-line="${line.lineId}" class="text-slate-400 hover:text-rose-600 p-0.5 cursor-pointer">
                          <i data-lucide="x" class="w-4 h-4"></i>
                        </button>
                      </div>

                      <div class="flex items-center justify-between gap-2">
                        <div class="flex items-center gap-1">
                          <button data-qty-dec="${line.lineId}" class="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 flex items-center justify-center cursor-pointer">-</button>
                          <input data-qty-input="${line.lineId}" type="number" min="1" step="1" value="${line.quantity}"
                            class="w-12 h-7 text-center text-xs font-bold border border-slate-200 rounded-lg outline-none focus:border-emerald-500" />
                          <button data-qty-inc="${line.lineId}" class="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 flex items-center justify-center cursor-pointer">+</button>
                        </div>

                        <div class="flex items-center gap-1.5">
                          <span class="text-[11px] text-slate-400">@</span>
                          ${
                            isAdmin()
                              ? `<input data-price-input="${line.lineId}" type="number" min="0" step="5" value="${line.unit_price}"
                                   class="w-20 h-7 px-2 text-right text-xs font-semibold border border-slate-200 rounded-lg outline-none focus:border-emerald-500" />`
                              : `<span title="Only Admin can edit prices" class="px-2 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1">
                                   <i data-lucide="lock" class="w-3 h-3 text-slate-400"></i>${formatKES(line.unit_price)}
                                 </span>`
                          }
                        </div>

                        <div class="text-sm font-bold text-slate-900 min-w-[76px] text-right">
                          ${formatKES(line.quantity * line.unit_price)}
                        </div>
                      </div>
                    </div>
                  `
                  )
                  .join('')
          }
        </div>

        <!-- Cart Footer -->
        <div class="p-4 border-t border-slate-200 bg-slate-50/80 space-y-3">
          <div class="space-y-1.5 text-sm">
            <div class="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span class="font-semibold">${formatKES(subtotal)}</span>
            </div>
            ${
              isAdmin()
                ? `<div class="flex items-center justify-between text-slate-600">
                     <span>Discount (KSh)</span>
                     <input id="cart-discount" type="number" min="0" step="5" value="${state.discount}"
                       class="w-24 px-2.5 py-1 text-right text-xs font-semibold bg-white border border-slate-200 rounded-lg outline-none focus:border-emerald-500" />
                   </div>`
                : ''
            }
            <div class="flex justify-between text-lg font-extrabold text-slate-900 pt-2 border-t border-slate-200">
              <span>Total</span>
              <span class="text-emerald-700">${formatKES(total)}</span>
            </div>
          </div>

          <button id="checkout-btn" ${state.cart.length === 0 ? 'disabled' : ''}
            class="w-full py-3.5 rounded-xl bg-gradient-to-r from-blue-700 to-sky-600 hover:from-blue-800 hover:to-sky-700 disabled:from-slate-300 disabled:to-slate-300 text-white font-bold text-sm shadow-md shadow-sky-600/20 transition flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed">
            <i data-lucide="wallet" class="w-4 h-4"></i>
            <span>Charge ${formatKES(total)}</span>
          </button>
        </div>
      </aside>
    </div>
  `;
}

function renderServicesView(): string {
  const q = state.serviceSearch.trim().toLowerCase();
  const serviceCats = CATEGORIES.filter((c) => c.key !== 'stationery');
  const services = state.catalog.filter((item) => {
    if (item.item_type !== 'service') return false;
    const matchCat =
      state.serviceCategoryFilter === 'all' || item.category === state.serviceCategoryFilter;
    const matchQ =
      !q ||
      (item.name || '').toLowerCase().includes(q) ||
      (item.sku || '').toLowerCase().includes(q) ||
      (item.category || '').toLowerCase().includes(q);
    return matchCat && matchQ;
  });

  return `
    <div class="max-w-7xl w-full mx-auto p-4 space-y-4">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div class="flex items-center gap-2">
            <h2 class="text-xl font-bold text-slate-900">Cyber, Printing, Graphics &amp; Passport Services</h2>
            ${
              !isAdmin()
                ? `<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-semibold inline-flex items-center gap-1">
                     <i data-lucide="lock" class="w-3 h-3"></i> Prices Locked (Admin Only)
                   </span>`
                : ''
            }
          </div>
          <p class="text-xs text-slate-500">All non-stock services offered at your cyber cafÃ©. ${
            isAdmin() ? 'Add new services or adjust service rates here.' : 'View current service pricing.'
          }</p>
        </div>
        ${
          isAdmin()
            ? `<button id="open-service-form-btn"
                 class="inline-flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-xl shadow-sm cursor-pointer">
                 <i data-lucide="plus" class="w-4 h-4"></i>
                 <span>Add Service</span>
               </button>`
            : ''
        }
      </div>

      <div class="flex flex-col sm:flex-row gap-2">
        <input id="service-search" type="text" value="${escapeHtml(state.serviceSearch)}"
          placeholder="Search services (KRA, photocopy, binding, poster, passport)..."
          class="flex-1 px-3.5 py-2 bg-white rounded-xl border border-slate-200 text-sm outline-none focus:border-indigo-500" />
        <div class="flex gap-1.5 overflow-x-auto">
          <button data-svc-cat="all" class="px-3 py-2 rounded-xl text-xs font-semibold border cursor-pointer whitespace-nowrap ${
            state.serviceCategoryFilter === 'all'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
          }">All Services</button>
          ${serviceCats
            .map((cat) => {
              const active = state.serviceCategoryFilter === cat.key;
              return `<button data-svc-cat="${cat.key}" class="px-3 py-2 rounded-xl text-xs font-semibold border cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
              }">${cat.shortLabel}</button>`;
            })
            .join('')}
        </div>
      </div>

      <div class="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-xs">
        <table class="w-full text-left text-sm">
          <thead class="bg-slate-50 border-b border-slate-200 text-xs text-slate-500 uppercase">
            <tr>
              <th class="px-4 py-3">Service Name</th>
              <th class="px-4 py-3">Department</th>
              <th class="px-4 py-3">Billing Unit</th>
              ${isAdmin() ? `<th class="px-4 py-3 text-right">Est. Cost</th>` : ''}
              <th class="px-4 py-3 text-right">Rate (KSh)</th>
              ${isAdmin() ? `<th class="px-4 py-3 text-right">Actions</th>` : ''}
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            ${services
              .map((item) => {
                const cat = CATEGORY_MAP[item.category];
                return `
                  <tr class="hover:bg-slate-50/70">
                    <td class="px-4 py-3">
                      <div class="font-semibold text-slate-900">${escapeHtml(item.name)}</div>
                      <div class="text-[11px] text-slate-400 font-mono">${escapeHtml(item.sku)}</div>
                    </td>
                    <td class="px-4 py-3">
                      <span class="text-xs font-semibold px-2 py-0.5 rounded-full border ${cat.badgeClass}">${cat.label}</span>
                    </td>
                    <td class="px-4 py-3 text-xs text-slate-600">per ${escapeHtml(item.unit)}</td>
                    ${
                      isAdmin()
                        ? `<td class="px-4 py-3 text-right text-slate-500">${formatKES(item.cost_price)}</td>`
                        : ''
                    }
                    <td class="px-4 py-3 text-right font-extrabold text-slate-900">${formatKES(item.price)}</td>
                    ${
                      isAdmin()
                        ? `<td class="px-4 py-3 text-right whitespace-nowrap">
                             <button data-edit-item="${item.id}" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold mr-1 cursor-pointer">Edit Price</button>
                             <button data-delete-item="${item.id}" class="p-1 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 align-middle cursor-pointer">
                               <i data-lucide="trash-2" class="w-4 h-4"></i>
                             </button>
                           </td>`
                        : ''
                    }
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderStockView(): string {
  const q = state.stockSearch.trim().toLowerCase();
  const allProducts = state.catalog.filter((i) => i.item_type === 'product');
  const lowStockItems = allProducts.filter((i) => i.stock_qty <= i.low_stock_threshold);
  const outOfStockItems = allProducts.filter((i) => i.stock_qty === 0);

  const list = allProducts.filter((item) => {
    const matchQ =
      !q || (item.name || '').toLowerCase().includes(q) || (item.sku || '').toLowerCase().includes(q);
    const matchFilter =
      state.stockFilter === 'all' ||
      (state.stockFilter === 'low_stock' && item.stock_qty <= item.low_stock_threshold) ||
      (state.stockFilter === 'out_of_stock' && item.stock_qty === 0);
    return matchQ && matchFilter;
  });

  const stockCostValue = allProducts.reduce((sum, i) => sum + i.stock_qty * i.cost_price, 0);
  const stockRetailValue = allProducts.reduce((sum, i) => sum + i.stock_qty * i.price, 0);

  return `
    <div class="max-w-7xl w-full mx-auto p-4 space-y-4">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 class="text-xl font-bold text-slate-900">Stationery Stock &amp; Restocking</h2>
          <p class="text-xs text-slate-500">
            Track physical stationery stock, restock delivered items, and generate supplier order lists for low-stock items.
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button id="open-reorder-list-btn"
            class="inline-flex items-center gap-2 px-4 py-2.5 bg-amber-500 hover:bg-amber-600 text-white text-sm font-bold rounded-xl shadow-sm cursor-pointer">
            <i data-lucide="clipboard-list" class="w-4 h-4"></i>
            <span>Generate Order List</span>
            ${
              lowStockItems.length > 0
                ? `<span class="px-1.5 py-0.5 rounded-full bg-white text-amber-700 text-xs font-extrabold">${lowStockItems.length}</span>`
                : ''
            }
          </button>
          ${
            isAdmin()
              ? `<button id="open-stock-form-btn"
                   class="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-xl shadow-sm cursor-pointer">
                   <i data-lucide="plus" class="w-4 h-4"></i>
                   <span>Add Stock Item</span>
                 </button>`
              : ''
          }
        </div>
      </div>

      <!-- Stock KPIs -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div class="bg-white rounded-2xl border border-slate-200 p-4">
          <div class="text-xs font-semibold text-slate-500">Stationery Products</div>
          <div class="text-2xl font-extrabold text-slate-900 mt-1">${allProducts.length}</div>
        </div>
        <div class="bg-white rounded-2xl border ${
          lowStockItems.length > 0 ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200'
        } p-4">
          <div class="text-xs font-semibold text-amber-800">Low Stock (Need Order)</div>
          <div class="text-2xl font-extrabold text-amber-700 mt-1">${lowStockItems.length}</div>
        </div>
        <div class="bg-white rounded-2xl border ${
          outOfStockItems.length > 0 ? 'border-rose-300 bg-rose-50/40' : 'border-slate-200'
        } p-4">
          <div class="text-xs font-semibold text-rose-700">Out of Stock</div>
          <div class="text-2xl font-extrabold text-rose-700 mt-1">${outOfStockItems.length}</div>
        </div>
        <div class="bg-white rounded-2xl border border-slate-200 p-4">
          <div class="text-xs font-semibold text-slate-500">${
            isAdmin() ? 'Stock Buying Value' : 'Total Retail Value'
          }</div>
          <div class="text-2xl font-extrabold text-emerald-700 mt-1">${formatKES(
            isAdmin() ? stockCostValue : stockRetailValue
          )}</div>
        </div>
      </div>

      <div class="flex flex-col sm:flex-row gap-2">
        <input id="stock-search" type="text" value="${escapeHtml(state.stockSearch)}"
          placeholder="Search stationery by name or SKU..."
          class="flex-1 px-3.5 py-2 bg-white rounded-xl border border-slate-200 text-sm outline-none focus:border-emerald-500" />
        <div class="flex gap-1.5">
          ${(['all', 'low_stock', 'out_of_stock'] as const)
            .map((f) => {
              const labels = { all: 'All Stock', low_stock: 'Low Stock', out_of_stock: 'Out of Stock' };
              const active = state.stockFilter === f;
              return `<button data-stock-filter="${f}" class="px-3 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
              }">${labels[f]}</button>`;
            })
            .join('')}
        </div>
      </div>

      <div class="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-xs">
        <table class="w-full text-left text-sm">
          <thead class="bg-slate-50 border-b border-slate-200 text-xs text-slate-500 uppercase">
            <tr>
              <th class="px-4 py-3">Stock Item</th>
              ${isAdmin() ? `<th class="px-4 py-3 text-right">Buying Cost</th>` : ''}
              <th class="px-4 py-3 text-right">Selling Price</th>
              <th class="px-4 py-3 text-center">In Stock</th>
              <th class="px-4 py-3 text-center">Reorder At</th>
              <th class="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            ${
              list.length === 0
                ? `<tr><td colspan="${isAdmin() ? 6 : 5}" class="px-4 py-8 text-center text-slate-500">
                     <div>No stock items match this filter.</div>
                     ${
                       state.stockFilter !== 'all' || state.stockSearch
                         ? `<button id="reset-stock-filters-btn" class="mt-2 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer">Show All Stock (${allProducts.length})</button>`
                         : ''
                     }
                   </td></tr>`
                : list
                    .map((item) => {
                      const isLow = item.stock_qty <= item.low_stock_threshold;
                      return `
                        <tr class="hover:bg-slate-50/70">
                          <td class="px-4 py-3">
                            <div class="font-semibold text-slate-900">${escapeHtml(item.name)}</div>
                            <div class="text-[11px] text-slate-400 font-mono">${escapeHtml(item.sku)} &bull; per ${escapeHtml(item.unit)}</div>
                          </td>
                          ${
                            isAdmin()
                              ? `<td class="px-4 py-3 text-right text-slate-500">${formatKES(item.cost_price)}</td>`
                              : ''
                          }
                          <td class="px-4 py-3 text-right font-bold text-slate-900">${formatKES(item.price)}</td>
                          <td class="px-4 py-3 text-center">
                            <span class="px-2.5 py-0.5 rounded-full text-xs font-bold ${
                              item.stock_qty === 0
                                ? 'bg-rose-100 text-rose-700'
                                : isLow
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-50 text-emerald-700'
                            }">${item.stock_qty} ${escapeHtml(item.unit)}</span>
                          </td>
                          <td class="px-4 py-3 text-center text-xs text-slate-500">&le; ${item.low_stock_threshold}</td>
                          <td class="px-4 py-3 text-right whitespace-nowrap">
                            <button data-restock-item="${item.id}" class="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold mr-1 cursor-pointer">+ Restock</button>
                            ${
                              isAdmin()
                                ? `<button data-edit-item="${item.id}" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold mr-1 cursor-pointer">Edit</button>
                                   <button data-delete-item="${item.id}" class="p-1 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 align-middle cursor-pointer">
                                     <i data-lucide="trash-2" class="w-4 h-4"></i>
                                   </button>`
                                : ''
                            }
                          </td>
                        </tr>
                      `;
                    })
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderJobsView(): string {
  const activeJobs = state.jobs.filter((j) => j.status !== 'collected' && j.status !== 'cancelled');
  const readyJobs = state.jobs.filter((j) => j.status === 'ready');
  const totalBalance = activeJobs.reduce(
    (s, j) => s + Math.max(0, j.total_amount - j.deposit_paid),
    0
  );

  const statusBadge = (st: JobStatus) => {
    const styles: Record<JobStatus, string> = {
      pending: 'bg-slate-100 text-slate-700',
      in_progress: 'bg-sky-100 text-sky-800',
      ready: 'bg-emerald-100 text-emerald-800',
      collected: 'bg-slate-200 text-slate-600',
      cancelled: 'bg-rose-100 text-rose-700',
    };
    const labels: Record<JobStatus, string> = {
      pending: 'Pending',
      in_progress: 'In Progress',
      ready: 'Ready for Pickup',
      collected: 'Collected',
      cancelled: 'Cancelled',
    };
    return `<span class="px-2.5 py-0.5 rounded-full text-xs font-semibold ${styles[st]}">${labels[st]}</span>`;
  };

  return `
    <div class="max-w-7xl w-full mx-auto p-4 space-y-4">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 class="text-xl font-bold text-slate-900">Graphics &amp; Print Job Orders</h2>
          <p class="text-xs text-slate-500">Track posters, logos, bulk printing, binding, and passport photo orders with deposits &amp; balances.</p>
        </div>
        <button id="open-job-form-btn"
          class="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-xl shadow-sm cursor-pointer">
          <i data-lucide="plus" class="w-4 h-4"></i>
          <span>New Job Order</span>
        </button>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div class="bg-white rounded-2xl border border-slate-200 p-4">
          <div class="text-xs font-semibold text-slate-500">Active Jobs</div>
          <div class="text-2xl font-extrabold text-slate-900 mt-1">${activeJobs.length}</div>
        </div>
        <div class="bg-white rounded-2xl border border-slate-200 p-4">
          <div class="text-xs font-semibold text-slate-500">Ready for Pickup</div>
          <div class="text-2xl font-extrabold text-emerald-700 mt-1">${readyJobs.length}</div>
        </div>
        <div class="bg-white rounded-2xl border border-slate-200 p-4">
          <div class="text-xs font-semibold text-slate-500">Pending Customer Balances</div>
          <div class="text-2xl font-extrabold text-amber-600 mt-1">${formatKES(totalBalance)}</div>
        </div>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        ${
          state.jobs.length === 0
            ? `<div class="col-span-full bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center text-slate-500">
                 No job orders yet. Click "New Job Order" to log a graphics design or bulk printing job.
               </div>`
            : state.jobs
                .map((job) => {
                  const balance = Math.max(0, job.total_amount - job.deposit_paid);
                  const cat = CATEGORY_MAP[job.category];
                  return `
                    <div class="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between gap-3 shadow-xs">
                      <div class="space-y-2">
                        <div class="flex items-center justify-between gap-2">
                          <span class="text-xs font-bold text-slate-400">${escapeHtml(job.job_no)}</span>
                          ${statusBadge(job.status)}
                        </div>
                        <div>
                          <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full border ${cat.badgeClass}">${cat.label}</span>
                          <h3 class="font-bold text-slate-900 mt-1.5">${escapeHtml(job.title)}</h3>
                          ${
                            job.details
                              ? `<p class="text-xs text-slate-600 mt-1 leading-relaxed">${escapeHtml(job.details)}</p>`
                              : ''
                          }
                        </div>
                        <div class="text-xs text-slate-600 pt-1 space-y-0.5">
                          <div><strong>Client:</strong> ${escapeHtml(job.customer_name)} ${
                            job.customer_phone ? `(${escapeHtml(job.customer_phone)})` : ''
                          }</div>
                          <div><strong>Created:</strong> ${formatDateTime(job.created_at)}</div>
                          ${job.mpesa_code ? `<div><strong>Deposit M-Pesa:</strong> ${escapeHtml(job.mpesa_code)}</div>` : ''}
                        </div>
                      </div>

                      <div class="pt-3 border-t border-slate-100 space-y-2.5">
                        <div class="grid grid-cols-3 text-center bg-slate-50 rounded-xl p-2 text-xs">
                          <div>
                            <div class="text-slate-400">Total</div>
                            <div class="font-bold text-slate-900">${formatKES(job.total_amount)}</div>
                          </div>
                          <div>
                            <div class="text-slate-400">Deposit</div>
                            <div class="font-bold text-emerald-700">${formatKES(job.deposit_paid)}</div>
                          </div>
                          <div>
                            <div class="text-slate-400">Balance</div>
                            <div class="font-bold ${balance > 0 ? 'text-rose-600' : 'text-slate-600'}">${formatKES(balance)}</div>
                          </div>
                        </div>

                        <div class="flex flex-wrap items-center gap-1.5">
                          <select data-job-status="${job.id}"
                            class="flex-1 text-xs font-semibold border border-slate-200 rounded-lg px-2 py-1.5 bg-white outline-none focus:border-emerald-500">
                            <option value="pending" ${job.status === 'pending' ? 'selected' : ''}>Pending</option>
                            <option value="in_progress" ${job.status === 'in_progress' ? 'selected' : ''}>In Progress</option>
                            <option value="ready" ${job.status === 'ready' ? 'selected' : ''}>Ready</option>
                            <option value="collected" ${job.status === 'collected' ? 'selected' : ''}>Collected</option>
                            <option value="cancelled" ${job.status === 'cancelled' ? 'selected' : ''}>Cancelled</option>
                          </select>
                          ${
                            balance > 0 && job.status !== 'collected' && job.status !== 'cancelled'
                              ? `<button data-job-to-pos="${job.id}"
                                   class="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer">
                                   Pay Balance in POS
                                 </button>`
                              : ''
                          }
                          ${
                            isAdmin()
                              ? `<button data-delete-job="${job.id}" title="Delete Job"
                                   class="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer">
                                   <i data-lucide="trash-2" class="w-4 h-4"></i>
                                 </button>`
                              : ''
                          }
                        </div>
                      </div>
                    </div>
                  `;
                })
                .join('')
        }
      </div>
    </div>
  `;
}

function renderSettingsView(): string {
  const s = state.settings;
  return `
    <div class="max-w-4xl w-full mx-auto p-4 space-y-5">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 class="text-xl font-bold text-slate-900">Settings, Staff &amp; Roles</h2>
          <p class="text-xs text-slate-500">
            Signed in as <strong>${escapeHtml(state.userEmail)}</strong>
            (${isAdmin() ? 'Admin â€” Full Access' : 'Sales Staff â€” POS, Restock & Order Lists'})
          </p>
        </div>
        ${
          !isSupabaseConfigured
            ? `<div class="inline-flex items-center gap-1.5 bg-white border border-slate-200 rounded-xl p-1">
                 <span class="text-[11px] font-semibold text-slate-500 px-2">Demo Role:</span>
                 <button data-demo-role="admin" class="px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                   isAdmin() ? 'bg-indigo-600 text-white' : 'text-slate-600'
                 }">Admin</button>
                 <button data-demo-role="staff" class="px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                   !isAdmin() ? 'bg-sky-600 text-white' : 'text-slate-600'
                 }">Sales Staff</button>
               </div>`
            : ''
        }
      </div>

      <!-- Profile Name (All Staff) -->
      <form id="profile-name-form" class="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-end gap-3 shadow-xs">
        <div class="flex-1">
          <label class="block text-xs font-semibold text-slate-600 mb-1">Your Cashier Display Name (Shown on Receipts)</label>
          <input name="cashier_name" required value="${escapeHtml(state.cashierName)}"
            class="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-emerald-500" />
        </div>
        <button type="submit" class="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-xl cursor-pointer">
          Update My Name
        </button>
      </form>

      <!-- Shop Settings (Admin Editable, Read-only for Staff) -->
      <form id="settings-form" class="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-xs">
        <div class="flex items-center justify-between">
          <h3 class="font-bold text-slate-900">Shop &amp; Receipt Details</h3>
          ${
            !isAdmin()
              ? `<span class="text-xs font-semibold text-slate-500">Admin Only</span>`
              : ''
          }
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">Business Name</label>
            <input name="shop_name" required ${!isAdmin() ? 'disabled' : ''} value="${escapeHtml(s.shop_name)}"
              class="w-full px-3.5 py-2 rounded-xl border border-slate-300 disabled:bg-slate-50 text-sm outline-none focus:border-emerald-500" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">Phone Number</label>
            <input name="phone" ${!isAdmin() ? 'disabled' : ''} value="${escapeHtml(s.phone)}"
              class="w-full px-3.5 py-2 rounded-xl border border-slate-300 disabled:bg-slate-50 text-sm outline-none focus:border-emerald-500" />
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">Tagline / Services Header</label>
            <input name="tagline" ${!isAdmin() ? 'disabled' : ''} value="${escapeHtml(s.tagline)}"
              class="w-full px-3.5 py-2 rounded-xl border border-slate-300 disabled:bg-slate-50 text-sm outline-none focus:border-emerald-500" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">Location / Address</label>
            <input name="location" ${!isAdmin() ? 'disabled' : ''} value="${escapeHtml(s.location)}"
              class="w-full px-3.5 py-2 rounded-xl border border-slate-300 disabled:bg-slate-50 text-sm outline-none focus:border-emerald-500" />
          </div>
        </div>

        <div class="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label class="block text-xs font-semibold text-emerald-900 mb-1">M-Pesa Type</label>
            <select name="mpesa_type" ${!isAdmin() ? 'disabled' : ''} class="w-full px-3 py-2 rounded-xl border border-emerald-300 bg-white disabled:bg-slate-50 text-sm outline-none">
              <option value="Till" ${s.mpesa_type === 'Till' ? 'selected' : ''}>Buy Goods Till</option>
              <option value="Paybill" ${s.mpesa_type === 'Paybill' ? 'selected' : ''}>Paybill</option>
              <option value="Send Money" ${s.mpesa_type === 'Send Money' ? 'selected' : ''}>Send Money</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-semibold text-emerald-900 mb-1">Till / Paybill / Phone</label>
            <input name="mpesa_number" ${!isAdmin() ? 'disabled' : ''} value="${escapeHtml(s.mpesa_number)}"
              class="w-full px-3 py-2 rounded-xl border border-emerald-300 bg-white disabled:bg-slate-50 text-sm outline-none" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-emerald-900 mb-1">Account (If Paybill)</label>
            <input name="mpesa_account" ${!isAdmin() ? 'disabled' : ''} value="${escapeHtml(s.mpesa_account)}" placeholder="Optional"
              class="w-full px-3 py-2 rounded-xl border border-emerald-300 bg-white disabled:bg-slate-50 text-sm outline-none" />
          </div>
        </div>

        <div>
          <label class="block text-xs font-semibold text-slate-600 mb-1">Receipt Footer Message</label>
          <input name="receipt_footer" ${!isAdmin() ? 'disabled' : ''} value="${escapeHtml(s.receipt_footer)}"
            class="w-full px-3.5 py-2 rounded-xl border border-slate-300 disabled:bg-slate-50 text-sm outline-none focus:border-emerald-500" />
        </div>

        ${
          isAdmin()
            ? `<div class="pt-1 flex justify-end">
                 <button type="submit" class="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-xl cursor-pointer">
                   Save Shop Settings
                 </button>
               </div>`
            : ''
        }
      </form>

      <!-- Staff Roles Management (Admin Only) -->
      ${
        isAdmin()
          ? `
          <div class="bg-white rounded-2xl border border-slate-200 p-6 space-y-3 shadow-xs">
            <div>
              <h3 class="font-bold text-slate-900">Staff Accounts &amp; Roles</h3>
              <p class="text-xs text-slate-500">
                Manage roles for your shop staff below. <strong>Sales Staff</strong> have locked prices and can restock items &amp; generate low-stock order lists.
              </p>
            </div>
            <div class="overflow-x-auto border border-slate-200 rounded-xl">
              <table class="w-full text-left text-sm">
                <thead class="bg-slate-50 border-b border-slate-200 text-xs text-slate-500 uppercase">
                  <tr>
                    <th class="px-4 py-2.5">Name</th>
                    <th class="px-4 py-2.5">Email</th>
                    <th class="px-4 py-2.5">Role</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  ${state.staffProfiles
                    .map(
                      (sp) => `
                      <tr>
                        <td class="px-4 py-2.5 font-semibold text-slate-900">
                          ${escapeHtml(sp.full_name)}
                          ${sp.id === state.userId ? '<span class="text-[11px] text-emerald-700 font-normal">(You)</span>' : ''}
                        </td>
                        <td class="px-4 py-2.5 text-xs text-slate-600">${escapeHtml(sp.email)}</td>
                        <td class="px-4 py-2.5">
                          <select data-staff-role="${sp.id}" ${sp.id === state.userId ? 'disabled' : ''}
                            class="text-xs font-bold border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white disabled:bg-slate-50 outline-none focus:border-emerald-500">
                            <option value="admin" ${sp.role === 'admin' ? 'selected' : ''}>Admin (Full Access)</option>
                            <option value="staff" ${sp.role === 'staff' ? 'selected' : ''}>Sales Staff (No Price Edit)</option>
                          </select>
                        </td>
                      </tr>
                    `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          </div>
          `
          : ''
      }
    </div>
  `;
}

// ============================================================================
// Modals
// ============================================================================
function renderModal(): string {
  if (!state.modal) return '';

  if (state.modal.type === 'reorder_list') {
    const lines = state.modal.lines;
    const allProducts = state.catalog.filter((i) => i.item_type === 'product');
    const availableToAdd = allProducts.filter((p) => !lines.some((l) => l.item.id === p.id));
    const estCost = lines.reduce((s, l) => s + l.orderQty * l.item.cost_price, 0);

    return `
      <div class="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
        <div class="bg-white rounded-2xl shadow-2xl w-full max-w-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
          <div class="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-gradient-to-r from-sky-50 via-white to-orange-50/70">
            <div class="flex items-center gap-3">
              <img src="/logo.jpeg" alt="Dafirm Cyber Logo" class="h-10 w-auto object-contain rounded-lg" />
              <div>
                <h3 class="font-bold text-slate-900 flex items-center gap-1.5">
                  <i data-lucide="clipboard-list" class="w-4 h-4 text-orange-600"></i>
                  <span>Stock Order Document</span>
                </h3>
                <p class="text-xs text-slate-600">Review quantities below, then Print, Download CSV, or Copy for WhatsApp.</p>
              </div>
            </div>
            <button data-close-modal class="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500 cursor-pointer"><i data-lucide="x" class="w-4 h-4"></i></button>
          </div>

          <div class="p-5 overflow-y-auto space-y-4">
            ${
              availableToAdd.length > 0
                ? `<div class="flex gap-2">
                     <select id="reorder-add-select" class="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white outline-none">
                       <option value="">+ Add another stock item to this order...</option>
                       ${availableToAdd
                         .map(
                           (p) =>
                             `<option value="${p.id}">${escapeHtml(p.name)} (${escapeHtml(p.sku)}) â€” In stock: ${p.stock_qty} ${escapeHtml(p.unit)}</option>`
                         )
                         .join('')}
                     </select>
                     <button id="reorder-add-btn" class="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer">Add</button>
                   </div>`
                : ''
            }

            ${
              lines.length === 0
                ? `<div class="p-8 text-center rounded-2xl border border-dashed border-slate-300 text-slate-500">
                     <p class="font-semibold text-slate-700">All stationery stock levels are healthy!</p>
                     <p class="text-xs mt-1">You can still add items manually using the dropdown above.</p>
                   </div>`
                : `<div class="border border-slate-200 rounded-xl overflow-hidden">
                     <table class="w-full text-left text-sm">
                       <thead class="bg-slate-50 border-b border-slate-200 text-xs text-slate-500 uppercase">
                         <tr>
                           <th class="px-3 py-2.5">Item</th>
                           <th class="px-3 py-2.5 text-center">In Stock</th>
                           <th class="px-3 py-2.5 text-center">Order Qty</th>
                           ${isAdmin() ? `<th class="px-3 py-2.5 text-right">Est. Cost</th>` : ''}
                           <th class="px-3 py-2.5"></th>
                         </tr>
                       </thead>
                       <tbody class="divide-y divide-slate-100">
                         ${lines
                           .map(
                             (l) => `
                             <tr>
                               <td class="px-3 py-2.5">
                                 <div class="font-semibold text-slate-900">${escapeHtml(l.item.name)}</div>
                                 <div class="text-[11px] text-slate-400 font-mono">${escapeHtml(l.item.sku)} &bull; min ${l.item.low_stock_threshold}</div>
                               </td>
                               <td class="px-3 py-2.5 text-center">
                                 <span class="px-2 py-0.5 rounded-full text-xs font-bold ${
                                   l.item.stock_qty === 0
                                     ? 'bg-rose-100 text-rose-700'
                                     : 'bg-amber-100 text-amber-800'
                                 }">${l.item.stock_qty}</span>
                               </td>
                               <td class="px-3 py-2.5 text-center">
                                 <div class="inline-flex items-center gap-1">
                                   <input data-reorder-qty="${l.item.id}" type="number" min="1" value="${l.orderQty}"
                                     class="w-16 px-2 py-1 text-center text-xs font-bold border border-slate-300 rounded-lg outline-none focus:border-amber-500" />
                                   <span class="text-xs text-slate-500">${escapeHtml(l.item.unit)}</span>
                                 </div>
                               </td>
                               ${
                                 isAdmin()
                                   ? `<td class="px-3 py-2.5 text-right text-xs font-semibold text-slate-700">${formatKES(
                                       l.orderQty * l.item.cost_price
                                     )}</td>`
                                   : ''
                               }
                               <td class="px-3 py-2.5 text-right">
                                 <button data-reorder-remove="${l.item.id}" class="p-1 text-slate-400 hover:text-rose-600 cursor-pointer">
                                   <i data-lucide="x" class="w-4 h-4"></i>
                                 </button>
                               </td>
                             </tr>
                           `
                           )
                           .join('')}
                       </tbody>
                     </table>
                   </div>
                   ${
                     isAdmin()
                       ? `<div class="flex justify-between items-center text-sm font-bold text-slate-800 px-1">
                            <span>Estimated Total Restock Cost</span>
                            <span class="text-emerald-700">${formatKES(estCost)}</span>
                          </div>`
                       : ''
                   }`
            }
          </div>

          <div class="p-4 border-t border-slate-200 bg-slate-50 flex flex-wrap gap-2 justify-end">
            <button id="reorder-whatsapp-btn" ${lines.length === 0 ? 'disabled' : ''}
              class="px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
              <i data-lucide="copy" class="w-4 h-4"></i>
              <span>Copy for WhatsApp</span>
            </button>
            <button id="reorder-csv-btn" ${lines.length === 0 ? 'disabled' : ''}
              class="px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-100 disabled:opacity-50 border border-slate-300 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
              <i data-lucide="download" class="w-4 h-4"></i>
              <span>CSV</span>
            </button>
            <button id="reorder-print-btn" ${lines.length === 0 ? 'disabled' : ''}
              class="px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
              <i data-lucide="printer" class="w-4 h-4"></i>
              <span>Print A4</span>
            </button>
            <button id="reorder-pdf-btn" ${lines.length === 0 ? 'disabled' : ''}
              class="px-4 py-2.5 rounded-xl bg-gradient-to-r from-blue-700 to-sky-600 hover:from-blue-800 hover:to-sky-700 disabled:from-slate-300 disabled:to-slate-300 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer">
              <i data-lucide="file-down" class="w-4 h-4"></i>
              <span>Export PDF (A4)</span>
            </button>
          </div>
        </div>
      </div>
    `;
  }

  if (state.modal.type === 'checkout') {
    const m = state.modal;
    const total = getCartTotal();
    const cashRequired =
      m.method === 'cash' ? total : m.method === 'split' ? Math.max(0, total - m.mpesaAmount) : 0;
    const change = m.method === 'cash' ? Math.max(0, m.cashTendered - total) : 0;
    const cashShort = m.method === 'cash' && m.cashTendered < total;

    return `
      <div class="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
        <div class="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden border border-slate-200">
          <div class="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
            <div>
              <h3 class="font-bold text-slate-900">Complete Payment</h3>
              <p class="text-xs text-slate-500">M-Pesa ${escapeHtml(state.settings.mpesa_type)}: <strong>${escapeHtml(state.settings.mpesa_number)}</strong></p>
            </div>
            <button data-close-modal class="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500 cursor-pointer"><i data-lucide="x" class="w-4 h-4"></i></button>
          </div>

          <div class="p-5 space-y-4">
            <div class="bg-slate-900 text-white rounded-2xl p-4 flex items-center justify-between">
              <span class="text-xs uppercase tracking-wider text-slate-300 font-semibold">Amount Due</span>
              <span class="text-2xl font-extrabold text-emerald-400">${formatKES(total)}</span>
            </div>

            <div class="grid grid-cols-3 gap-2">
              ${(['mpesa', 'cash', 'split'] as PaymentMethod[])
                .map((pm) => {
                  const labels = { mpesa: 'M-Pesa', cash: 'Cash', split: 'Split (Both)' };
                  const active = m.method === pm;
                  return `<button data-pay-method="${pm}" class="py-2.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    active
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }">${labels[pm]}</button>`;
                })
                .join('')}
            </div>

            ${
              m.method === 'cash'
                ? `
                <div class="space-y-3">
                  <div>
                    <label class="block text-xs font-semibold text-slate-600 mb-1">Cash Received (KSh)</label>
                    <input id="chk-cash-tendered" type="number" min="0" value="${m.cashTendered}"
                      class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-lg font-bold outline-none focus:border-emerald-500" />
                  </div>
                  <div class="flex flex-wrap gap-1.5">
                    <button data-quick-cash="${total}" class="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold cursor-pointer">Exact</button>
                    ${[50, 100, 200, 500, 1000]
                      .map(
                        (note) =>
                          `<button data-quick-cash="${note}" class="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold cursor-pointer">KSh ${note}</button>`
                      )
                      .join('')}
                  </div>
                  <div class="flex items-center justify-between p-3 rounded-xl ${
                    cashShort ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-800'
                  }">
                    <span class="text-xs font-semibold">${cashShort ? 'Short by' : 'Change to Return'}</span>
                    <span class="text-lg font-extrabold">${formatKES(cashShort ? total - m.cashTendered : change)}</span>
                  </div>
                </div>
              `
                : ''
            }

            ${
              m.method === 'mpesa'
                ? `
                <div class="space-y-3">
                  <div>
                    <label class="block text-xs font-semibold text-slate-600 mb-1">M-Pesa Transaction Code (Optional)</label>
                    <input id="chk-mpesa-code" type="text" value="${escapeHtml(m.mpesaCode)}" placeholder="e.g. UBK7X9A2C1"
                      class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono uppercase text-sm outline-none focus:border-emerald-500" />
                  </div>
                </div>
              `
                : ''
            }

            ${
              m.method === 'split'
                ? `
                <div class="grid grid-cols-2 gap-3">
                  <div>
                    <label class="block text-xs font-semibold text-slate-600 mb-1">M-Pesa Part (KSh)</label>
                    <input id="chk-split-mpesa" type="number" min="0" max="${total}" value="${m.mpesaAmount}"
                      class="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold text-sm outline-none focus:border-emerald-500" />
                  </div>
                  <div>
                    <label class="block text-xs font-semibold text-slate-600 mb-1">Cash Part (KSh)</label>
                    <input type="number" disabled value="${cashRequired}"
                      class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-bold text-sm text-slate-700" />
                  </div>
                  <div class="col-span-2">
                    <label class="block text-xs font-semibold text-slate-600 mb-1">M-Pesa Code</label>
                    <input id="chk-mpesa-code" type="text" value="${escapeHtml(m.mpesaCode)}" placeholder="e.g. UBK7X9A2C1"
                      class="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono uppercase text-sm outline-none focus:border-emerald-500" />
                  </div>
                </div>
              `
                : ''
            }

            <div class="grid grid-cols-2 gap-3 pt-1">
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Customer Name (Optional)</label>
                <input id="chk-cust-name" type="text" value="${escapeHtml(m.customerName)}" placeholder="Walk-in"
                  class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-emerald-500" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Phone (Optional)</label>
                <input id="chk-cust-phone" type="tel" value="${escapeHtml(m.customerPhone)}" placeholder="07XX XXX XXX"
                  class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-emerald-500" />
              </div>
            </div>

            <div class="flex gap-2 pt-2">
              <button id="complete-sale-print-btn" ${cashShort ? 'disabled' : ''}
                class="flex-1 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer">
                <i data-lucide="printer" class="w-4 h-4"></i>
                <span>Complete &amp; Print</span>
              </button>
              <button id="complete-sale-only-btn" ${cashShort ? 'disabled' : ''}
                class="px-4 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white font-bold text-sm cursor-pointer">
                Save Only
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  if (state.modal.type === 'custom_service') {
    return `
      <div class="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
        <div class="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200 overflow-hidden">
          <div class="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
            <h3 class="font-bold text-slate-900">Add Custom Service / Charge</h3>
            <button data-close-modal class="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500 cursor-pointer"><i data-lucide="x" class="w-4 h-4"></i></button>
          </div>
          <form id="custom-service-form" class="p-5 space-y-3.5">
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">Description</label>
              <input name="name" required placeholder="e.g. Custom Funeral Program Design / 45 min Browsing"
                class="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-emerald-500" />
            </div>
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Department</label>
                <select name="category" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white">
                  ${CATEGORIES.map((c) => `<option value="${c.key}">${c.label}</option>`).join('')}
                </select>
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Amount (KSh)</label>
                <input name="price" type="number" min="1" step="5" required placeholder="350"
                  class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold outline-none focus:border-emerald-500" />
              </div>
            </div>
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Quantity</label>
                <input name="quantity" type="number" min="1" value="1" required
                  class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-emerald-500" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Note (Optional)</label>
                <input name="notes" placeholder="e.g. PC #4"
                  class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-emerald-500" />
              </div>
            </div>
            <button type="submit" class="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-sm cursor-pointer">
              Add to Cart
            </button>
          </form>
        </div>
      </div>
    `;
  }

  if (state.modal.type === 'receipt_preview') {
    const sale = state.modal.sale;
    return `
      <div class="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
        <div class="bg-white rounded-2xl shadow-2xl w-full max-w-sm border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
          <div class="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
            <h3 class="font-bold text-sm text-slate-900">Receipt Preview</h3>
            <button data-close-modal class="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500 cursor-pointer"><i data-lucide="x" class="w-4 h-4"></i></button>
          </div>
          <div class="p-5 overflow-y-auto bg-slate-50">
            <div class="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              ${renderReceiptHtml(sale, state.settings)}
            </div>
          </div>
          <div class="p-4 border-t border-slate-200 flex gap-2">
            <button id="print-preview-btn" class="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm rounded-xl flex items-center justify-center gap-2 cursor-pointer">
              <i data-lucide="printer" class="w-4 h-4"></i>
              <span>Print Thermal Receipt</span>
            </button>
            <button data-close-modal class="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-sm rounded-xl cursor-pointer">Close</button>
          </div>
        </div>
      </div>
    `;
  }

  if (state.modal.type === 'item_form') {
    const it = state.modal.item;
    const effectiveType = it?.item_type ?? state.modal.defaultType;
    const isProduct = effectiveType === 'product';
    const allowedCats = isProduct
      ? CATEGORIES.filter((c) => c.key === 'stationery')
      : CATEGORIES.filter((c) => c.key !== 'stationery');

    return `
      <div class="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
        <div class="bg-white rounded-2xl shadow-2xl w-full max-w-lg border border-slate-200 overflow-hidden">
          <div class="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
            <h3 class="font-bold text-slate-900">${
              it
                ? isProduct
                  ? 'Edit Stock Item'
                  : 'Edit Service'
                : isProduct
                ? 'New Stationery Stock Item'
                : 'New Cyber / Print / Design Service'
            }</h3>
            <button data-close-modal class="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500 cursor-pointer"><i data-lucide="x" class="w-4 h-4"></i></button>
          </div>
          <form id="item-form" class="p-5 space-y-3.5">
            <input type="hidden" name="id" value="${it?.id || ''}" />
            <input type="hidden" name="item_type" value="${effectiveType}" />
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div class="sm:col-span-2">
                <label class="block text-xs font-semibold text-slate-600 mb-1">Name</label>
                <input name="name" required value="${escapeHtml(it?.name || '')}" placeholder="${
                  isProduct ? 'e.g. A4 Exercise Book (200 Pages)' : 'e.g. Color Printing (A4)'
                }"
                  class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-emerald-500" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">SKU</label>
                <input name="sku" value="${escapeHtml(
                  it?.sku || `${isProduct ? 'STN' : 'SVC'}-${Math.floor(100 + Math.random() * 900)}`
                )}"
                  class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono outline-none focus:border-emerald-500" />
              </div>
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Department</label>
                <select name="category" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white">
                  ${allowedCats
                    .map(
                      (c) => `<option value="${c.key}" ${it?.category === c.key ? 'selected' : ''}>${c.label}</option>`
                    )
                    .join('')}
                </select>
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Unit</label>
                <input name="unit" value="${escapeHtml(it?.unit || (isProduct ? 'pcs' : 'service'))}" placeholder="page / pcs / set"
                  class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none" />
              </div>
            </div>

            <div class="grid grid-cols-2 ${isProduct ? 'sm:grid-cols-4' : ''} gap-3">
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Selling (KSh)</label>
                <input name="price" type="number" min="0" step="1" required value="${it?.price ?? 0}"
                  class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold outline-none focus:border-emerald-500" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Cost (KSh)</label>
                <input name="cost_price" type="number" min="0" step="1" value="${it?.cost_price ?? 0}"
                  class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-emerald-500" />
              </div>
              ${
                isProduct
                  ? `<div>
                       <label class="block text-xs font-semibold text-slate-600 mb-1">Stock Qty</label>
                       <input name="stock_qty" type="number" min="0" value="${it?.stock_qty ?? 0}"
                         class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-emerald-500" />
                     </div>
                     <div>
                       <label class="block text-xs font-semibold text-slate-600 mb-1">Low Alert</label>
                       <input name="low_stock_threshold" type="number" min="0" value="${it?.low_stock_threshold ?? 5}"
                         class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-emerald-500" />
                     </div>`
                  : `<input type="hidden" name="stock_qty" value="0" />
                     <input type="hidden" name="low_stock_threshold" value="0" />`
              }
            </div>

            <div class="flex justify-end gap-2 pt-2">
              <button type="button" data-close-modal class="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold cursor-pointer">Cancel</button>
              <button type="submit" class="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold cursor-pointer">Save</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  if (state.modal.type === 'restock') {
    const it = state.modal.item;
    return `
      <div class="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
        <div class="bg-white rounded-2xl shadow-2xl w-full max-w-sm border border-slate-200 overflow-hidden">
          <div class="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
            <h3 class="font-bold text-slate-900">Restock Stationery</h3>
            <button data-close-modal class="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500 cursor-pointer"><i data-lucide="x" class="w-4 h-4"></i></button>
          </div>
          <form id="restock-form" class="p-5 space-y-4">
            <input type="hidden" name="id" value="${it.id}" />
            <div>
              <div class="font-semibold text-slate-900">${escapeHtml(it.name)}</div>
              <div class="text-xs text-slate-500">Current Stock: <strong>${it.stock_qty} ${escapeHtml(it.unit)}</strong></div>
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">Quantity Received to Add</label>
              <input name="add_qty" type="number" min="1" value="10" required
                class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-base font-bold outline-none focus:border-emerald-500" />
            </div>
            <button type="submit" class="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-sm cursor-pointer">
              Add to Stock
            </button>
          </form>
        </div>
      </div>
    `;
  }

  if (state.modal.type === 'expense_form') {
    const todayIso = new Date().toISOString().slice(0, 10);
    return `
      <div class="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
        <div class="bg-white rounded-2xl shadow-2xl w-full max-w-lg border border-slate-200 overflow-hidden">
          <div class="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-rose-50/70">
            <h3 class="font-bold text-slate-900">Record Daily Bill / Expense</h3>
            <button data-close-modal class="p-1.5 rounded-lg hover:bg-rose-100 text-slate-500 cursor-pointer"><i data-lucide="x" class="w-4 h-4"></i></button>
          </div>
          <form id="expense-form" class="p-5 space-y-3.5">
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">Bill / Expense Description</label>
              <input name="title" required placeholder="e.g. KPLC Tokens / Safaricom Fiber / Toner Refill / Lunch"
                class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-rose-500" />
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Category</label>
                <select name="category" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white">
                  ${EXPENSE_CATEGORIES.map((c) => `<option value="${c.key}">${c.label}</option>`).join('')}
                </select>
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Amount (KSh)</label>
                <input name="amount" type="number" min="1" step="1" required placeholder="500"
                  class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold outline-none focus:border-rose-500" />
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Payment Method</label>
                <select name="payment_method" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white">
                  <option value="cash">Cash (Drawer)</option>
                  <option value="mpesa">M-Pesa</option>
                  <option value="bank">Bank / Transfer</option>
                </select>
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">M-Pesa Code</label>
                <input name="mpesa_code" placeholder="Optional"
                  class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono uppercase outline-none focus:border-rose-500" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Date</label>
                <input name="expense_date" type="date" value="${todayIso}" required
                  class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-rose-500" />
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Paid To / Vendor (Optional)</label>
                <input name="paid_to" placeholder="e.g. KPLC / Safaricom / Supplier"
                  class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-rose-500" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Notes (Optional)</label>
                <input name="notes" placeholder="Receipt # or details"
                  class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-rose-500" />
              </div>
            </div>

            <div class="flex justify-end gap-2 pt-2">
              <button type="button" data-close-modal class="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold cursor-pointer">Cancel</button>
              <button type="submit" class="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold cursor-pointer">Save Bill</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  if (state.modal.type === 'job_form') {
    return `
      <div class="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
        <div class="bg-white rounded-2xl shadow-2xl w-full max-w-lg border border-slate-200 overflow-hidden">
          <div class="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
            <h3 class="font-bold text-slate-900">New Graphics / Print Job Order</h3>
            <button data-close-modal class="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500 cursor-pointer"><i data-lucide="x" class="w-4 h-4"></i></button>
          </div>
          <form id="job-form" class="p-5 space-y-3.5">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Customer Name</label>
                <input name="customer_name" required placeholder="e.g. Mary Njeri"
                  class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-emerald-500" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Phone Number</label>
                <input name="customer_phone" placeholder="07XX XXX XXX"
                  class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-emerald-500" />
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Department</label>
                <select name="category" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white">
                  <option value="graphics">Graphics Design</option>
                  <option value="printing">Bulk Printing / Binding</option>
                  <option value="passport">Passport Photos</option>
                  <option value="cyber">Cyber / Online</option>
                </select>
              </div>
              <div class="sm:col-span-2">
                <label class="block text-xs font-semibold text-slate-600 mb-1">Job Title</label>
                <input name="title" required placeholder="e.g. 500 Business Cards / Wedding Banner"
                  class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-emerald-500" />
              </div>
            </div>

            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">Job Specifications / Notes</label>
              <textarea name="details" rows="2" placeholder="Sizes, colors, paper type, deadline..."
                class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-emerald-500"></textarea>
            </div>

            <div class="grid grid-cols-3 gap-3">
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Agreed Total (KSh)</label>
                <input name="total_amount" type="number" min="0" required placeholder="1500"
                  class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold outline-none focus:border-emerald-500" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Deposit Paid</label>
                <input name="deposit_paid" type="number" min="0" value="0"
                  class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold outline-none focus:border-emerald-500" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">M-Pesa Code</label>
                <input name="mpesa_code" placeholder="Optional"
                  class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono uppercase outline-none focus:border-emerald-500" />
              </div>
            </div>

            <div class="flex justify-end gap-2 pt-2">
              <button type="button" data-close-modal class="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold cursor-pointer">Cancel</button>
              <button type="submit" class="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold cursor-pointer">Create Job Order</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  return '';
}

function renderToast(): string {
  if (!state.toast) return '';
  const bg =
    state.toast.kind === 'error'
      ? 'bg-rose-600'
      : state.toast.kind === 'info'
      ? 'bg-slate-800'
      : 'bg-emerald-600';
  return `
    <div class="fixed bottom-4 right-4 z-50 ${bg} text-white px-4 py-3 rounded-xl shadow-lg text-sm font-semibold flex items-center gap-2 max-w-sm">
      <span>${escapeHtml(state.toast.message)}</span>
    </div>
  `;
}

function render() {
  const root = document.getElementById('app');
  if (!root) return;

  if (!state.isAuthenticated) {
    root.innerHTML = renderAuthScreen() + renderToast();
    createIcons({ icons });
    bindAuthEvents();
    return;
  }

  let body = '';
  if (state.loading) {
    body = `
      <div class="flex-1 flex items-center justify-center p-12 text-slate-500">
        <div class="text-center space-y-2">
          <div class="w-8 h-8 border-3 border-emerald-600 border-t-transparent rounded-full animate-spin mx-auto"></div>
          <p class="text-sm font-medium">Loading POS data...</p>
        </div>
      </div>
    `;
  } else if (state.activeTab === 'pos') {
    body = renderPosView();
  } else if (state.activeTab === 'services') {
    body = renderServicesView();
  } else if (state.activeTab === 'stock') {
    body = renderStockView();
  } else if (state.activeTab === 'bills') {
    body = renderBillsView({
      expenses: state.expenses,
      period: state.billsPeriod,
      search: state.billsSearch,
      isAdmin: isAdmin(),
    });
  } else if (state.activeTab === 'jobs') {
    body = renderJobsView();
  } else if (state.activeTab === 'reports') {
    body = isAdmin()
      ? renderAdminReportsView({
          sales: state.sales,
          expenses: state.expenses,
          catalog: state.catalog,
          jobs: state.jobs,
          interval: state.reportInterval,
          methodFilter: state.reportMethod,
          search: state.reportSearch,
        })
      : renderPosView();
  } else if (state.activeTab === 'settings') {
    body = isAdmin() ? renderSettingsView() : renderPosView();
  }

  root.innerHTML = `
    ${renderHeader()}
    <main class="flex-1 flex flex-col">${body}</main>
    ${renderModal()}
    ${renderToast()}
  `;

  createIcons({ icons });
  bindEvents();
}

// ============================================================================
// Event Binding
// ============================================================================
function normalizeLoginIdentifier(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return '';
  return cleaned.includes('@') ? cleaned : `${cleaned}@dafirmcyber.co.ke`;
}

function bindAuthEvents() {
  const form = document.getElementById('auth-form') as HTMLFormElement | null;

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const email = normalizeLoginIdentifier(String(fd.get('email') || ''));
    const password = String(fd.get('password') || '');
    try {
      await repo.signIn(email, password);
      const session = await repo.getSession();
      if (session && 'user' in session && session.user) {
        state.userId = session.user.id;
        state.userEmail = session.user.email || email;
        state.isAuthenticated = true;
        await loadAllData();
        showToast(`Signed in as ${isAdmin() ? 'Admin' : 'Sales Staff'}`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Sign-in failed', 'error');
    }
  });
}

function bindEvents() {
  // Navigation
  document.querySelectorAll<HTMLButtonElement>('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeTab = btn.dataset.nav as TabKey;
      render();
    });
  });

  document.getElementById('signout-btn')?.addEventListener('click', async () => {
    await repo.signOut();
    state.isAuthenticated = false;
    state.userId = '';
    state.userEmail = '';
    state.userRole = 'staff';
    state.activeTab = 'pos';
    state.posGroup = 'all';
    state.selectedCategory = 'all';
    state.searchQuery = '';
    state.serviceCategoryFilter = 'all';
    state.serviceSearch = '';
    state.stockFilter = 'all';
    state.stockSearch = '';
    state.cart = [];
    state.discount = 0;
    state.modal = null;
    render();
  });

  // POS Register
  document.querySelectorAll<HTMLButtonElement>('[data-pos-group]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.posGroup = btn.dataset.posGroup as AppState['posGroup'];
      state.selectedCategory = 'all';
      render();
    });
  });

  const posSearch = document.getElementById('pos-search') as HTMLInputElement | null;
  posSearch?.addEventListener('input', () => {
    state.searchQuery = posSearch.value;
    render();
    const nextInput = document.getElementById('pos-search') as HTMLInputElement | null;
    nextInput?.focus();
    nextInput?.setSelectionRange(nextInput.value.length, nextInput.value.length);
  });

  document.querySelectorAll<HTMLButtonElement>('[data-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedCategory = btn.dataset.cat as CategoryKey | 'all';
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-add-item]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = state.catalog.find((i) => i.id === btn.dataset.addItem);
      if (item) addItemToCart(item);
    });
  });

  document.getElementById('open-custom-service-btn')?.addEventListener('click', () => {
    if (!isAdmin()) return;
    state.modal = { type: 'custom_service' };
    render();
  });

  // Cart
  document.getElementById('clear-cart-btn')?.addEventListener('click', () => {
    state.cart = [];
    state.discount = 0;
    render();
  });

  document.querySelectorAll<HTMLButtonElement>('[data-remove-line]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.cart = state.cart.filter((l) => l.lineId !== btn.dataset.removeLine);
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-qty-dec]').forEach((btn) => {
    btn.addEventListener('click', () => updateCartQty(btn.dataset.qtyDec!, -1));
  });

  document.querySelectorAll<HTMLButtonElement>('[data-qty-inc]').forEach((btn) => {
    btn.addEventListener('click', () => updateCartQty(btn.dataset.qtyInc!, 1));
  });

  document.querySelectorAll<HTMLInputElement>('[data-qty-input]').forEach((input) => {
    input.addEventListener('change', () => {
      const line = state.cart.find((l) => l.lineId === input.dataset.qtyInput);
      if (!line) return;
      const val = Math.max(1, Number(input.value) || 1);
      if (line.max_stock !== undefined && val > line.max_stock) {
        showToast(`Only ${line.max_stock} left in stock.`, 'error');
        line.quantity = line.max_stock;
      } else {
        line.quantity = val;
      }
      render();
    });
  });

  document.querySelectorAll<HTMLInputElement>('[data-price-input]').forEach((input) => {
    input.addEventListener('change', () => {
      if (!isAdmin()) return;
      const line = state.cart.find((l) => l.lineId === input.dataset.priceInput);
      if (!line) return;
      line.unit_price = Math.max(0, Number(input.value) || 0);
      render();
    });
  });

  const discountInput = document.getElementById('cart-discount') as HTMLInputElement | null;
  discountInput?.addEventListener('change', () => {
    if (!isAdmin()) return;
    state.discount = Math.max(0, Number(discountInput.value) || 0);
    render();
  });

  document.getElementById('checkout-btn')?.addEventListener('click', openCheckoutModal);

  // Services Tab
  document.getElementById('open-service-form-btn')?.addEventListener('click', () => {
    if (!isAdmin()) return;
    state.modal = { type: 'item_form', defaultType: 'service' };
    render();
  });

  const svcSearch = document.getElementById('service-search') as HTMLInputElement | null;
  svcSearch?.addEventListener('input', () => {
    state.serviceSearch = svcSearch.value;
    render();
    const next = document.getElementById('service-search') as HTMLInputElement | null;
    next?.focus();
    next?.setSelectionRange(next.value.length, next.value.length);
  });

  document.querySelectorAll<HTMLButtonElement>('[data-svc-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.serviceCategoryFilter = btn.dataset.svcCat as CategoryKey | 'all';
      render();
    });
  });

  // Stock Tab
  document.getElementById('open-stock-form-btn')?.addEventListener('click', () => {
    if (!isAdmin()) return;
    state.modal = { type: 'item_form', defaultType: 'product' };
    render();
  });

  document.getElementById('open-reorder-list-btn')?.addEventListener('click', openReorderListModal);

  const stockSearch = document.getElementById('stock-search') as HTMLInputElement | null;
  stockSearch?.addEventListener('input', () => {
    state.stockSearch = stockSearch.value;
    render();
    const next = document.getElementById('stock-search') as HTMLInputElement | null;
    next?.focus();
    next?.setSelectionRange(next.value.length, next.value.length);
  });

  document.querySelectorAll<HTMLButtonElement>('[data-stock-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.stockFilter = btn.dataset.stockFilter as AppState['stockFilter'];
      render();
    });
  });

  document.getElementById('reset-stock-filters-btn')?.addEventListener('click', () => {
    state.stockFilter = 'all';
    state.stockSearch = '';
    render();
  });

  // Shared Edit / Delete / Restock buttons
  document.querySelectorAll<HTMLButtonElement>('[data-edit-item]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!isAdmin()) return;
      const item = state.catalog.find((i) => i.id === btn.dataset.editItem);
      if (item) {
        state.modal = { type: 'item_form', item, defaultType: item.item_type };
        render();
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-restock-item]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = state.catalog.find((i) => i.id === btn.dataset.restockItem);
      if (item) {
        state.modal = { type: 'restock', item };
        render();
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-delete-item]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!isAdmin()) return;
      if (!confirm('Remove this item from the active catalog?')) return;
      try {
        await repo.deleteItem(btn.dataset.deleteItem!);
        state.catalog = await repo.getCatalog();
        showToast('Item removed', 'info');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to remove item', 'error');
      }
    });
  });

  // Jobs Events
  document.getElementById('open-job-form-btn')?.addEventListener('click', () => {
    state.modal = { type: 'job_form' };
    render();
  });

  document.querySelectorAll<HTMLSelectElement>('[data-job-status]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const id = sel.dataset.jobStatus!;
      const status = sel.value as JobStatus;
      try {
        await repo.updateJobStatus(id, status);
        state.jobs = await repo.getJobOrders();
        showToast('Job status updated');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Update failed', 'error');
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-job-to-pos]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const job = state.jobs.find((j) => j.id === btn.dataset.jobToPos);
      if (!job) return;
      const balance = Math.max(0, job.total_amount - job.deposit_paid);
      addCustomLineToCart(
        `${job.job_no}: ${job.title} (Balance)`,
        job.category,
        balance,
        1,
        `Client: ${job.customer_name}`
      );
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-delete-job]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!isAdmin()) return;
      if (!confirm('Delete this job order?')) return;
      try {
        await repo.deleteJobOrder(btn.dataset.deleteJob!);
        state.jobs = await repo.getJobOrders();
        showToast('Job order deleted', 'info');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Delete failed', 'error');
      }
    });
  });

  // Bills Events
  document.getElementById('open-expense-form-btn')?.addEventListener('click', () => {
    state.modal = { type: 'expense_form' };
    render();
  });

  document.querySelectorAll<HTMLButtonElement>('[data-bills-period]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.billsPeriod = btn.dataset.billsPeriod as 'today' | 'all';
      render();
    });
  });

  const billsSearch = document.getElementById('bills-search') as HTMLInputElement | null;
  billsSearch?.addEventListener('input', () => {
    state.billsSearch = billsSearch.value;
    render();
    const next = document.getElementById('bills-search') as HTMLInputElement | null;
    next?.focus();
    next?.setSelectionRange(next.value.length, next.value.length);
  });

  document.querySelectorAll<HTMLButtonElement>('[data-delete-expense]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!isAdmin()) return;
      if (!confirm('Delete this recorded bill?')) return;
      try {
        await repo.deleteExpense(btn.dataset.deleteExpense!);
        state.expenses = await repo.getExpenses();
        showToast('Bill deleted', 'info');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Delete failed', 'error');
      }
    });
  });

  // Reports Events
  document.querySelectorAll<HTMLButtonElement>('[data-report-interval]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.reportInterval = btn.dataset.reportInterval as ReportInterval;
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-report-method]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.reportMethod = btn.dataset.reportMethod as AppState['reportMethod'];
      render();
    });
  });

  const repSearch = document.getElementById('report-search') as HTMLInputElement | null;
  repSearch?.addEventListener('input', () => {
    state.reportSearch = repSearch.value;
    render();
    const next = document.getElementById('report-search') as HTMLInputElement | null;
    next?.focus();
    next?.setSelectionRange(next.value.length, next.value.length);
  });

  document.getElementById('export-csv-btn')?.addEventListener('click', () => {
    exportSalesCSV(state.sales);
    showToast('Sales exported to CSV');
  });

  document.getElementById('export-bills-csv-btn')?.addEventListener('click', () => {
    exportExpensesCSV(state.expenses);
    showToast('Bills exported to CSV');
  });

  document.querySelectorAll<HTMLButtonElement>('[data-preview-sale]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sale = state.sales.find((s) => s.id === btn.dataset.previewSale);
      if (sale) {
        state.modal = { type: 'receipt_preview', sale };
        render();
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-void-sale]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!isAdmin()) return;
      const sale = state.sales.find((s) => s.id === btn.dataset.voidSale);
      if (!sale) return;
      if (!confirm(`Void receipt ${sale.receipt_no}? Stationery stock will be restored.`)) return;
      try {
        await repo.voidSale(sale);
        const [sales, catalog] = await Promise.all([repo.getSales(), repo.getCatalog()]);
        state.sales = sales;
        state.catalog = catalog;
        showToast(`Receipt ${sale.receipt_no} voided`, 'info');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Void failed', 'error');
      }
    });
  });

  // Settings & Roles Events
  document.querySelectorAll<HTMLButtonElement>('[data-demo-role]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.userRole = btn.dataset.demoRole as UserRole;
      showToast(`Switched demo role to ${isAdmin() ? 'Admin' : 'Sales Staff'}`, 'info');
    });
  });

  const profileForm = document.getElementById('profile-name-form') as HTMLFormElement | null;
  profileForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(profileForm);
    const name = String(fd.get('cashier_name') || '').trim();
    if (!name) return;
    try {
      await repo.updateOwnProfileName(state.userId, name);
      state.cashierName = name;
      localStorage.setItem('cyberpos_cashier_name', name);
      state.staffProfiles = await repo.getStaffProfiles();
      showToast('Display name updated');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  });

  const settingsForm = document.getElementById('settings-form') as HTMLFormElement | null;
  settingsForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!isAdmin()) return;
    const fd = new FormData(settingsForm);
    const updated: ShopSettings = {
      id: state.settings.id,
      shop_name: String(fd.get('shop_name') || '').trim(),
      tagline: String(fd.get('tagline') || '').trim(),
      location: String(fd.get('location') || '').trim(),
      phone: String(fd.get('phone') || '').trim(),
      mpesa_type: fd.get('mpesa_type') as ShopSettings['mpesa_type'],
      mpesa_number: String(fd.get('mpesa_number') || '').trim(),
      mpesa_account: String(fd.get('mpesa_account') || '').trim(),
      receipt_footer: String(fd.get('receipt_footer') || '').trim(),
    };
    try {
      state.settings = await repo.saveSettings(updated);
      showToast('Shop settings saved');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save settings', 'error');
    }
  });

  document.querySelectorAll<HTMLSelectElement>('[data-staff-role]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      if (!isAdmin()) return;
      const targetId = sel.dataset.staffRole!;
      const role = sel.value as UserRole;
      try {
        await repo.updateStaffRole(targetId, role);
        state.staffProfiles = await repo.getStaffProfiles();
        showToast(`Updated staff role to ${role === 'admin' ? 'Admin' : 'Sales Staff'}`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Role update failed', 'error');
      }
    });
  });

  // Modal Close
  document.querySelectorAll('[data-close-modal]').forEach((el) => {
    el.addEventListener('click', () => {
      state.modal = null;
      render();
    });
  });

  // Reorder List Modal Bindings
  if (state.modal?.type === 'reorder_list') {
    const modalRef = state.modal;

    document.getElementById('reorder-add-btn')?.addEventListener('click', () => {
      const sel = document.getElementById('reorder-add-select') as HTMLSelectElement | null;
      const itemId = sel?.value;
      if (!itemId) return;
      const item = state.catalog.find((i) => i.id === itemId);
      if (item && !modalRef.lines.some((l) => l.item.id === item.id)) {
        modalRef.lines.push({
          item,
          orderQty: Math.max(item.low_stock_threshold * 2 - item.stock_qty, 10),
        });
        render();
      }
    });

    document.querySelectorAll<HTMLInputElement>('[data-reorder-qty]').forEach((input) => {
      input.addEventListener('change', () => {
        const line = modalRef.lines.find((l) => l.item.id === input.dataset.reorderQty);
        if (line) {
          line.orderQty = Math.max(1, Number(input.value) || 1);
          render();
        }
      });
    });

    document.querySelectorAll<HTMLButtonElement>('[data-reorder-remove]').forEach((btn) => {
      btn.addEventListener('click', () => {
        modalRef.lines = modalRef.lines.filter((l) => l.item.id !== btn.dataset.reorderRemove);
        render();
      });
    });

    document.getElementById('reorder-whatsapp-btn')?.addEventListener('click', async () => {
      const text = formatReorderWhatsAppText(
        modalRef.lines,
        state.settings.shop_name,
        state.cashierName
      );
      try {
        await navigator.clipboard.writeText(text);
        showToast('Order list copied! Ready to paste in WhatsApp.');
      } catch {
        showToast('Could not copy automatically. Use Print or CSV.', 'error');
      }
    });

    document.getElementById('reorder-csv-btn')?.addEventListener('click', () => {
      exportReorderListCSV(modalRef.lines, state.settings.shop_name);
      showToast('Restock order CSV downloaded');
    });

    document.getElementById('reorder-print-btn')?.addEventListener('click', () => {
      printReorderList(modalRef.lines, state.settings, state.cashierName, isAdmin());
    });

    document.getElementById('reorder-pdf-btn')?.addEventListener('click', async () => {
      try {
        await exportReorderListPDF(modalRef.lines, state.settings, state.cashierName, isAdmin());
        showToast('Portrait A4 Stock Order PDF exported');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'PDF export failed', 'error');
      }
    });
  }

  // Checkout Modal Bindings
  if (state.modal?.type === 'checkout') {
    const m = state.modal;
    const total = getCartTotal();

    document.querySelectorAll<HTMLButtonElement>('[data-pay-method]').forEach((btn) => {
      btn.addEventListener('click', () => {
        m.method = btn.dataset.payMethod as PaymentMethod;
        if (m.method === 'cash') m.cashTendered = total;
        if (m.method === 'mpesa') m.mpesaAmount = total;
        if (m.method === 'split') m.mpesaAmount = Math.round(total / 2);
        render();
      });
    });

    document.querySelectorAll<HTMLButtonElement>('[data-quick-cash]').forEach((btn) => {
      btn.addEventListener('click', () => {
        m.cashTendered = Number(btn.dataset.quickCash) || total;
        render();
      });
    });

    const cashInput = document.getElementById('chk-cash-tendered') as HTMLInputElement | null;
    cashInput?.addEventListener('input', () => {
      m.cashTendered = Number(cashInput.value) || 0;
      render();
      const next = document.getElementById('chk-cash-tendered') as HTMLInputElement | null;
      next?.focus();
    });

    const splitMpesa = document.getElementById('chk-split-mpesa') as HTMLInputElement | null;
    splitMpesa?.addEventListener('input', () => {
      m.mpesaAmount = Math.min(total, Math.max(0, Number(splitMpesa.value) || 0));
      render();
      const next = document.getElementById('chk-split-mpesa') as HTMLInputElement | null;
      next?.focus();
    });

    const mpesaCodeInput = document.getElementById('chk-mpesa-code') as HTMLInputElement | null;
    mpesaCodeInput?.addEventListener('input', () => {
      m.mpesaCode = mpesaCodeInput.value.toUpperCase();
    });

    const custNameInput = document.getElementById('chk-cust-name') as HTMLInputElement | null;
    custNameInput?.addEventListener('input', () => {
      m.customerName = custNameInput.value;
    });

    const custPhoneInput = document.getElementById('chk-cust-phone') as HTMLInputElement | null;
    custPhoneInput?.addEventListener('input', () => {
      m.customerPhone = custPhoneInput.value;
    });

    const finalizeSale = async (shouldPrint: boolean) => {
      const subtotal = getCartSubtotal();
      const appliedDiscount = isAdmin() ? state.discount : 0;
      const cashAmount =
        m.method === 'cash' ? total : m.method === 'split' ? Math.max(0, total - m.mpesaAmount) : 0;
      const mpesaAmount = m.method === 'mpesa' ? total : m.method === 'split' ? m.mpesaAmount : 0;
      const amountTendered = m.method === 'cash' ? m.cashTendered : cashAmount;
      const changeGiven = m.method === 'cash' ? Math.max(0, m.cashTendered - total) : 0;

      try {
        const sale = await repo.createSale({
          cashier_name: state.cashierName,
          customer_name: m.customerName.trim() || undefined,
          customer_phone: m.customerPhone.trim() || undefined,
          subtotal,
          discount: appliedDiscount,
          total,
          payment_method: m.method,
          cash_amount: cashAmount,
          mpesa_amount: mpesaAmount,
          amount_tendered: amountTendered,
          change_given: changeGiven,
          mpesa_code: m.mpesaCode.trim().toUpperCase() || undefined,
          items: state.cart.map((l) => ({
            catalog_item_id: l.catalog_item_id,
            item_name: l.name,
            category: l.category,
            item_type: l.item_type,
            quantity: l.quantity,
            unit_price: l.unit_price,
            cost_price: l.cost_price,
            line_total: l.quantity * l.unit_price,
            notes: l.notes || null,
          })),
        });

        state.cart = [];
        state.discount = 0;
        const [sales, catalog] = await Promise.all([repo.getSales(), repo.getCatalog()]);
        state.sales = sales;
        state.catalog = catalog;
        state.modal = { type: 'receipt_preview', sale };
        showToast(`Sale ${sale.receipt_no} completed!`);
        if (shouldPrint) {
          window.setTimeout(() => printReceipt(sale, state.settings), 120);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Checkout failed', 'error');
      }
    };

    document
      .getElementById('complete-sale-print-btn')
      ?.addEventListener('click', () => finalizeSale(true));
    document
      .getElementById('complete-sale-only-btn')
      ?.addEventListener('click', () => finalizeSale(false));
  }

  // Custom Service Modal Form
  const customForm = document.getElementById('custom-service-form') as HTMLFormElement | null;
  customForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!isAdmin()) return;
    const fd = new FormData(customForm);
    addCustomLineToCart(
      String(fd.get('name') || 'Custom Service').trim(),
      fd.get('category') as CategoryKey,
      Number(fd.get('price') || 0),
      Math.max(1, Number(fd.get('quantity') || 1)),
      String(fd.get('notes') || '').trim() || undefined
    );
  });

  // Receipt Preview Print Button
  document.getElementById('print-preview-btn')?.addEventListener('click', () => {
    if (state.modal?.type === 'receipt_preview') {
      printReceipt(state.modal.sale, state.settings);
    }
  });

  // Item Form (Admin Only)
  const itemForm = document.getElementById('item-form') as HTMLFormElement | null;
  itemForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!isAdmin()) return;
    const fd = new FormData(itemForm);
    const id = String(fd.get('id') || '').trim() || undefined;
    try {
      await repo.upsertItem({
        id,
        name: String(fd.get('name') || '').trim(),
        sku: String(fd.get('sku') || '').trim().toUpperCase(),
        category: fd.get('category') as CategoryKey,
        item_type: fd.get('item_type') as 'service' | 'product',
        price: Number(fd.get('price') || 0),
        cost_price: Number(fd.get('cost_price') || 0),
        unit: String(fd.get('unit') || 'pcs').trim(),
        stock_qty: Number(fd.get('stock_qty') || 0),
        low_stock_threshold: Number(fd.get('low_stock_threshold') || 5),
        allow_custom_price: false,
        is_active: true,
      });
      state.catalog = await repo.getCatalog();
      state.modal = null;
      showToast(id ? 'Updated successfully' : 'Added successfully');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Save failed', 'error');
    }
  });

  // Restock Form (Both Admin & Sales Staff)
  const restockForm = document.getElementById('restock-form') as HTMLFormElement | null;
  restockForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(restockForm);
    const id = String(fd.get('id') || '');
    const qty = Number(fd.get('add_qty') || 0);
    if (!id || qty <= 0) return;
    try {
      await repo.restockItem(id, qty);
      state.catalog = await repo.getCatalog();
      state.modal = null;
      showToast(`Restocked +${qty} units`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Restock failed', 'error');
    }
  });

  // Expense / Bill Form (Both Cashier & Admin)
  const expenseForm = document.getElementById('expense-form') as HTMLFormElement | null;
  expenseForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(expenseForm);
    const datePart = String(fd.get('expense_date') || '').trim();
    const nowTime = new Date().toTimeString().slice(0, 8);
    const expenseIso = datePart
      ? new Date(`${datePart}T${nowTime}`).toISOString()
      : new Date().toISOString();
    try {
      await repo.createExpense({
        title: String(fd.get('title') || '').trim(),
        category: fd.get('category') as ExpenseCategory,
        amount: Number(fd.get('amount') || 0),
        payment_method: fd.get('payment_method') as ExpensePaymentMethod,
        mpesa_code: String(fd.get('mpesa_code') || '').trim().toUpperCase() || null,
        paid_to: String(fd.get('paid_to') || '').trim() || null,
        recorded_by: state.cashierName,
        notes: String(fd.get('notes') || '').trim() || null,
        expense_date: expenseIso,
      });
      state.expenses = await repo.getExpenses();
      state.modal = null;
      showToast('Bill / expense recorded');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save bill', 'error');
    }
  });

  // Job Order Form
  const jobForm = document.getElementById('job-form') as HTMLFormElement | null;
  jobForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(jobForm);
    try {
      await repo.createJobOrder({
        customer_name: String(fd.get('customer_name') || '').trim(),
        customer_phone: String(fd.get('customer_phone') || '').trim() || null,
        category: fd.get('category') as JobOrder['category'],
        title: String(fd.get('title') || '').trim(),
        details: String(fd.get('details') || '').trim() || null,
        total_amount: Number(fd.get('total_amount') || 0),
        deposit_paid: Number(fd.get('deposit_paid') || 0),
        mpesa_code: String(fd.get('mpesa_code') || '').trim().toUpperCase() || null,
        status: 'pending',
        due_date: null,
      });
      state.jobs = await repo.getJobOrders();
      state.modal = null;
      showToast('Job order created');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create job', 'error');
    }
  });
}

bootstrap();
