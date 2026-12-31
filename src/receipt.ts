import type { ReorderLine, Sale, ShopSettings } from './types';
import { escapeHtml, formatDateTime, formatKES } from './utils';

const LOGO_URL = '/logo.jpeg';

function triggerPrintAfterImages(container: HTMLElement): void {
  const imgs = Array.from(container.querySelectorAll('img'));
  if (imgs.length === 0) {
    window.print();
    return;
  }
  Promise.all(
    imgs.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) return resolve();
          img.onload = () => resolve();
          img.onerror = () => resolve();
        })
    )
  ).then(() => window.print());
}

export function renderReceiptHtml(sale: Sale, settings: ShopSettings): string {
  const mpesaInfo =
    settings.mpesa_number
      ? `${settings.mpesa_type}: ${escapeHtml(settings.mpesa_number)}${
          settings.mpesa_account ? ` | Acc: ${escapeHtml(settings.mpesa_account)}` : ''
        }`
      : '';

  const itemRows = sale.items
    .map(
      (item) => `
      <tr>
        <td style="padding:3px 0; vertical-align:top;">
          <div style="font-weight:600;">${escapeHtml(item.item_name)}</div>
          <div style="font-size:10px; color:#333;">${item.quantity} x ${formatKES(item.unit_price)}${
            item.notes ? ` (${escapeHtml(item.notes)})` : ''
          }</div>
        </td>
        <td style="padding:3px 0; text-align:right; vertical-align:top; white-space:nowrap; font-weight:600;">
          ${formatKES(item.line_total)}
        </td>
      </tr>`
    )
    .join('');

  return `
    <div style="width:100%; max-width:300px; margin:0 auto; font-family:'Courier New', Courier, monospace; font-size:12px; color:#000;">
      <div style="text-align:center; border-bottom:1px dashed #000; padding-bottom:8px; margin-bottom:8px;">
        <img src="${LOGO_URL}" alt="${escapeHtml(settings.shop_name)} Logo"
          style="max-width:170px; max-height:68px; width:auto; height:auto; object-fit:contain; margin:0 auto 6px; display:block;" />
        <div style="font-size:15px; font-weight:700; text-transform:uppercase;">${escapeHtml(settings.shop_name)}</div>
        <div style="font-size:10px; margin-top:2px;">${escapeHtml(settings.tagline)}</div>
        <div style="font-size:11px; margin-top:3px;">${escapeHtml(settings.location)}</div>
        <div style="font-size:11px;">Tel: ${escapeHtml(settings.phone)}</div>
        ${mpesaInfo ? `<div style="font-size:11px; font-weight:700; margin-top:2px;">M-PESA ${mpesaInfo}</div>` : ''}
      </div>

      <div style="font-size:11px; border-bottom:1px dashed #000; padding-bottom:6px; margin-bottom:8px;">
        <div><strong>Receipt:</strong> ${escapeHtml(sale.receipt_no)}</div>
        <div><strong>Date:</strong> ${formatDateTime(sale.created_at)}</div>
        <div><strong>Cashier:</strong> ${escapeHtml(sale.cashier_name)}</div>
        ${sale.customer_name ? `<div><strong>Customer:</strong> ${escapeHtml(sale.customer_name)}</div>` : ''}
        ${sale.customer_phone ? `<div><strong>Phone:</strong> ${escapeHtml(sale.customer_phone)}</div>` : ''}
        ${sale.status === 'voided' ? `<div style="font-weight:700; text-align:center; margin-top:4px;">*** VOIDED RECEIPT ***</div>` : ''}
      </div>

      <table style="width:100%; border-collapse:collapse; margin-bottom:8px;">
        <thead>
          <tr style="border-bottom:1px dashed #000; font-size:11px;">
            <th style="text-align:left; padding-bottom:4px;">Item</th>
            <th style="text-align:right; padding-bottom:4px;">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${itemRows}
        </tbody>
      </table>

      <div style="border-top:1px dashed #000; padding-top:6px; font-size:12px;">
        <div style="display:flex; justify-content:space-between;">
          <span>Subtotal:</span>
          <span>${formatKES(sale.subtotal)}</span>
        </div>
        ${
          sale.discount > 0
            ? `<div style="display:flex; justify-content:space-between;">
                 <span>Discount:</span>
                 <span>-${formatKES(sale.discount)}</span>
               </div>`
            : ''
        }
        <div style="display:flex; justify-content:space-between; font-size:14px; font-weight:700; margin-top:4px; padding-top:4px; border-top:1px solid #000;">
          <span>TOTAL:</span>
          <span>${formatKES(sale.total)}</span>
        </div>
      </div>

      <div style="border-top:1px dashed #000; margin-top:8px; padding-top:6px; font-size:11px;">
        <div style="display:flex; justify-content:space-between;">
          <span>Payment:</span>
          <span style="font-weight:700; text-transform:uppercase;">${escapeHtml(sale.payment_method)}</span>
        </div>
        ${
          sale.cash_amount > 0
            ? `<div style="display:flex; justify-content:space-between;"><span>Cash Paid:</span><span>${formatKES(sale.amount_tendered || sale.cash_amount)}</span></div>`
            : ''
        }
        ${
          sale.mpesa_amount > 0
            ? `<div style="display:flex; justify-content:space-between;"><span>M-Pesa Paid:</span><span>${formatKES(sale.mpesa_amount)}</span></div>`
            : ''
        }
        ${
          sale.mpesa_code
            ? `<div style="display:flex; justify-content:space-between;"><span>M-Pesa Code:</span><span style="font-weight:700;">${escapeHtml(sale.mpesa_code)}</span></div>`
            : ''
        }
        ${
          sale.change_given > 0
            ? `<div style="display:flex; justify-content:space-between; font-weight:700;"><span>Change:</span><span>${formatKES(sale.change_given)}</span></div>`
            : ''
        }
      </div>

      <div style="text-align:center; border-top:1px dashed #000; margin-top:10px; padding-top:8px; font-size:11px;">
        <div>${escapeHtml(settings.receipt_footer)}</div>
        <div style="font-size:10px; margin-top:4px;">Dafirm Cyber POS</div>
      </div>
    </div>
  `;
}

export function printReceipt(sale: Sale, settings: ShopSettings): void {
  const container = document.getElementById('receipt-print-area');
  if (!container) return;
  document.body.classList.remove('print-a4');
  container.innerHTML = renderReceiptHtml(sale, settings);
  triggerPrintAfterImages(container);
}

export function renderReorderListHtml(
  lines: ReorderLine[],
  settings: ShopSettings,
  requestedBy: string,
  includeCosts: boolean
): string {
  const totalUnits = lines.reduce((s, l) => s + l.orderQty, 0);
  const estTotal = lines.reduce((s, l) => s + l.orderQty * l.item.cost_price, 0);

  const rows = lines
    .map(
      (l, idx) => `
      <tr style="border-bottom:1px solid #e2e8f0; background:${idx % 2 === 1 ? '#f8fafc' : '#ffffff'};">
        <td style="padding:8px 6px; text-align:center;">${idx + 1}</td>
        <td style="padding:8px 6px; font-family:monospace; font-weight:700;">${escapeHtml(l.item.sku || '—')}</td>
        <td style="padding:8px 6px; font-weight:600; color:#0f172a;">${escapeHtml(l.item.name)}</td>
        <td style="padding:8px 6px; text-align:center;">${l.item.stock_qty} ${escapeHtml(l.item.unit)}</td>
        <td style="padding:8px 6px; text-align:center;">${l.item.low_stock_threshold}</td>
        <td style="padding:8px 6px; text-align:center; font-weight:800; color:#0b3d91;">${l.orderQty} ${escapeHtml(l.item.unit)}</td>
        ${
          includeCosts
            ? `<td style="padding:8px 6px; text-align:right;">${formatKES(l.item.cost_price)}</td>
               <td style="padding:8px 6px; text-align:right; font-weight:700;">${formatKES(l.orderQty * l.item.cost_price)}</td>`
            : ''
        }
      </tr>`
    )
    .join('');

  return `
    <div style="width:100%; max-width:740px; margin:0 auto; font-family:Inter, Arial, sans-serif; color:#0f172a;">
      <div style="height:5px; background:linear-gradient(90deg, #00b4d8 0%, #0b3d91 55%, #f95738 100%); margin-bottom:16px;"></div>

      <div style="display:flex; justify-content:space-between; align-items:flex-start; border-bottom:1px solid #cbd5e1; padding-bottom:14px; margin-bottom:16px;">
        <div>
          <img src="${LOGO_URL}" alt="${escapeHtml(settings.shop_name)} Logo"
            style="max-width:190px; max-height:72px; width:auto; height:auto; object-fit:contain; display:block; margin-bottom:8px;" />
          <div style="font-size:15px; font-weight:800; text-transform:uppercase;">${escapeHtml(settings.shop_name)}</div>
          <div style="font-size:11px; color:#475569; margin-top:2px;">${escapeHtml(settings.location)} &bull; Tel: ${escapeHtml(settings.phone)}</div>
        </div>
        <div style="text-align:right;">
          <div style="display:inline-block; background:#0b3d91; color:#fff; font-weight:800; font-size:13px; padding:6px 14px; border-radius:6px; letter-spacing:0.5px;">STOCK ORDER LIST</div>
          <div style="font-size:11px; color:#334155; margin-top:10px; line-height:1.6;">
            <div><strong>Date:</strong> ${formatDateTime(new Date().toISOString())}</div>
            <div><strong>Prepared By:</strong> ${escapeHtml(requestedBy)}</div>
            <div><strong>Total Items:</strong> ${lines.length} (${totalUnits} units)</div>
          </div>
        </div>
      </div>

      <table style="width:100%; border-collapse:collapse; font-size:11.5px; margin-bottom:18px;">
        <thead>
          <tr style="background:#0b3d91; color:#ffffff;">
            <th style="padding:8px 6px; text-align:center;">#</th>
            <th style="padding:8px 6px; text-align:left;">SKU</th>
            <th style="padding:8px 6px; text-align:left;">Item Description</th>
            <th style="padding:8px 6px; text-align:center;">In Stock</th>
            <th style="padding:8px 6px; text-align:center;">Min</th>
            <th style="padding:8px 6px; text-align:center;">Order Qty</th>
            ${
              includeCosts
                ? `<th style="padding:8px 6px; text-align:right;">Unit Cost</th>
                   <th style="padding:8px 6px; text-align:right;">Est. Total</th>`
                : ''
            }
          </tr>
        </thead>
        <tbody>
          ${rows}
        </tbody>
      </table>

      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:16px; margin-bottom:36px;">
        <div style="font-size:11px; color:#475569; max-width:340px;">
          <div style="font-weight:700; color:#0f172a; margin-bottom:4px;">Supplier / Delivery Notes:</div>
          Please confirm item availability and current wholesale pricing before dispatch.
        </div>
        <div style="min-width:230px; background:#f1f5f9; border:1px solid #cbd5e1; border-radius:8px; padding:10px 14px; font-size:12px;">
          <div style="display:flex; justify-content:space-between; margin-bottom:4px;">
            <span>Total Line Items:</span><strong>${lines.length}</strong>
          </div>
          <div style="display:flex; justify-content:space-between; margin-bottom:4px;">
            <span>Total Units:</span><strong>${totalUnits}</strong>
          </div>
          ${
            includeCosts
              ? `<div style="display:flex; justify-content:space-between; border-top:1px solid #cbd5e1; padding-top:6px; margin-top:6px; font-size:13px; font-weight:800; color:#0b3d91;">
                   <span>Est. Total Cost:</span><span>${formatKES(estTotal)}</span>
                 </div>`
              : ''
          }
        </div>
      </div>

      <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:24px; margin-top:40px; font-size:11px; color:#475569;">
        <div style="border-top:1px solid #94a3b8; padding-top:6px;">Prepared By (Staff)</div>
        <div style="border-top:1px solid #94a3b8; padding-top:6px;">Approved By (Admin)</div>
        <div style="border-top:1px solid #94a3b8; padding-top:6px;">Received / Supplier</div>
      </div>
    </div>
  `;
}

export function printReorderList(
  lines: ReorderLine[],
  settings: ShopSettings,
  requestedBy: string,
  includeCosts: boolean
): void {
  const container = document.getElementById('receipt-print-area');
  if (!container) return;
  document.body.classList.add('print-a4');
  container.innerHTML = renderReorderListHtml(lines, settings, requestedBy, includeCosts);
  window.addEventListener(
    'afterprint',
    () => {
      document.body.classList.remove('print-a4');
    },
    { once: true }
  );
  triggerPrintAfterImages(container);
}
