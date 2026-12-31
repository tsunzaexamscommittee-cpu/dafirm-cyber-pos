import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { ReorderLine, ShopSettings } from './types';
import { formatDateTime, formatKES } from './utils';

async function loadImageAsDataUrl(
  url: string
): Promise<{ dataUrl: string; width: number; height: number } | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    const dims = await new Promise<{ width: number; height: number }>((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth || 1, height: img.naturalHeight || 1 });
      img.onerror = () => resolve({ width: 16, height: 9 });
      img.src = dataUrl;
    });
    return { dataUrl, ...dims };
  } catch {
    return null;
  }
}

export async function exportReorderListPDF(
  lines: ReorderLine[],
  settings: ShopSettings,
  requestedBy: string,
  includeCosts: boolean
): Promise<void> {
  // Portrait A4: 210mm x 297mm
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210
  const pageHeight = doc.internal.pageSize.getHeight(); // 297
  const marginX = 14;

  // 1. Top DAFIRM CYBER 3-color brand stripe (Cyan -> Navy -> Flame Orange)
  doc.setFillColor(0, 180, 216); // #00B4D8
  doc.rect(0, 0, pageWidth * 0.34, 4, 'F');
  doc.setFillColor(11, 61, 145); // #0B3D91
  doc.rect(pageWidth * 0.34, 0, pageWidth * 0.38, 4, 'F');
  doc.setFillColor(249, 87, 56); // #F95738
  doc.rect(pageWidth * 0.72, 0, pageWidth * 0.28, 4, 'F');

  // 2. Header: Logo + Shop Info (Left) & Document Title + PO Metadata (Right)
  const logo = await loadImageAsDataUrl('/logo.jpeg');
  let headerBottomY = 44;

  if (logo) {
    const maxW = 54;
    const maxH = 22;
    const ratio = Math.min(maxW / logo.width, maxH / logo.height);
    const drawW = logo.width * ratio;
    const drawH = logo.height * ratio;
    doc.addImage(logo.dataUrl, 'JPEG', marginX, 10, drawW, drawH);
  }

  // Shop Contact Details under logo
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(settings.shop_name.toUpperCase(), marginX, 36);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`${settings.location}  |  Tel: ${settings.phone}`, marginX, 41);
  if (settings.tagline) {
    doc.text(settings.tagline, marginX, 45.5);
    headerBottomY = 49;
  }

  // Right side: Purchase Order Banner & Metadata
  const now = new Date();
  const poNumber = `PO-${String(now.getFullYear()).slice(-2)}${String(now.getMonth() + 1).padStart(
    2,
    '0'
  )}${String(now.getDate()).padStart(2, '0')}-${String(Math.floor(1000 + Math.random() * 9000))}`;

  doc.setFillColor(11, 61, 145);
  doc.roundedRect(pageWidth - marginX - 66, 11, 66, 9, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(255, 255, 255);
  doc.text('STOCK ORDER LIST', pageWidth - marginX - 33, 17, { align: 'center' });

  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  const metaRightX = pageWidth - marginX;
  const metaLabelX = pageWidth - marginX - 66;
  doc.setFont('helvetica', 'bold');
  doc.text('Order Ref:', metaLabelX, 26);
  doc.text('Date:', metaLabelX, 31.5);
  doc.text('Prepared By:', metaLabelX, 37);
  doc.text('Total Items:', metaLabelX, 42.5);

  doc.setFont('helvetica', 'normal');
  doc.text(poNumber, metaRightX, 26, { align: 'right' });
  doc.text(formatDateTime(now.toISOString()), metaRightX, 31.5, { align: 'right' });
  doc.text(requestedBy || 'Staff', metaRightX, 37, { align: 'right' });
  doc.text(`${lines.length} line(s)`, metaRightX, 42.5, { align: 'right' });

  // Divider line
  const dividerY = Math.max(headerBottomY + 2, 50);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.4);
  doc.line(marginX, dividerY, pageWidth - marginX, dividerY);

  // 3. Structured Portrait A4 Table
  const totalUnits = lines.reduce((sum, l) => sum + l.orderQty, 0);
  const estTotalCost = lines.reduce((sum, l) => sum + l.orderQty * l.item.cost_price, 0);

  const head = includeCosts
    ? [['#', 'SKU', 'Item Description', 'In Stock', 'Min Level', 'Order Qty', 'Est. Unit Cost', 'Est. Total']]
    : [['#', 'SKU', 'Item Description', 'Unit', 'In Stock', 'Min Level', 'Order Qty']];

  const body = lines.map((l, idx) =>
    includeCosts
      ? [
          String(idx + 1),
          l.item.sku || '—',
          l.item.name,
          `${l.item.stock_qty} ${l.item.unit}`,
          String(l.item.low_stock_threshold),
          `${l.orderQty} ${l.item.unit}`,
          formatKES(l.item.cost_price),
          formatKES(l.orderQty * l.item.cost_price),
        ]
      : [
          String(idx + 1),
          l.item.sku || '—',
          l.item.name,
          l.item.unit,
          String(l.item.stock_qty),
          String(l.item.low_stock_threshold),
          `${l.orderQty} ${l.item.unit}`,
        ]
  );

  autoTable(doc, {
    startY: dividerY + 5,
    head,
    body,
    theme: 'striped',
    margin: { left: marginX, right: marginX, bottom: 36 },
    headStyles: {
      fillColor: [11, 61, 145],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.5,
      halign: 'left',
      cellPadding: 3,
    },
    bodyStyles: {
      fontSize: 8.5,
      textColor: [30, 41, 59],
      cellPadding: 2.8,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: includeCosts
      ? {
          0: { halign: 'center', cellWidth: 9 },
          1: { fontStyle: 'bold', cellWidth: 20 },
          2: { cellWidth: 'auto' },
          3: { halign: 'center', cellWidth: 20 },
          4: { halign: 'center', cellWidth: 16 },
          5: { halign: 'center', fontStyle: 'bold', cellWidth: 22, textColor: [11, 61, 145] },
          6: { halign: 'right', cellWidth: 24 },
          7: { halign: 'right', fontStyle: 'bold', cellWidth: 26 },
        }
      : {
          0: { halign: 'center', cellWidth: 10 },
          1: { fontStyle: 'bold', cellWidth: 24 },
          2: { cellWidth: 'auto' },
          3: { halign: 'center', cellWidth: 18 },
          4: { halign: 'center', cellWidth: 20 },
          5: { halign: 'center', cellWidth: 20 },
          6: { halign: 'center', fontStyle: 'bold', cellWidth: 28, textColor: [11, 61, 145] },
        },
  });

  // 4. Summary Box below table
  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 120;
  let summaryY = finalY + 8;
  if (summaryY > pageHeight - 58) {
    doc.addPage();
    summaryY = 20;
  }

  const boxW = 84;
  const boxX = pageWidth - marginX - boxW;
  const boxH = includeCosts ? 26 : 19;

  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(boxX, summaryY, boxW, boxH, 2, 2, 'FD');

  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(51, 65, 85);
  doc.text('Total Line Items:', boxX + 4, summaryY + 6.5);
  doc.text(`${lines.length}`, boxX + boxW - 4, summaryY + 6.5, { align: 'right' });

  doc.text('Total Units to Order:', boxX + 4, summaryY + 13);
  doc.text(`${totalUnits}`, boxX + boxW - 4, summaryY + 13, { align: 'right' });

  if (includeCosts) {
    doc.setDrawColor(203, 213, 225);
    doc.line(boxX + 4, summaryY + 16, boxX + boxW - 4, summaryY + 16);
    doc.setFontSize(9.5);
    doc.setTextColor(11, 61, 145);
    doc.text('Est. Total Cost:', boxX + 4, summaryY + 22);
    doc.text(formatKES(estTotalCost), boxX + boxW - 4, summaryY + 22, { align: 'right' });
  }

  // Left side Supplier Notes box
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(51, 65, 85);
  doc.text('Supplier / Delivery Notes:', marginX, summaryY + 5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('Please confirm item availability and current wholesale pricing before dispatch.', marginX, summaryY + 11, {
    maxWidth: 92,
  });

  // 5. Approval & Signature Block at bottom
  const sigY = Math.max(summaryY + boxH + 18, pageHeight - 36);
  const colW = (pageWidth - marginX * 2 - 16) / 3;
  const sigLabels = ['Prepared By (Staff)', 'Approved By (Admin)', 'Received / Supplier'];

  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);

  sigLabels.forEach((label, i) => {
    const x = marginX + i * (colW + 8);
    doc.line(x, sigY, x + colW, sigY);
    doc.text(label, x, sigY + 4.5);
  });

  // Page numbers & footer on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `${settings.shop_name} — Stock Order Document (${poNumber})`,
      marginX,
      pageHeight - 8
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - marginX, pageHeight - 8, { align: 'right' });
  }

  const slug =
    settings.shop_name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'dafirm-cyber';
  doc.save(`${slug}-stock-order-${now.toISOString().slice(0, 10)}.pdf`);
}
