/**
 * Direct General Ledger (Tally / SAP / ERP) Accounting Connector (SOP §8.7, §11).
 *
 * Requirements:
 * - Handoff of approved invoices and capitalized asset tags directly into the
 *   institutional double-entry financial ledger.
 * - Automated accounting batch export for:
 *   1. Tally Prime / Tally.ERP 9 (XML & CSV)
 *   2. SAP ERP (BAPI / IDoc Accounting CSV)
 *   3. QuickBooks & Generic ERP Double-Entry Journal CSV
 *   4. Direct Webhook / REST JSON Payload Handoff
 * - Automatic double-entry balance: Debits (Expense / Capital Asset + Input GST) === Credits (Vendor / Bank Ledger).
 */

export interface TallyExportConfig {
  companyName: string;
  cgstLedger: string;
  sgstLedger: string;
  igstLedger: string;
  bankLedger: string;
  eduModeDates?: boolean;
}

export const DEFAULT_TALLY_CONFIG: TallyExportConfig = {
  companyName: "AMC Group of Institutions",
  cgstLedger: "Input CGST",
  sgstLedger: "Input SGST",
  igstLedger: "Input IGST",
  bankLedger: "State Bank of India — Current A/c 10928347201",
  eduModeDates: false,
};

export interface JournalEntryLine {
  accountCode: string;
  accountName: string;
  type: "DEBIT" | "CREDIT";
  amount: number;
  costCenter: string;
  narration: string;
  assetTag?: string | null;
  ledgerCategory?: "expense" | "asset" | "tax" | "vendor" | "bank";
  billRef?: string | null;
}

export interface GlVoucher {
  voucherNumber: string;
  remoteId?: string;
  date: string;
  voucherType: "Journal" | "Payment";
  invoiceId?: string;
  invoiceNumber: string;
  poNumber: string;
  prNumber: string;
  vendorName: string;
  vendorGstin?: string;
  totalAmount: number;
  lines: JournalEntryLine[];
  isCapitalizedAsset: boolean;
  assetTags: string[];
  paymentRef?: string | null;
  paymentMode?: string | null;
}

/**
 * Maps procurement items & categories to institutional Chart of Accounts (COA).
 */
export function mapToGlAccounts(category = "routine_consumable", isAsset = false): {
  expenseAccountCode: string;
  expenseAccountName: string;
  isCapitalAsset: boolean;
} {
  const norm = (category || "").toLowerCase();

  if (isAsset || norm.includes("equipment") || norm.includes("asset")) {
    return {
      expenseAccountCode: "1100-FA-EQUIP",
      expenseAccountName: "Capital Assets — Lab & Research Equipment A/c",
      isCapitalAsset: true,
    };
  }
  if (norm.includes("software") || norm.includes("license")) {
    return {
      expenseAccountCode: "5120-EXP-SW",
      expenseAccountName: "IT Software & Cloud Licenses Expense A/c",
      isCapitalAsset: false,
    };
  }
  if (norm.includes("amc") || norm.includes("service")) {
    return {
      expenseAccountCode: "5130-EXP-AMC",
      expenseAccountName: "Equipment AMC & Service Charges A/c",
      isCapitalAsset: false,
    };
  }
  if (norm.includes("academic") || norm.includes("research")) {
    return {
      expenseAccountCode: "5140-EXP-LAB",
      expenseAccountName: "Academic & Laboratory Consumables A/c",
      isCapitalAsset: false,
    };
  }
  if (norm.includes("maintenance") || norm.includes("repair")) {
    return {
      expenseAccountCode: "5150-EXP-MAINT",
      expenseAccountName: "Facility Maintenance & Repairs A/c",
      isCapitalAsset: false,
    };
  }

  // Default: Routine Consumables & Stationery
  return {
    expenseAccountCode: "5110-EXP-CONS",
    expenseAccountName: "Departmental Consumables & Stationery A/c",
    isCapitalAsset: false,
  };
}

/**
 * Transforms an invoice and its payment/GRN records into a balanced double-entry voucher.
 */
export function buildGlVoucher(invoice: any, config?: Partial<TallyExportConfig>): GlVoucher {
  const po = invoice.purchase_orders || {};
  const pr = po.purchase_requisitions || {};
  const payment = invoice.payments && invoice.payments.length > 0 ? invoice.payments[0] : null;
  const isPaid = !!payment || invoice.match_status === "paid";

  const total = Number(invoice.approved_amount ?? invoice.invoice_amount ?? po.total_value ?? 0);
  const taxes = Number(po.taxes || Math.round(total * 0.18 / 1.18));
  const baseAmount = total - taxes;

  const poNumber = po.po_number || "PO-GENERIC";
  const prNumber = pr.pr_number || "PR-GENERIC";
  const invNumber = invoice.invoice_number || "INV-GENERIC";
  const vendorName = invoice.vendors?.name || po.vendors?.name || "Empanelled Vendor";
  const vendorGstin = invoice.vendor_gstin || po.vendors?.gst_number || "29AAACA1234A1Z5";
  const deptName = pr.departments?.name || "Institutional General Fund";

  const cgstLedger = config?.cgstLedger?.trim() || DEFAULT_TALLY_CONFIG.cgstLedger;
  const sgstLedger = config?.sgstLedger?.trim() || DEFAULT_TALLY_CONFIG.sgstLedger;
  const igstLedger = config?.igstLedger?.trim() || DEFAULT_TALLY_CONFIG.igstLedger;
  const bankLedger = config?.bankLedger?.trim() || DEFAULT_TALLY_CONFIG.bankLedger;

  const category = pr.category || "routine_consumable";
  const isAsset = category.includes("equipment") || category.includes("asset");
  const { expenseAccountCode, expenseAccountName, isCapitalAsset } = mapToGlAccounts(category, isAsset);

  // Asset Tags generated if capital equipment
  const assetTags = isCapitalAsset
    ? [`AMC-EC-EQ-26-${invNumber.replace(/[^0-9]/g, "").slice(-4) || "0101"}`]
    : [];

  const lines: JournalEntryLine[] = [];

  // 1. DEBIT: Base Expense or Fixed Asset Capitalization
  lines.push({
    accountCode: expenseAccountCode,
    accountName: expenseAccountName,
    type: "DEBIT",
    amount: baseAmount,
    costCenter: deptName,
    narration: `${isCapitalAsset ? "Asset Capitalization" : "Procurement"} against PO ${poNumber} (PR: ${prNumber}). Inv: ${invNumber}`,
    assetTag: assetTags[0] || null,
    ledgerCategory: isCapitalAsset ? "asset" : "expense",
  });

  // 2. DEBIT: Input Tax Accounts (CGST & SGST for Karnataka / IGST interstate)
  const isInterState = !vendorGstin.startsWith("29");
  if (isInterState) {
    lines.push({
      accountCode: "1250-TAX-IGST",
      accountName: igstLedger,
      type: "DEBIT",
      amount: taxes,
      costCenter: deptName,
      narration: `Input IGST on Invoice ${invNumber} from ${vendorName}`,
      ledgerCategory: "tax",
    });
  } else {
    const halfTax = Math.round(taxes / 2);
    lines.push({
      accountCode: "1251-TAX-CGST",
      accountName: cgstLedger,
      type: "DEBIT",
      amount: halfTax,
      costCenter: deptName,
      narration: `Input CGST on Invoice ${invNumber}`,
      ledgerCategory: "tax",
    });
    lines.push({
      accountCode: "1252-TAX-SGST",
      accountName: sgstLedger,
      type: "DEBIT",
      amount: taxes - halfTax,
      costCenter: deptName,
      narration: `Input SGST on Invoice ${invNumber}`,
      ledgerCategory: "tax",
    });
  }

  // 3. CREDIT: Vendor Sundry Creditors or Bank Disbursement Ledger
  if (isPaid) {
    lines.push({
      accountCode: "1010-BANK-SBI",
      accountName: bankLedger,
      type: "CREDIT",
      amount: total,
      costCenter: "Central Accounts Division",
      narration: `Direct Disbursement via ${payment?.payment_mode?.toUpperCase() || "RTGS"} (Ref: ${payment?.external_ref || "UTR-VERIFIED"}) for Inv ${invNumber}`,
      ledgerCategory: "bank",
    });
  } else {
    lines.push({
      accountCode: `2100-VEND-${vendorName.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 6)}`,
      accountName: `Sundry Creditors — ${vendorName}`,
      type: "CREDIT",
      amount: total,
      costCenter: deptName,
      narration: `Bill booked for ${vendorName} against PO ${poNumber}`,
      ledgerCategory: "vendor",
      billRef: invNumber,
    });
  }

  const voucherNumber = isPaid ? `PMT-${invNumber.replace(/[^a-zA-Z0-9]/g, "")}` : `JV-${invNumber.replace(/[^a-zA-Z0-9]/g, "")}`;
  const dateStr = payment?.paid_at || invoice.created_at || new Date().toISOString();

  return {
    voucherNumber,
    remoteId: `AMC-${invoice.id || voucherNumber}`,
    date: dateStr.split("T")[0],
    voucherType: isPaid ? "Payment" : "Journal",
    invoiceId: invoice.id,
    invoiceNumber: invNumber,
    poNumber,
    prNumber,
    vendorName,
    vendorGstin,
    totalAmount: total,
    lines,
    isCapitalizedAsset: isCapitalAsset,
    assetTags,
    paymentRef: payment?.external_ref || null,
    paymentMode: payment?.payment_mode || null,
  };
}

/**
 * Clamps YYYY-MM-DD to the 1st of that month so TallyPrime Educational Mode accepts the date.
 */
export function clampToTallyEduDate(isoDate: string): string {
  const parts = (isoDate || "").split("-");
  if (parts.length >= 2) {
    return `${parts[0]}-${parts[1]}-01`;
  }
  return isoDate;
}

/**
 * Generates Tally Prime / Tally.ERP 9 XML Masters (Cost Centres, Expense/Asset, Tax, Bank & Vendor Ledgers).
 */
export function generateTallyMastersXml(vouchers: GlVoucher[], config?: Partial<TallyExportConfig>): string {
  const companyName = config?.companyName?.trim() || DEFAULT_TALLY_CONFIG.companyName;

  const costCentres = new Set<string>();
  const ledgers = new Map<string, { parent: string; isCostCentresOn?: boolean; isBillWiseOn?: boolean; gstin?: string }>();

  vouchers.forEach((v) => {
    v.lines.forEach((l) => {
      if (l.costCenter && (l.ledgerCategory === "expense" || l.ledgerCategory === "asset")) {
        costCentres.add(l.costCenter);
      }

      if (!ledgers.has(l.accountName)) {
        if (l.ledgerCategory === "asset") {
          ledgers.set(l.accountName, { parent: "Fixed Assets", isCostCentresOn: true });
        } else if (l.ledgerCategory === "expense") {
          ledgers.set(l.accountName, { parent: "Indirect Expenses", isCostCentresOn: true });
        } else if (l.ledgerCategory === "tax") {
          ledgers.set(l.accountName, { parent: "Duties & Taxes" });
        } else if (l.ledgerCategory === "bank") {
          ledgers.set(l.accountName, { parent: "Bank Accounts" });
        } else if (l.ledgerCategory === "vendor") {
          ledgers.set(l.accountName, {
            parent: "Sundry Creditors",
            isBillWiseOn: true,
            gstin: v.vendorGstin,
          });
        } else {
          ledgers.set(l.accountName, { parent: "Indirect Expenses", isCostCentresOn: true });
        }
      }
    });
  });

  const costCentreXml = Array.from(costCentres)
    .map(
      (cc) => `          <COSTCENTRE NAME="${escapeXml(cc)}" ACTION="Create">
            <NAME>${escapeXml(cc)}</NAME>
            <CATEGORY>Primary Cost Category</CATEGORY>
          </COSTCENTRE>`,
    )
    .join("\n");

  const ledgerXml = Array.from(ledgers.entries())
    .map(([name, meta]) => {
      const extras = [
        meta.isCostCentresOn ? `            <ISCOSTCENTRESON>Yes</ISCOSTCENTRESON>` : "",
        meta.isBillWiseOn ? `            <ISBILLWISEON>Yes</ISBILLWISEON>` : "",
        meta.gstin ? `            <PARTYGSTIN>${escapeXml(meta.gstin)}</PARTYGSTIN>` : "",
      ]
        .filter(Boolean)
        .join("\n");

      return `          <LEDGER NAME="${escapeXml(name)}" ACTION="Create">
            <NAME>${escapeXml(name)}</NAME>
            <PARENT>${escapeXml(meta.parent)}</PARENT>${extras ? `\n${extras}` : ""}
          </LEDGER>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>All Masters</REPORTNAME>
        <STATICVARIABLES>
          <SVCURRENTCOMPANY>${escapeXml(companyName)}</SVCURRENTCOMPANY>
        </STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>
        <TALLYMESSAGE xmlns:UDF="TallyUDF">
${[costCentreXml, ledgerXml].filter(Boolean).join("\n")}
        </TALLYMESSAGE>
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
}

/**
 * Generates Tally Prime / Tally.ERP 9 XML import batch.
 */
export function generateTallyXml(vouchers: GlVoucher[], config?: Partial<TallyExportConfig>): string {
  const companyName = config?.companyName?.trim() || DEFAULT_TALLY_CONFIG.companyName;
  const useEduDates = !!config?.eduModeDates;

  const voucherXmls = vouchers.map((v) => {
    const effectiveDate = useEduDates ? clampToTallyEduDate(v.date) : v.date;
    const tallyDate = effectiveDate.replace(/-/g, ""); // YYYYMMDD
    const tallyLines = v.lines.map((l) => {
      const isDebit = l.type === "DEBIT";
      const signedAmount = (isDebit ? -Math.abs(l.amount) : Math.abs(l.amount)).toFixed(2);

      const costCentreXml =
        l.costCenter && (l.ledgerCategory === "expense" || l.ledgerCategory === "asset")
          ? `\n          <CATEGORYALLOCATIONS.LIST>
            <CATEGORY>Primary Cost Category</CATEGORY>
            <COSTCENTREALLOCATIONS.LIST>
              <NAME>${escapeXml(l.costCenter)}</NAME>
              <AMOUNT>${signedAmount}</AMOUNT>
            </COSTCENTREALLOCATIONS.LIST>
          </CATEGORYALLOCATIONS.LIST>`
          : "";

      const billAllocXml =
        l.billRef && l.ledgerCategory === "vendor"
          ? `\n          <BILLALLOCATIONS.LIST>
            <NAME>${escapeXml(l.billRef)}</NAME>
            <BILLTYPE>New Ref</BILLTYPE>
            <AMOUNT>${signedAmount}</AMOUNT>
          </BILLALLOCATIONS.LIST>`
          : "";

      return `        <ALLLEDGERENTRIES.LIST>
          <LEDGERNAME>${escapeXml(l.accountName)}</LEDGERNAME>
          <ISDEEMEDPOSITIVE>${isDebit ? "Yes" : "No"}</ISDEEMEDPOSITIVE>
          <AMOUNT>${signedAmount}</AMOUNT>
          <NARRATION>${escapeXml(l.narration)}</NARRATION>${costCentreXml}${billAllocXml}
        </ALLLEDGERENTRIES.LIST>`;
    }).join("\n");

    return `      <VOUCHER REMOTEID="${escapeXml(v.remoteId || `AMC-${v.voucherNumber}`)}" VCHTYPE="${v.voucherType}" ACTION="Create" OBJVIEW="Accounting Voucher View">
        <DATE>${tallyDate}</DATE>
        <VOUCHERTYPENAME>${v.voucherType}</VOUCHERTYPENAME>
        <VOUCHERNUMBER>${escapeXml(v.voucherNumber)}</VOUCHERNUMBER>
        <REFERENCE>${escapeXml(v.invoiceNumber)}</REFERENCE>
        <NARRATION>AMC Procurement Handoff: PO ${escapeXml(v.poNumber)}, Inv ${escapeXml(v.invoiceNumber)}, Vendor: ${escapeXml(v.vendorName)}</NARRATION>
${tallyLines}
      </VOUCHER>`;
  }).join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>Vouchers</REPORTNAME>
        <STATICVARIABLES>
          <SVCURRENTCOMPANY>${escapeXml(companyName)}</SVCURRENTCOMPANY>
        </STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>
        <TALLYMESSAGE xmlns:UDF="TallyUDF">
${voucherXmls}
        </TALLYMESSAGE>
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
}

/**
 * Generates SAP ERP (BAPI / IDoc Accounting Format) CSV batch.
 */
export function generateSapCsv(vouchers: GlVoucher[]): string {
  const headers = [
    "DOC_TYPE",
    "DOC_DATE",
    "PSTNG_DATE",
    "COMP_CODE",
    "REF_DOC_NO",
    "HEADER_TXT",
    "ITEM_NUM",
    "PSTNG_KEY",
    "GL_ACCOUNT",
    "AMOUNT_DOC_CURR",
    "CURRENCY",
    "COST_CENTER",
    "ITEM_TEXT",
    "ASSET_NO",
  ];

  const rows: (string | number)[][] = [];

  vouchers.forEach((v) => {
    const sapDate = v.date.replace(/-/g, "");
    v.lines.forEach((l, idx) => {
      rows.push([
        v.voucherType === "Payment" ? "KZ" : "KR",
        sapDate,
        sapDate,
        "AMC1",
        v.invoiceNumber,
        `PO:${v.poNumber}`,
        idx + 1,
        l.type === "DEBIT" ? "40" : "50",
        l.accountCode,
        l.amount.toFixed(2),
        "INR",
        `CC_${l.costCenter.replace(/[^a-zA-Z0-9]/g, "").slice(0, 10).toUpperCase()}`,
        `"${l.narration.replace(/"/g, '""')}"`,
        l.assetTag || "",
      ]);
    });
  });

  return "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\r\n");
}

/**
 * Generates Generic Double-Entry / QuickBooks Journal CSV.
 */
export function generateGenericGlCsv(vouchers: GlVoucher[]): string {
  const headers = [
    "Voucher_Ref",
    "Date",
    "Voucher_Type",
    "PO_Number",
    "PR_Number",
    "Invoice_Number",
    "Vendor_Name",
    "Vendor_GSTIN",
    "Account_Code",
    "Account_Name",
    "Debit_INR",
    "Credit_INR",
    "Cost_Center_Department",
    "Narration",
    "Capitalized_Asset_Tag",
  ];

  const rows: (string | number)[][] = [];

  vouchers.forEach((v) => {
    v.lines.forEach((l) => {
      rows.push([
        v.voucherNumber,
        v.date,
        v.voucherType,
        v.poNumber,
        v.prNumber,
        v.invoiceNumber,
        `"${v.vendorName.replace(/"/g, '""')}"`,
        v.vendorGstin || "",
        l.accountCode,
        `"${l.accountName.replace(/"/g, '""')}"`,
        l.type === "DEBIT" ? l.amount.toFixed(2) : "0.00",
        l.type === "CREDIT" ? l.amount.toFixed(2) : "0.00",
        `"${l.costCenter.replace(/"/g, '""')}"`,
        `"${l.narration.replace(/"/g, '""')}"`,
        l.assetTag || "",
      ]);
    });
  });

  return "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\r\n");
}

function escapeXml(unsafe: string): string {
  return (unsafe || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export interface ParsedTallyPayment {
  invoiceNumber: string;
  amount: number;
  paidAt: string;
  externalRef: string;
  paymentMode: string;
  tallyVoucherNo: string;
}

function parseTallyYyyymmdd(raw: string): string {
  const clean = (raw || "").replace(/[^0-9]/g, "");
  if (clean.length === 8) {
    return `${clean.slice(0, 4)}-${clean.slice(4, 6)}-${clean.slice(6, 8)}`;
  }
  return new Date().toISOString().split("T")[0];
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

/**
 * Parses TallyPrime Payment Vouchers from an exported Day Book XML or Payment Register CSV.
 */
export function parseTallyPaymentImport(content: string, fileName = ""): ParsedTallyPayment[] {
  const trimmed = (content || "").trim();
  if (!trimmed) return [];

  const isXml = fileName.toLowerCase().endsWith(".xml") || trimmed.startsWith("<");
  if (isXml && typeof DOMParser !== "undefined") {
    const doc = new DOMParser().parseFromString(trimmed, "application/xml");
    const vouchers = Array.from(doc.getElementsByTagName("VOUCHER"));
    const results: ParsedTallyPayment[] = [];

    for (const v of vouchers) {
      const vType = (
        v.getElementsByTagName("VOUCHERTYPENAME")[0]?.textContent ||
        v.getAttribute("VCHTYPE") ||
        ""
      ).toLowerCase();
      if (vType && !vType.includes("payment")) continue;

      const rawDate = v.getElementsByTagName("DATE")[0]?.textContent || "";
      const vchNo = v.getElementsByTagName("VOUCHERNUMBER")[0]?.textContent?.trim() || "";
      const ref = v.getElementsByTagName("REFERENCE")[0]?.textContent?.trim() || "";
      const narration = v.getElementsByTagName("NARRATION")[0]?.textContent?.trim() || "";

      // Collect bill references from BILLALLOCATIONS.LIST
      const billNames = Array.from(v.getElementsByTagName("BILLALLOCATIONS.LIST"))
        .map((b) => b.getElementsByTagName("NAME")[0]?.textContent?.trim() || "")
        .filter(Boolean);

      // Extract amount from ledger entries (take largest positive credit/bank amount)
      const amounts = Array.from(v.getElementsByTagName("ALLLEDGERENTRIES.LIST"))
        .map((le) => Math.abs(Number(le.getElementsByTagName("AMOUNT")[0]?.textContent || 0)))
        .filter((n) => !Number.isNaN(n) && n > 0);
      const amount = amounts.length > 0 ? Math.max(...amounts) : 0;

      // Extract UTR / instrument ref
      const instrumentNo =
        v.getElementsByTagName("INSTRUMENTNUMBER")[0]?.textContent?.trim() ||
        narration.match(/(?:UTR|Ref|CHQ)[:\s-]*([A-Z0-9-]+)/i)?.[1] ||
        (vchNo ? `TALLY-PMT-${vchNo}` : "TALLY-IMPORT");

      const candidateInvoices = billNames.length > 0 ? billNames : ref ? [ref] : [];
      if (candidateInvoices.length === 0) {
        const invMatch = narration.match(/\b(INV[-/A-Z0-9]+)\b/i);
        if (invMatch) candidateInvoices.push(invMatch[1]);
      }

      for (const invNo of candidateInvoices) {
        results.push({
          invoiceNumber: invNo,
          amount,
          paidAt: parseTallyYyyymmdd(rawDate),
          externalRef: instrumentNo,
          paymentMode: "bank_transfer",
          tallyVoucherNo: vchNo || ref || invNo,
        });
      }
    }
    return results;
  }

  // CSV fallback (Tally Payment Register CSV)
  const lines = trimmed.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ""));
  const findCol = (candidates: string[]) => headers.findIndex((h) => candidates.some((c) => h.includes(c)));

  const invIdx = findCol(["invoice", "billref", "reference", "ref"]);
  const amtIdx = findCol(["amount", "credit", "debit", "paid"]);
  const dateIdx = findCol(["date", "paidat"]);
  const utrIdx = findCol(["utr", "externalref", "instrument", "cheque", "narration"]);
  const vchIdx = findCol(["voucherno", "vchno", "voucher"]);
  const modeIdx = findCol(["mode", "paymentmode"]);

  if (invIdx === -1) return [];

  const results: ParsedTallyPayment[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const invNo = (cols[invIdx] || "").trim();
    if (!invNo) continue;

    const rawAmt = amtIdx >= 0 ? Number((cols[amtIdx] || "").replace(/[^0-9.-]/g, "")) : 0;
    const rawDate = dateIdx >= 0 ? (cols[dateIdx] || "").trim() : "";
    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
      ? rawDate
      : /^\d{8}$/.test(rawDate)
        ? parseTallyYyyymmdd(rawDate)
        : new Date().toISOString().split("T")[0];

    const vchNo = vchIdx >= 0 ? (cols[vchIdx] || "").trim() : "";
    const utr = utrIdx >= 0 ? (cols[utrIdx] || "").trim() : "";

    results.push({
      invoiceNumber: invNo,
      amount: Math.abs(rawAmt || 0),
      paidAt: parsedDate,
      externalRef: utr || (vchNo ? `TALLY-PMT-${vchNo}` : "TALLY-IMPORT"),
      paymentMode: modeIdx >= 0 && cols[modeIdx] ? cols[modeIdx].toLowerCase() : "bank_transfer",
      tallyVoucherNo: vchNo || invNo,
    });
  }
  return results;
}
