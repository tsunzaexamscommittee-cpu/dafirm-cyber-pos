import {
  CATEGORIES,
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_MAP,
  type CatalogItem,
  type CategoryKey,
  type Expense,
  type ExpenseCategory,
  type JobOrder,
  type PaymentMethod,
  type ReportInterval,
  type Sale,
} from './types';
import {
  escapeHtml,
  formatDateTime,
  formatKES,
  getIntervalLabel,
  isSameLocalDay,
  isWithinInterval,
} from './utils';

interface CashFlowBucket {
  label: string;
  income: number;
  bills: number;
}

function buildCashFlowBuckets(
  sales: Sale[],
  expenses: Expense[],
  interval: ReportInterval
): CashFlowBucket[] {
  const now = new Date();
  const buckets: { key: string; label: string; income: number; bills: number }[] = [];

  if (interval === 'daily') {
    const blocks = [
      { key: '0', label: 'Morning (6–11)' },
      { key: '1', label: 'Midday (12–15)' },
      { key: '2', label: 'Afternoon (16–19)' },
      { key: '3', label: 'Evening (20–5)' },
    ];
    for (const b of blocks) buckets.push({ ...b, income: 0, bills: 0 });
    const getBlock = (iso: string) => {
      const h = new Date(iso).getHours();
      if (h >= 6 && h <= 11) return 0;
      if (h >= 12 && h <= 15) return 1;
      if (h >= 16 && h <= 19) return 2;
      return 3;
    };
    for (const s of sales) buckets[getBlock(s.created_at)].income += s.total;
    for (const e of expenses) buckets[getBlock(e.expense_date)].bills += e.amount;
    return buckets;
  }

  if (interval === 'weekly') {
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-KE', { weekday: 'short', day: 'numeric' });
      buckets.push({ key, label, income: 0, bills: 0 });
    }
    const map = new Map(buckets.map((b) => [b.key, b]));
    for (const s of sales) {
      const b = map.get(new Date(s.created_at).toISOString().slice(0, 10));
      if (b) b.income += s.total;
    }
    for (const e of expenses) {
      const b = map.get(new Date(e.expense_date).toISOString().slice(0, 10));
      if (b) b.bills += e.amount;
    }
    return buckets;
  }

  if (interval === 'monthly') {
    // 5 rolling 6-day windows covering 30 days
    for (let i = 4; i >= 0; i--) {
      const end = new Date(now);
      end.setDate(now.getDate() - i * 6);
      const start = new Date(end);
      start.setDate(end.getDate() - 5);
      const label = `${start.toLocaleDateString('en-KE', { day: 'numeric', month: 'short' })}–${end.getDate()}`;
      buckets.push({ key: String(i), label, income: 0, bills: 0 });
    }
    const getIdx = (iso: string) => {
      const diffDays = Math.floor((now.getTime() - new Date(iso).getTime()) / 86400000);
      const idx = 4 - Math.floor(Math.max(0, Math.min(29, diffDays)) / 6);
      return Math.max(0, Math.min(4, idx));
    };
    for (const s of sales) buckets[getIdx(s.created_at)].income += s.total;
    for (const e of expenses) buckets[getIdx(e.expense_date)].bills += e.amount;
    return buckets;
  }

  if (interval === 'quarterly') {
    // Last 3 months by calendar month
    for (let i = 2; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-KE', { month: 'short', year: '2-digit' });
      buckets.push({ key, label, income: 0, bills: 0 });
    }
    const map = new Map(buckets.map((b) => [b.key, b]));
    for (const s of sales) {
      const d = new Date(s.created_at);
      const b = map.get(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
      if (b) b.income += s.total;
    }
    for (const e of expenses) {
      const d = new Date(e.expense_date);
      const b = map.get(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
      if (b) b.bills += e.amount;
    }
    return buckets;
  }

  // annual or all -> last 12 months
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('en-KE', { month: 'short' });
    buckets.push({ key, label, income: 0, bills: 0 });
  }
  const map = new Map(buckets.map((b) => [b.key, b]));
  for (const s of sales) {
    const d = new Date(s.created_at);
    const b = map.get(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    if (b) b.income += s.total;
  }
  for (const e of expenses) {
    const d = new Date(e.expense_date);
    const b = map.get(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    if (b) b.bills += e.amount;
  }
  return buckets;
}

export function renderBillsView(params: {
  expenses: Expense[];
  period: 'today' | 'all';
  search: string;
  isAdmin: boolean;
}): string {
  const { expenses, period, search, isAdmin } = params;
  const q = search.trim().toLowerCase();

  const todayExpenses = expenses.filter((e) => isSameLocalDay(e.expense_date));
  const todayTotal = todayExpenses.reduce((s, e) => s + e.amount, 0);
  const todayCash = todayExpenses
    .filter((e) => e.payment_method === 'cash')
    .reduce((s, e) => s + e.amount, 0);
  const todayMpesa = todayExpenses
    .filter((e) => e.payment_method === 'mpesa')
    .reduce((s, e) => s + e.amount, 0);

  const filtered = expenses.filter((e) => {
    const matchPeriod = period === 'all' || isSameLocalDay(e.expense_date);
    const matchQ =
      !q ||
      e.title.toLowerCase().includes(q) ||
      (e.paid_to || '').toLowerCase().includes(q) ||
      (e.mpesa_code || '').toLowerCase().includes(q) ||
      e.expense_no.toLowerCase().includes(q);
    return matchPeriod && matchQ;
  });

  return `
    <div class="max-w-7xl w-full mx-auto p-4 space-y-4">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 class="text-xl font-bold text-slate-900">Daily Bills &amp; Shop Expenses</h2>
          <p class="text-xs text-slate-500">Record daily shop expenses (KPLC tokens, Wi-Fi, toner, paper, transport, petty cash). Automatically feeds Admin Cash Flow &amp; Balance Sheet.</p>
        </div>
        <button id="open-expense-form-btn"
          class="inline-flex items-center gap-2 px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold rounded-xl shadow-sm cursor-pointer">
          <i data-lucide="plus" class="w-4 h-4"></i>
          <span>Record Bill / Expense</span>
        </button>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div class="bg-white rounded-2xl border border-rose-200 bg-rose-50/30 p-4">
          <div class="text-xs font-semibold text-rose-700">Today's Total Bills (${todayExpenses.length})</div>
          <div class="text-2xl font-extrabold text-rose-700 mt-1">${formatKES(todayTotal)}</div>
        </div>
        <div class="bg-white rounded-2xl border border-slate-200 p-4">
          <div class="text-xs font-semibold text-slate-500">Paid from Cash Drawer Today</div>
          <div class="text-2xl font-extrabold text-slate-900 mt-1">${formatKES(todayCash)}</div>
        </div>
        <div class="bg-white rounded-2xl border border-emerald-200 p-4">
          <div class="text-xs font-semibold text-emerald-700">Paid via M-Pesa Today</div>
          <div class="text-2xl font-extrabold text-emerald-700 mt-1">${formatKES(todayMpesa)}</div>
        </div>
      </div>

      <div class="flex flex-col sm:flex-row gap-2">
        <input id="bills-search" type="text" value="${escapeHtml(search)}"
          placeholder="Search bills by description, vendor, M-Pesa code..."
          class="flex-1 px-3.5 py-2 bg-white rounded-xl border border-slate-200 text-sm outline-none focus:border-rose-500" />
        <div class="inline-flex bg-white border border-slate-200 rounded-xl p-1">
          <button data-bills-period="today" class="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
            period === 'today' ? 'bg-slate-900 text-white' : 'text-slate-600'
          }">Today</button>
          <button data-bills-period="all" class="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
            period === 'all' ? 'bg-slate-900 text-white' : 'text-slate-600'
          }">All Bills</button>
        </div>
      </div>

      <div class="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-xs">
        <table class="w-full text-left text-sm">
          <thead class="bg-slate-50 border-b border-slate-200 text-xs text-slate-500 uppercase">
            <tr>
              <th class="px-4 py-3">Bill &amp; Date</th>
              <th class="px-4 py-3">Category</th>
              <th class="px-4 py-3">Paid To / Method</th>
              <th class="px-4 py-3">Recorded By</th>
              <th class="px-4 py-3 text-right">Amount</th>
              ${isAdmin ? `<th class="px-4 py-3 text-right">Action</th>` : ''}
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            ${
              filtered.length === 0
                ? `<tr><td colspan="${isAdmin ? 6 : 5}" class="px-4 py-10 text-center text-slate-500">
                     No bills recorded for this period. Click <strong>Record Bill / Expense</strong> above to log one.
                   </td></tr>`
                : filtered
                    .map((exp) => {
                      const cat = EXPENSE_CATEGORY_MAP[exp.category] || EXPENSE_CATEGORY_MAP.other;
                      return `
                        <tr class="hover:bg-slate-50/70">
                          <td class="px-4 py-3">
                            <div class="font-semibold text-slate-900">${escapeHtml(exp.title)}</div>
                            <div class="text-[11px] text-slate-400 font-mono">${escapeHtml(exp.expense_no)} &bull; ${formatDateTime(exp.expense_date)}</div>
                            ${exp.notes ? `<div class="text-[11px] text-slate-500 mt-0.5">${escapeHtml(exp.notes)}</div>` : ''}
                          </td>
                          <td class="px-4 py-3">
                            <span class="text-xs font-semibold px-2 py-0.5 rounded-full border ${cat.badgeClass}">${cat.label}</span>
                          </td>
                          <td class="px-4 py-3 text-xs">
                            <div class="font-semibold text-slate-800">${escapeHtml(exp.paid_to || '—')}</div>
                            <div class="flex items-center gap-1.5 mt-0.5">
                              <span class="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                exp.payment_method === 'mpesa'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : exp.payment_method === 'bank'
                                  ? 'bg-indigo-100 text-indigo-800'
                                  : 'bg-slate-100 text-slate-700'
                              }">${exp.payment_method}</span>
                              ${exp.mpesa_code ? `<span class="font-mono text-[11px] text-slate-500">${escapeHtml(exp.mpesa_code)}</span>` : ''}
                            </div>
                          </td>
                          <td class="px-4 py-3 text-xs text-slate-600">${escapeHtml(exp.recorded_by)}</td>
                          <td class="px-4 py-3 text-right font-extrabold text-rose-700 whitespace-nowrap">-${formatKES(exp.amount)}</td>
                          ${
                            isAdmin
                              ? `<td class="px-4 py-3 text-right">
                                   <button data-delete-expense="${exp.id}" title="Delete Bill" class="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer">
                                     <i data-lucide="trash-2" class="w-4 h-4"></i>
                                   </button>
                                 </td>`
                              : ''
                          }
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

export function renderAdminReportsView(params: {
  sales: Sale[];
  expenses: Expense[];
  catalog: CatalogItem[];
  jobs: JobOrder[];
  interval: ReportInterval;
  methodFilter: 'all' | PaymentMethod;
  search: string;
}): string {
  const { sales, expenses, catalog, jobs, interval, methodFilter, search } = params;
  const q = search.trim().toLowerCase();

  const intervalSales = sales.filter((s) => isWithinInterval(s.created_at, interval));
  const validIntervalSales = intervalSales.filter((s) => s.status === 'completed');
  const intervalExpenses = expenses.filter((e) => isWithinInterval(e.expense_date, interval));

  // Income & COGS
  const totalIncome = validIntervalSales.reduce((s, r) => s + r.total, 0);
  const cashIn = validIntervalSales.reduce((s, r) => s + r.cash_amount, 0);
  const mpesaIn = validIntervalSales.reduce((s, r) => s + r.mpesa_amount, 0);
  const totalCogs = validIntervalSales.reduce(
    (s, r) => s + r.items.reduce((isum, it) => isum + it.cost_price * it.quantity, 0),
    0
  );
  const grossProfit = totalIncome - totalCogs;

  // Bills / Outflows
  const totalBills = intervalExpenses.reduce((s, e) => s + e.amount, 0);
  const cashOut = intervalExpenses
    .filter((e) => e.payment_method === 'cash')
    .reduce((s, e) => s + e.amount, 0);
  const mpesaOut = intervalExpenses
    .filter((e) => e.payment_method === 'mpesa')
    .reduce((s, e) => s + e.amount, 0);
  const bankOut = intervalExpenses
    .filter((e) => e.payment_method === 'bank')
    .reduce((s, e) => s + e.amount, 0);

  // Cash Flow & Balance Sheet
  const netCashDrawer = cashIn - cashOut;
  const netMpesaFlow = mpesaIn - mpesaOut;
  const netCashFlow = totalIncome - totalBills;
  const netProfit = grossProfit - totalBills;

  // Current Balance Sheet Assets
  const stockAssetValue = catalog
    .filter((i) => i.item_type === 'product')
    .reduce((s, i) => s + i.stock_qty * i.cost_price, 0);
  const jobReceivables = jobs
    .filter((j) => j.status !== 'collected' && j.status !== 'cancelled')
    .reduce((s, j) => s + Math.max(0, j.total_amount - j.deposit_paid), 0);

  // Department Revenue Breakdown
  const deptRevenue: Record<CategoryKey, number> = {
    cyber: 0,
    printing: 0,
    graphics: 0,
    passport: 0,
    stationery: 0,
  };
  for (const s of validIntervalSales) {
    for (const it of s.items) {
      if (it.category in deptRevenue) deptRevenue[it.category] += it.line_total;
    }
  }

  // Expense Category Breakdown
  const billByCat: Record<ExpenseCategory, number> = {
    utilities: 0,
    internet: 0,
    rent: 0,
    supplies: 0,
    printing_consumables: 0,
    salaries: 0,
    maintenance: 0,
    transport: 0,
    other: 0,
  };
  for (const e of intervalExpenses) {
    if (e.category in billByCat) billByCat[e.category] += e.amount;
  }

  // Cash Flow Chart Buckets
  const buckets = buildCashFlowBuckets(validIntervalSales, intervalExpenses, interval);
  const maxBucket = Math.max(1, ...buckets.map((b) => Math.max(b.income, b.bills)));

  // Filtered Sales Table
  const filteredSales = intervalSales.filter((s) => {
    const matchMethod = methodFilter === 'all' || s.payment_method === methodFilter;
    const matchQ =
      !q ||
      s.receipt_no.toLowerCase().includes(q) ||
      (s.mpesa_code || '').toLowerCase().includes(q) ||
      (s.customer_name || '').toLowerCase().includes(q);
    return matchMethod && matchQ;
  });

  const intervals: { key: ReportInterval; label: string }[] = [
    { key: 'daily', label: 'Daily' },
    { key: 'weekly', label: 'Weekly' },
    { key: 'monthly', label: 'Monthly' },
    { key: 'quarterly', label: '3 Months' },
    { key: 'annual', label: 'Annual' },
    { key: 'all', label: 'All Time' },
  ];

  return `
    <div class="max-w-7xl w-full mx-auto p-4 space-y-5">
      <!-- Header & Interval Tabs -->
      <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 class="text-xl font-bold text-slate-900">Financial Reports, Cash Flow &amp; Balance Sheet</h2>
          <p class="text-xs text-slate-500">Period: <strong>${getIntervalLabel(interval)}</strong> &bull; Admin Financial Analytics</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <div class="inline-flex flex-wrap bg-white border border-slate-200 rounded-xl p-1 shadow-xs">
            ${intervals
              .map(
                (iv) => `<button data-report-interval="${iv.key}" class="px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition ${
                  interval === iv.key
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }">${iv.label}</button>`
              )
              .join('')}
          </div>
          <button id="export-csv-btn"
            class="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 cursor-pointer">
            <i data-lucide="download" class="w-3.5 h-3.5"></i>
            <span>Sales CSV</span>
          </button>
          <button id="export-bills-csv-btn"
            class="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 cursor-pointer">
            <i data-lucide="download" class="w-3.5 h-3.5"></i>
            <span>Bills CSV</span>
          </button>
        </div>
      </div>

      <!-- Executive KPIs -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div class="bg-white rounded-2xl border border-emerald-200 bg-emerald-50/30 p-4">
          <div class="text-xs font-semibold text-emerald-800">Total Income (${validIntervalSales.length} sales)</div>
          <div class="text-2xl font-extrabold text-emerald-700 mt-1">${formatKES(totalIncome)}</div>
          <div class="text-[11px] text-slate-500 mt-1">Cash: ${formatKES(cashIn)} &bull; M-Pesa: ${formatKES(mpesaIn)}</div>
        </div>
        <div class="bg-white rounded-2xl border border-rose-200 bg-rose-50/30 p-4">
          <div class="text-xs font-semibold text-rose-800">Total Bills (${intervalExpenses.length} bills)</div>
          <div class="text-2xl font-extrabold text-rose-700 mt-1">${formatKES(totalBills)}</div>
          <div class="text-[11px] text-slate-500 mt-1">Cash: ${formatKES(cashOut)} &bull; M-Pesa: ${formatKES(mpesaOut)}</div>
        </div>
        <div class="bg-white rounded-2xl border ${
          netCashFlow >= 0 ? 'border-emerald-300' : 'border-rose-300'
        } p-4">
          <div class="text-xs font-semibold text-slate-500">Net Cash Flow (Income − Bills)</div>
          <div class="text-2xl font-extrabold mt-1 ${
            netCashFlow >= 0 ? 'text-emerald-700' : 'text-rose-700'
          }">${netCashFlow >= 0 ? '+' : ''}${formatKES(netCashFlow)}</div>
          <div class="text-[11px] text-slate-500 mt-1">Before stationery COGS</div>
        </div>
        <div class="bg-white rounded-2xl border border-indigo-200 bg-indigo-50/20 p-4">
          <div class="text-xs font-semibold text-indigo-800">Net Profit (After COGS &amp; Bills)</div>
          <div class="text-2xl font-extrabold mt-1 ${
            netProfit >= 0 ? 'text-indigo-700' : 'text-rose-700'
          }">${netProfit >= 0 ? '+' : ''}${formatKES(netProfit)}</div>
          <div class="text-[11px] text-slate-500 mt-1">COGS: ${formatKES(totalCogs)}</div>
        </div>
      </div>

      <!-- Cash Flow Analysis + Visual Trend Chart -->
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <!-- Cash Flow Channels -->
        <div class="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-xs">
          <div class="flex items-center justify-between">
            <h3 class="text-sm font-bold text-slate-900 flex items-center gap-2">
              <i data-lucide="arrow-left-right" class="w-4 h-4 text-emerald-600"></i>
              <span>Cash Flow Analysis</span>
            </h3>
            <span class="text-[11px] font-semibold text-slate-400">${getIntervalLabel(interval)}</span>
          </div>

          <div class="space-y-2.5 text-sm">
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div class="flex justify-between text-xs text-slate-500">
                <span>Cash Drawer Flow</span>
                <span>In ${formatKES(cashIn)} &minus; Out ${formatKES(cashOut)}</span>
              </div>
              <div class="flex justify-between items-baseline mt-1">
                <span class="font-semibold text-slate-800">Net Cash in Drawer</span>
                <span class="text-base font-extrabold ${
                  netCashDrawer >= 0 ? 'text-emerald-700' : 'text-rose-700'
                }">${formatKES(netCashDrawer)}</span>
              </div>
            </div>

            <div class="p-3 rounded-xl bg-emerald-50/50 border border-emerald-200">
              <div class="flex justify-between text-xs text-emerald-800/80">
                <span>M-Pesa Till / Paybill Flow</span>
                <span>In ${formatKES(mpesaIn)} &minus; Out ${formatKES(mpesaOut)}</span>
              </div>
              <div class="flex justify-between items-baseline mt-1">
                <span class="font-semibold text-emerald-950">Net M-Pesa Flow</span>
                <span class="text-base font-extrabold ${
                  netMpesaFlow >= 0 ? 'text-emerald-700' : 'text-rose-700'
                }">${formatKES(netMpesaFlow)}</span>
              </div>
            </div>

            ${
              bankOut > 0
                ? `<div class="p-3 rounded-xl bg-indigo-50/50 border border-indigo-200 flex justify-between items-center">
                     <span class="text-xs font-semibold text-indigo-900">Bank / Transfer Bills Paid</span>
                     <span class="text-sm font-extrabold text-rose-700">-${formatKES(bankOut)}</span>
                   </div>`
                : ''
            }

            <div class="pt-2 border-t border-slate-200 flex justify-between items-center">
              <span class="font-bold text-slate-900">Total Net Cash Flow</span>
              <span class="text-lg font-extrabold ${
                netCashFlow >= 0 ? 'text-emerald-700' : 'text-rose-700'
              }">${netCashFlow >= 0 ? '+' : ''}${formatKES(netCashFlow)}</span>
            </div>
          </div>
        </div>

        <!-- Cash Flow Bar Chart -->
        <div class="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between shadow-xs">
          <div class="flex items-center justify-between mb-4">
            <h3 class="text-sm font-bold text-slate-900">Income vs. Bills Trend</h3>
            <div class="flex items-center gap-3 text-[11px] font-semibold">
              <span class="inline-flex items-center gap-1 text-emerald-700"><span class="w-2.5 h-2.5 rounded-sm bg-emerald-500"></span>Income</span>
              <span class="inline-flex items-center gap-1 text-rose-700"><span class="w-2.5 h-2.5 rounded-sm bg-rose-500"></span>Bills</span>
            </div>
          </div>

          <div class="grid gap-2 items-end h-44 pt-4" style="grid-template-columns: repeat(${buckets.length}, minmax(0, 1fr));">
            ${buckets
              .map((b) => {
                const incPct = Math.max(b.income > 0 ? 6 : 0, Math.round((b.income / maxBucket) * 100));
                const billPct = Math.max(b.bills > 0 ? 6 : 0, Math.round((b.bills / maxBucket) * 100));
                return `
                  <div class="flex flex-col items-center gap-1.5 h-full justify-end">
                    <div class="w-full flex items-end justify-center gap-1 h-32">
                      <div title="Income: ${formatKES(b.income)}" class="w-1/2 max-w-[18px] bg-emerald-500 rounded-t-md transition-all" style="height:${incPct}%"></div>
                      <div title="Bills: ${formatKES(b.bills)}" class="w-1/2 max-w-[18px] bg-rose-500 rounded-t-md transition-all" style="height:${billPct}%"></div>
                    </div>
                    <span class="text-[10px] font-semibold text-slate-500 truncate max-w-full">${escapeHtml(b.label)}</span>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>
      </div>

      <!-- Balance Sheet: Income vs Bills -->
      <div class="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <div class="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
          <div class="flex items-center gap-2">
            <i data-lucide="scale" class="w-4 h-4 text-emerald-400"></i>
            <h3 class="text-sm font-bold">Balance Sheet — Income vs. Bills (${getIntervalLabel(interval)})</h3>
          </div>
          <span class="text-xs font-bold ${netCashFlow >= 0 ? 'text-emerald-400' : 'text-rose-400'}">
            Net Balance: ${netCashFlow >= 0 ? '+' : ''}${formatKES(netCashFlow)}
          </span>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200">
          <!-- Left: Income & Shop Assets -->
          <div class="p-5 space-y-4">
            <div>
              <h4 class="text-xs font-bold uppercase tracking-wider text-emerald-700 mb-2">Income by Department</h4>
              <div class="space-y-1.5 text-sm">
                ${CATEGORIES.map(
                  (c) => `
                  <div class="flex justify-between py-1 border-b border-slate-100">
                    <span class="text-slate-600">${c.label}</span>
                    <span class="font-semibold text-slate-900">${formatKES(deptRevenue[c.key])}</span>
                  </div>`
                ).join('')}
                <div class="flex justify-between pt-2 text-base font-extrabold text-emerald-700">
                  <span>Total Sales Income</span>
                  <span>${formatKES(totalIncome)}</span>
                </div>
              </div>
            </div>

            <div class="pt-3 border-t border-slate-200">
              <h4 class="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Current Shop Assets</h4>
              <div class="space-y-1.5 text-sm">
                <div class="flex justify-between py-1 border-b border-slate-100">
                  <span class="text-slate-600">Stationery Inventory (at Cost)</span>
                  <span class="font-semibold text-slate-900">${formatKES(stockAssetValue)}</span>
                </div>
                <div class="flex justify-between py-1">
                  <span class="text-slate-600">Pending Job Order Balances (Receivables)</span>
                  <span class="font-semibold text-slate-900">${formatKES(jobReceivables)}</span>
                </div>
              </div>
            </div>
          </div>

          <!-- Right: Bills / Expenses & Net Position -->
          <div class="p-5 space-y-4 flex flex-col justify-between">
            <div>
              <h4 class="text-xs font-bold uppercase tracking-wider text-rose-700 mb-2">Bills &amp; Operating Expenses</h4>
              <div class="space-y-1.5 text-sm">
                ${EXPENSE_CATEGORIES.filter((c) => billByCat[c.key] > 0).length === 0
                  ? `<div class="py-3 text-xs text-slate-400 italic">No bills recorded in this period.</div>`
                  : EXPENSE_CATEGORIES.filter((c) => billByCat[c.key] > 0)
                      .map(
                        (c) => `
                        <div class="flex justify-between py-1 border-b border-slate-100">
                          <span class="text-slate-600">${c.label}</span>
                          <span class="font-semibold text-rose-700">${formatKES(billByCat[c.key])}</span>
                        </div>`
                      )
                      .join('')}
                <div class="flex justify-between pt-2 text-base font-extrabold text-rose-700">
                  <span>Total Bills Paid</span>
                  <span>${formatKES(totalBills)}</span>
                </div>
              </div>
            </div>

            <div class="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-sm">
              <div class="flex justify-between text-slate-600">
                <span>Cost of Goods Sold (COGS)</span>
                <span class="font-semibold">${formatKES(totalCogs)}</span>
              </div>
              <div class="flex justify-between text-slate-800 font-bold">
                <span>Income minus Bills</span>
                <span class="${netCashFlow >= 0 ? 'text-emerald-700' : 'text-rose-700'}">${netCashFlow >= 0 ? '+' : ''}${formatKES(netCashFlow)}</span>
              </div>
              <div class="flex justify-between pt-2 border-t border-slate-200 text-base font-extrabold">
                <span>Net Profit (Income &minus; COGS &minus; Bills)</span>
                <span class="${netProfit >= 0 ? 'text-indigo-700' : 'text-rose-700'}">${netProfit >= 0 ? '+' : ''}${formatKES(netProfit)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Sales Receipt History -->
      <div class="space-y-2.5">
        <div class="flex flex-col sm:flex-row gap-2">
          <input id="report-search" type="text" value="${escapeHtml(search)}"
            placeholder="Search receipts by receipt #, M-Pesa code, or customer..."
            class="flex-1 px-3.5 py-2 bg-white rounded-xl border border-slate-200 text-sm outline-none focus:border-emerald-500" />
          <div class="flex gap-1.5">
            ${(['all', 'mpesa', 'cash', 'split'] as const)
              .map((m) => {
                const active = methodFilter === m;
                return `<button data-report-method="${m}" class="px-3 py-2 rounded-xl text-xs font-semibold border uppercase cursor-pointer ${
                  active
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }">${m}</button>`;
              })
              .join('')}
          </div>
        </div>

        <div class="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-xs">
          <table class="w-full text-left text-sm">
            <thead class="bg-slate-50 border-b border-slate-200 text-xs text-slate-500 uppercase">
              <tr>
                <th class="px-4 py-3">Receipt &amp; Time</th>
                <th class="px-4 py-3">Items</th>
                <th class="px-4 py-3">Payment</th>
                <th class="px-4 py-3 text-right">Total</th>
                <th class="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${
                filteredSales.length === 0
                  ? `<tr><td colspan="5" class="px-4 py-8 text-center text-slate-500">No sales found for ${getIntervalLabel(interval)}.</td></tr>`
                  : filteredSales
                      .map(
                        (sale) => `
                        <tr class="${sale.status === 'voided' ? 'opacity-50 bg-rose-50/30' : 'hover:bg-slate-50/70'}">
                          <td class="px-4 py-3 whitespace-nowrap">
                            <div class="font-bold text-slate-900">${escapeHtml(sale.receipt_no)}</div>
                            <div class="text-[11px] text-slate-500">${formatDateTime(sale.created_at)} &bull; ${escapeHtml(sale.cashier_name)}</div>
                          </td>
                          <td class="px-4 py-3">
                            <div class="text-xs text-slate-800 max-w-md truncate">
                              ${sale.items.map((i) => `${escapeHtml(i.item_name)} ×${i.quantity}`).join(', ')}
                            </div>
                            ${
                              sale.customer_name
                                ? `<div class="text-[11px] text-slate-500">Client: ${escapeHtml(sale.customer_name)}</div>`
                                : ''
                            }
                          </td>
                          <td class="px-4 py-3 whitespace-nowrap">
                            <span class="px-2 py-0.5 rounded-full text-[11px] font-bold uppercase ${
                              sale.payment_method === 'mpesa'
                                ? 'bg-emerald-100 text-emerald-800'
                                : sale.payment_method === 'split'
                                ? 'bg-indigo-100 text-indigo-800'
                                : 'bg-slate-100 text-slate-700'
                            }">${sale.payment_method}</span>
                            ${
                              sale.mpesa_code
                                ? `<div class="text-[11px] font-mono text-slate-600 mt-0.5">${escapeHtml(sale.mpesa_code)}</div>`
                                : ''
                            }
                          </td>
                          <td class="px-4 py-3 text-right font-extrabold whitespace-nowrap ${
                            sale.status === 'voided' ? 'line-through text-rose-600' : 'text-slate-900'
                          }">
                            ${formatKES(sale.total)}
                          </td>
                          <td class="px-4 py-3 text-right whitespace-nowrap">
                            <button data-preview-sale="${sale.id}" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold mr-1 cursor-pointer">Receipt</button>
                            ${
                              sale.status === 'completed'
                                ? `<button data-void-sale="${sale.id}" class="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold cursor-pointer">Void</button>`
                                : `<span class="text-xs font-semibold text-rose-600">Voided</span>`
                            }
                          </td>
                        </tr>
                      `
                      )
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}
