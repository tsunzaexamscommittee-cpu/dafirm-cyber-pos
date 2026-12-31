import type { Expense, ReorderLine, ReportInterval, Sale } from './types';

export function formatKES(amount: number): string {
  const num = Number.isFinite(amount) ? amount : 0;
  return `KSh ${num.toLocaleString('en-KE', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-KE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-KE', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function generateReceiptNo(): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const rand = String(Math.floor(1000 + Math.random() * 9000));
  return `RCP-${yy}${mm}${dd}-${rand}`;
}

export function generateJobNo(): string {
  const rand = String(Math.floor(1000 + Math.random() * 9000));
  return `JOB-${rand}`;
}

export function generateExpenseNo(): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const rand = String(Math.floor(1000 + Math.random() * 9000));
  return `EXP-${yy}${mm}${dd}-${rand}`;
}

export function escapeHtml(str: string | null | undefined): string {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isSameLocalDay(iso: string, refDate = new Date()): boolean {
  const d = new Date(iso);
  return (
    d.getFullYear() === refDate.getFullYear() &&
    d.getMonth() === refDate.getMonth() &&
    d.getDate() === refDate.getDate()
  );
}

export function getIntervalStart(interval: ReportInterval, now = new Date()): Date | null {
  if (interval === 'all') return null;
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (interval === 'daily') return start;
  if (interval === 'weekly') {
    start.setDate(start.getDate() - 6);
    return start;
  }
  if (interval === 'monthly') {
    start.setDate(start.getDate() - 29);
    return start;
  }
  if (interval === 'quarterly') {
    start.setDate(start.getDate() - 89);
    return start;
  }
  // annual (last 365 days)
  start.setDate(start.getDate() - 364);
  return start;
}

export function isWithinInterval(iso: string, interval: ReportInterval, now = new Date()): boolean {
  const start = getIntervalStart(interval, now);
  if (!start) return true;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  return d.getTime() >= start.getTime();
}

export function getIntervalLabel(interval: ReportInterval): string {
  switch (interval) {
    case 'daily':
      return 'Daily (Today)';
    case 'weekly':
      return 'Weekly (Last 7 Days)';
    case 'monthly':
      return 'Monthly (Last 30 Days)';
    case 'quarterly':
      return '3 Months (Last 90 Days)';
    case 'annual':
      return 'Annual (Last 12 Months)';
    case 'all':
      return 'All Time';
  }
}

export function exportExpensesCSV(expenses: Expense[]): void {
  const headers = [
    'Expense No',
    'Date',
    'Title',
    'Category',
    'Paid To',
    'Payment Method',
    'M-Pesa Code',
    'Amount (KES)',
    'Recorded By',
    'Notes',
  ];
  const rows = expenses.map((e) => [
    e.expense_no,
    formatDateTime(e.expense_date),
    e.title,
    e.category,
    e.paid_to || '',
    e.payment_method.toUpperCase(),
    e.mpesa_code || '',
    e.amount,
    e.recorded_by,
    e.notes || '',
  ]);
  const csvContent = [headers, ...rows]
    .map((row) => row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
    .join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `cyber-pos-bills-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportSalesCSV(sales: Sale[]): void {
  const headers = [
    'Receipt No',
    'Date',
    'Cashier',
    'Customer',
    'Phone',
    'Payment Method',
    'M-Pesa Code',
    'Cash (KES)',
    'M-Pesa (KES)',
    'Discount (KES)',
    'Total (KES)',
    'Status',
    'Items',
  ];

  const rows = sales.map((s) => [
    s.receipt_no,
    formatDateTime(s.created_at),
    s.cashier_name,
    s.customer_name || '',
    s.customer_phone || '',
    s.payment_method.toUpperCase(),
    s.mpesa_code || '',
    s.cash_amount,
    s.mpesa_amount,
    s.discount,
    s.total,
    s.status,
    s.items.map((i) => `${i.item_name} x${i.quantity}`).join('; '),
  ]);

  const csvContent = [headers, ...rows]
    .map((row) =>
      row
        .map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`)
        .join(',')
    )
    .join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `cyber-pos-sales-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportReorderListCSV(lines: ReorderLine[], shopName: string): void {
  const headers = ['SKU', 'Item Name', 'Unit', 'Current Stock', 'Low Threshold', 'Order Quantity'];
  const rows = lines.map((l) => [
    l.item.sku,
    l.item.name,
    l.item.unit,
    l.item.stock_qty,
    l.item.low_stock_threshold,
    l.orderQty,
  ]);
  const csvContent = [headers, ...rows]
    .map((row) => row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
    .join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const slug = shopName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'shop';
  a.download = `${slug}-restock-order-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function formatReorderWhatsAppText(
  lines: ReorderLine[],
  shopName: string,
  requestedBy: string
): string {
  const dateStr = new Date().toLocaleDateString('en-KE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const body = lines
    .map(
      (l, idx) =>
        `${idx + 1}. ${l.item.name} (${l.item.sku}) — Order: *${l.orderQty} ${l.item.unit}* (Current stock: ${l.item.stock_qty})`
    )
    .join('\n');
  return `*RESTOCK ORDER LIST*\n${shopName}\nDate: ${dateStr}\nPrepared by: ${requestedBy}\n\n${body}`;
}
