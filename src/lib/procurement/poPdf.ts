/**
 * Builds the official Purchase Order PDF. Shared by the print/download modal and
 * the "Issue to Vendor" email. jsPDF core fonts have no ₹ glyph, so amounts use "Rs.".
 */
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { numberToWordsInr } from "@/lib/numberToWords";

const fmtDate = (d?: string | null) =>
  d
    ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
    : null;

export type PoLineRow = {
  description: string;
  qty: number;
  unit: string;
  unitRate: number | null;
  tax: number | null;
  amount: number | null;
};

/**
 * Line items for the PO document. Uses the vendor's quoted lines (po.quoted_lines, attached by
 * listPurchaseOrders) so line amounts add up to the PO value. Without a quote (direct / rate
 * contract POs) it falls back to the PR lines, showing rates only when they still reconcile.
 */
export function poLineRows(po: any): PoLineRow[] {
  const quoted: any[] = po.quoted_lines ?? [];
  if (quoted.length > 0) {
    return quoted.map((l) => ({
      description: l.description,
      qty: Number(l.quantity),
      unit: l.unit || "pcs",
      unitRate: Number(l.unit_price),
      tax: Number(l.tax_amount || 0),
      amount: Number(l.total_price),
    }));
  }

  const price = Number(po.price || 0);
  const prLines: any[] = po.purchase_requisitions?.pr_line_items ?? [];
  if (prLines.length === 0) {
    const scope = po.scope_of_supply || "Standard institutional procurement scope.";
    return [{ description: scope, qty: 1, unit: "Lot", unitRate: price, tax: null, amount: price }];
  }

  const qtyOf = (i: any) => Number(i.net_qty_to_procure || i.qty_required || 1);
  if (prLines.length === 1) {
    const [only] = prLines;
    const qty = qtyOf(only);
    return [
      {
        description: only.description,
        qty,
        unit: only.unit || "pcs",
        unitRate: price / qty,
        tax: null,
        amount: price,
      },
    ];
  }
  const estTotal = (i: any) => Number(i.est_total || qtyOf(i) * Number(i.est_unit_price || 0));
  const reconciles = Math.abs(prLines.reduce((sum, i) => sum + estTotal(i), 0) - price) < 1;
  return prLines.map((i) => ({
    description: i.description,
    qty: qtyOf(i),
    unit: i.unit || "pcs",
    unitRate: reconciles ? Number(i.est_unit_price || 0) : null,
    tax: null,
    amount: reconciles ? estTotal(i) : null,
  }));
}

export async function buildPoPdf(po: any): Promise<jsPDF> {
  const pr = po.purchase_requisitions;
  const vendor = po.vendors;
  const bankDetails = vendor?.bank_details_json || {};
  const basePrice = Number(po.price || 0);
  const taxes = Number(po.taxes || 0);
  const totalValue = Number(po.total_value || basePrice + taxes);
  const amountWords = numberToWordsInr(totalValue);
  const poDateFormatted = fmtDate(po.created_at) ?? new Date().toLocaleDateString("en-IN");
  const approvedDateFormatted = fmtDate(po.approved_at);

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  // 1. Load institutional logo (/pologo.png)
  let logoData: string | null = null;
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = "/pologo.png";
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
    });
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d");
    ctx?.drawImage(img, 0, 0);
    logoData = canvas.toDataURL("image/png");
  } catch (e) {
    console.warn("Could not load /pologo.png logo into PDF canvas:", e);
  }

  // Add logo if available (preserving aspect ratio, prominent size)
  if (logoData) {
    doc.addImage(logoData, "PNG", 14, 8, 34, 28);
  }

  // Institutional Header
  doc.setFont("times", "bolditalic");
  doc.setFontSize(16.5);
  doc.setTextColor(15, 23, 42); // slate-900
  doc.text("Paramahamsa Foundation Trust (Regd.)", 52, 20);

  doc.setFont("times", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85); // slate-700
  doc.text(
    "No. 157, AMC Building, 30th Cross, 6th Main, 4th Block, Jayanagar, Bengaluru - 560011",
    52,
    26,
  );

  // Centered PURCHASE ORDER title
  doc.setFont("times", "bold");
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text("PURCHASE ORDER", 105, 41, { align: "center" });

  // PO No & Date Row
  doc.setFont("times", "bold");
  doc.setFontSize(9.5);
  doc.text(`PONo. ${po.po_number || "DRAFT"}`, 14, 46);
  doc.text(`Date: ${poDateFormatted}`, 196, 46, { align: "right" });

  // Vendor Information | Ship To 2-Column Bordered Table
  const vendorContact = [bankDetails.contact_person, bankDetails.phone, bankDetails.email]
    .filter(Boolean)
    .join(" | ");
  const vendorInfoText = [
    vendor?.name || "N/A",
    vendor?.registered_address || "Registered Address on file",
    vendorContact || null,
  ]
    .filter(Boolean)
    .join("\n");

  const shipToText =
    "AMC Institutions\n\nParamahamsa Foundation Trust\n30th Cross, No 157 4th Block Jaya Nagar\nBangalore - 560011";

  autoTable(doc, {
    startY: 48,
    margin: { left: 14, right: 14 },
    head: [["Vendor Information", "Ship To"]],
    body: [
      [vendorInfoText, shipToText],
      [
        { content: `GSTIN: ${vendor?.gst_number || "N/A"}`, styles: { fontStyle: "bold" } },
        { content: "GSTIN: 29AAATP1503F1ZW", styles: { fontStyle: "bold" } },
      ],
    ],
    theme: "grid",
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [15, 23, 42],
      font: "times",
      fontStyle: "normal",
      fontSize: 9.5,
      halign: "center",
      lineColor: [30, 41, 59],
      lineWidth: 0.3,
    },
    styles: {
      font: "times",
      fontSize: 9,
      textColor: [15, 23, 42],
      cellPadding: 3,
      halign: "center",
      valign: "top",
      lineColor: [30, 41, 59],
      lineWidth: 0.3,
    },
    columnStyles: {
      0: { cellWidth: 91 },
      1: { cellWidth: 91 },
    },
  });

  // Reference Sentence
  let currentY = (doc as any).lastAutoTable.finalY + 7;
  doc.setFont("times", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  const refParts = [
    po.comparative_statements?.rfqs?.rfq_number
      ? `Ref. No. ${po.comparative_statements.rfqs.rfq_number}`
      : pr?.pr_number
        ? `Ref. No. ${pr.pr_number}`
        : null,
    po.rate_contracts?.contract_number ? `Contract No. ${po.rate_contracts.contract_number}` : null,
  ].filter(Boolean);
  const refLine = `We refer to your Quotation${refParts.length ? `, ${refParts.join(" and ")}` : ""} and are pleased to place an order as follows:`;
  const wrappedRef = doc.splitTextToSize(refLine, 182);
  doc.text(wrappedRef, 14, currentY);
  currentY += wrappedRef.length * 4.5 + 3;

  // 5-Column Items Table matching PO 697.pdf
  const rows = poLineRows(po);
  const venue = pr?.departments?.name || "AMC Institutions";
  const rsAmount = (n: number) => `Rs.${n.toLocaleString("en-IN")}/-`;

  const tableRows: any[] = rows.map((r, idx) => [
    idx + 1,
    r.description,
    venue,
    `${r.qty} ${r.unit}`,
    rows.length === 1
      ? {
          content: rsAmount(totalValue),
          styles: { fontStyle: "bold", fillColor: [184, 204, 184] },
        }
      : r.amount !== null
        ? rsAmount(r.amount + (r.tax ?? 0))
        : "Annexure",
  ]);

  if (rows.length > 1) {
    tableRows.push([
      {
        content: "Grand Total (GST Inclusive)",
        colSpan: 4,
        styles: { halign: "right", fontStyle: "bold" },
      },
      {
        content: rsAmount(totalValue),
        styles: { halign: "center", fontStyle: "bold", fillColor: [184, 204, 184] },
      },
    ]);
  }

  autoTable(doc, {
    startY: currentY,
    margin: { left: 14, right: 14 },
    head: [["Sl. No", "Description", "Venue", "BOQ", "GST Inclusive Amount"]],
    body: tableRows,
    theme: "grid",
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [15, 23, 42],
      font: "times",
      fontStyle: "normal",
      fontSize: 9,
      halign: "center",
      lineColor: [30, 41, 59],
      lineWidth: 0.3,
    },
    styles: {
      font: "times",
      fontSize: 9,
      textColor: [15, 23, 42],
      cellPadding: 2.5,
      halign: "center",
      valign: "middle",
      lineColor: [30, 41, 59],
      lineWidth: 0.3,
      overflow: "linebreak",
    },
    columnStyles: {
      0: { cellWidth: 16 },
      1: { cellWidth: 64 },
      2: { cellWidth: 36 },
      3: { cellWidth: 26 },
      4: { cellWidth: 40 },
    },
  });

  // GRAND TOTAL IN WORDS
  let afterTableY = (doc as any).lastAutoTable.finalY + 7;
  doc.setFont("times", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  const wordsLine = doc.splitTextToSize(`GRAND TOTAL IN WORDS: ${amountWords}`, 182);
  doc.text(wordsLine, 14, afterTableY);

  // Terms & Conditions (left) + Approved by / AMC Institution (right)
  const footerY = Math.max(afterTableY + wordsLine.length * 4.5 + 18, 175);

  doc.setFont("times", "bold");
  doc.setFontSize(9.5);
  doc.text("Terms & Conditions:", 14, footerY);
  const terms = [
    `> ${po.delivery_timeline ? `Delivery: ${po.delivery_timeline}` : "Deliver at the earliest possible date."}`,
    "> Price includes GST and transportation costs.",
    `> ${po.payment_terms || "Full payment to be made as per institutional terms."}`,
  ];
  terms.forEach((t, idx) => {
    doc.text(t, 16, footerY + 5 + idx * 4.5);
  });

  doc.setFont("times", "normal");
  doc.setFontSize(9);
  if (approvedDateFormatted) {
    doc.text(
      `${(po.current_approver_role || "Competent Authority").toUpperCase()} (${approvedDateFormatted})`,
      180,
      footerY - 4,
      { align: "right" },
    );
  }
  doc.text("Approved by", 165, footerY + 2, { align: "center" });

  doc.setFont("times", "bold");
  doc.setFontSize(9.5);
  doc.text("AMC Institution", 165, footerY + 14, { align: "center" });

  return doc;
}
