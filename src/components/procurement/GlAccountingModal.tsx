import { useState, useMemo, useEffect } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  buildGlVoucher,
  generateTallyXml,
  generateTallyMastersXml,
  generateSapCsv,
  generateGenericGlCsv,
  DEFAULT_TALLY_CONFIG,
  type GlVoucher,
  type TallyExportConfig,
} from "@/lib/procurement/accountingConnector";
import {
  Download,
  Send,
  CheckCircle2,
  AlertCircle,
  Database,
  Calendar,
  Settings2,
  Layers,
  RotateCcw,
} from "lucide-react";

interface GlAccountingModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoices: any[];
}

type ExportFormat = "tally_xml" | "sap_csv" | "generic_csv" | "webhook_json";
type DatePreset = "last_6_months" | "last_3_months" | "current_fy" | "all" | "custom";

const TALLY_CONFIG_STORAGE_KEY = "amc_tally_export_config_v1";
const TALLY_EXPORTED_IDS_KEY = "amc_tally_exported_vouchers_v1";

function getPresetDates(preset: DatePreset): { from: string; to: string } {
  const now = new Date();
  const to = now.toISOString().split("T")[0];

  if (preset === "last_6_months") {
    const d = new Date(now);
    d.setMonth(d.getMonth() - 6);
    return { from: d.toISOString().split("T")[0], to };
  }
  if (preset === "last_3_months") {
    const d = new Date(now);
    d.setMonth(d.getMonth() - 3);
    return { from: d.toISOString().split("T")[0], to };
  }
  if (preset === "current_fy") {
    const year = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    return { from: `${year}-04-01`, to: `${year + 1}-03-31` };
  }
  return { from: "", to: "" };
}

function downloadFile(content: string, mimeType: string, fileName: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function GlAccountingModal({ open, onOpenChange, invoices }: GlAccountingModalProps) {
  const { toast } = useToast();
  const [targetFormat, setTargetFormat] = useState<ExportFormat>("tally_xml");
  const [datePreset, setDatePreset] = useState<DatePreset>("last_6_months");
  const [customFrom, setCustomFrom] = useState<string>(() => getPresetDates("last_6_months").from);
  const [customTo, setCustomTo] = useState<string>(() => getPresetDates("last_6_months").to);
  const [skipAlreadyExported, setSkipAlreadyExported] = useState<boolean>(false);
  const [showTallySettings, setShowTallySettings] = useState<boolean>(false);
  const [selectedVoucherNums, setSelectedVoucherNums] = useState<string[]>([]);
  const [transmitting, setTransmitting] = useState(false);
  const [webhookResponse, setWebhookResponse] = useState<any | null>(null);
  const [showWebhookConfirm, setShowWebhookConfirm] = useState(false);

  const [tallyConfig, setTallyConfig] = useState<TallyExportConfig>(() => {
    try {
      const saved = localStorage.getItem(TALLY_CONFIG_STORAGE_KEY);
      if (saved) return { ...DEFAULT_TALLY_CONFIG, ...JSON.parse(saved) };
    } catch {
      // ignore storage read errors
    }
    return DEFAULT_TALLY_CONFIG;
  });

  const [exportedVoucherNums, setExportedVoucherNums] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(TALLY_EXPORTED_IDS_KEY);
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore storage read errors
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem(TALLY_CONFIG_STORAGE_KEY, JSON.stringify(tallyConfig));
    } catch {
      // ignore storage write errors
    }
  }, [tallyConfig]);

  const markAsExported = (voucherNumbers: string[]) => {
    const merged = Array.from(new Set([...exportedVoucherNums, ...voucherNumbers]));
    setExportedVoucherNums(merged);
    try {
      localStorage.setItem(TALLY_EXPORTED_IDS_KEY, JSON.stringify(merged));
    } catch {
      // ignore storage write errors
    }
  };

  const handleResetExportHistory = () => {
    setExportedVoucherNums([]);
    try {
      localStorage.removeItem(TALLY_EXPORTED_IDS_KEY);
    } catch {
      // ignore
    }
    toast({ title: "Export History Cleared", description: "All invoices are now marked as ready for export." });
  };

  // Eligible invoices: approved or paid
  const eligibleInvoices = useMemo(() => {
    return (invoices || []).filter(
      (inv) => inv.match_status === "approved" || inv.match_status === "paid" || inv.payments?.length > 0,
    );
  }, [invoices]);

  // Transform eligible into balanced GlVouchers using current Tally ledger config
  const allVouchers: GlVoucher[] = useMemo(() => {
    return eligibleInvoices.map((inv) => buildGlVoucher(inv, tallyConfig));
  }, [eligibleInvoices, tallyConfig]);

  // Apply date range and duplicate-guard filters
  const effectiveRange = useMemo(() => {
    if (datePreset === "custom") return { from: customFrom, to: customTo };
    return getPresetDates(datePreset);
  }, [datePreset, customFrom, customTo]);

  const filteredVouchers = useMemo(() => {
    return allVouchers.filter((v) => {
      if (effectiveRange.from && v.date < effectiveRange.from) return false;
      if (effectiveRange.to && v.date > effectiveRange.to) return false;
      if (skipAlreadyExported && exportedVoucherNums.includes(v.voucherNumber)) return false;
      return true;
    });
  }, [allVouchers, effectiveRange, skipAlreadyExported, exportedVoucherNums]);

  // Selected vouchers (if none checked explicitly, all filteredVouchers are active)
  const activeVouchers = useMemo(() => {
    if (selectedVoucherNums.length === 0) return filteredVouchers;
    return filteredVouchers.filter((v) => selectedVoucherNums.includes(v.voucherNumber));
  }, [filteredVouchers, selectedVoucherNums]);

  const toggleVoucherSelection = (voucherNumber: string) => {
    setSelectedVoucherNums((prev) =>
      prev.includes(voucherNumber) ? prev.filter((id) => id !== voucherNumber) : [...prev, voucherNumber],
    );
  };

  // Double-entry validation checks
  const doubleEntryCheck = useMemo(() => {
    let totalDebit = 0;
    let totalCredit = 0;
    let capitalizedCount = 0;

    activeVouchers.forEach((v) => {
      if (v.isCapitalizedAsset) capitalizedCount++;
      v.lines.forEach((l) => {
        if (l.type === "DEBIT") totalDebit += l.amount;
        if (l.type === "CREDIT") totalCredit += l.amount;
      });
    });

    const isBalanced = Math.abs(totalDebit - totalCredit) < 1; // within rounding precision
    return { totalDebit, totalCredit, isBalanced, capitalizedCount };
  }, [activeVouchers]);

  // Handle Masters XML Download (Tally Step 1)
  const handleDownloadMasters = () => {
    if (activeVouchers.length === 0) {
      toast({ title: "No Vouchers in Range", description: "Adjust your date filter or selection first.", variant: "destructive" });
      return;
    }
    const xml = generateTallyMastersXml(activeVouchers, tallyConfig);
    const stamp = new Date().toISOString().split("T")[0];
    const fileName = `1_TallyPrime_Masters_${stamp}.xml`;
    downloadFile(xml, "application/xml", fileName);
    toast({
      title: "Tally Masters XML Exported",
      description: `Import ${fileName} into "${tallyConfig.companyName}" (Alt + O → Masters) before importing vouchers.`,
    });
  };

  // Handle Vouchers / ERP Batch Download (Tally Step 2 or other ERPs)
  const handleDownload = () => {
    if (activeVouchers.length === 0) {
      toast({ title: "No Vouchers Selected", description: "Select at least one invoice voucher to export.", variant: "destructive" });
      return;
    }

    let fileContent = "";
    let mimeType = "text/plain";
    let fileName = `GL_Handoff_${new Date().toISOString().split("T")[0]}`;

    if (targetFormat === "tally_xml") {
      fileContent = generateTallyXml(activeVouchers, tallyConfig);
      mimeType = "application/xml";
      fileName = `2_TallyPrime_Vouchers_${new Date().toISOString().split("T")[0]}.xml`;
      markAsExported(activeVouchers.map((v) => v.voucherNumber));
    } else if (targetFormat === "sap_csv") {
      fileContent = generateSapCsv(activeVouchers);
      mimeType = "text/csv;charset=utf-8;";
      fileName += "_SAP_BAPI.csv";
    } else if (targetFormat === "generic_csv") {
      fileContent = generateGenericGlCsv(activeVouchers);
      mimeType = "text/csv;charset=utf-8;";
      fileName += "_DoubleEntry_Journal.csv";
    } else if (targetFormat === "webhook_json") {
      fileContent = JSON.stringify({ batchTimestamp: new Date().toISOString(), institutionalCode: "AMC", vouchers: activeVouchers }, null, 2);
      mimeType = "application/json";
      fileName += "_ERP_Payload.json";
    }

    downloadFile(fileContent, mimeType, fileName);

    toast({
      title: "General Ledger Batch Exported",
      description: `Exported ${activeVouchers.length} vouchers to ${fileName}${targetFormat === "tally_xml" ? ` for "${tallyConfig.companyName}"` : ""}.`,
    });
  };

  // Handle Webhook Transmission Simulation
  const handleWebhookHandoff = () => {
    setTransmitting(true);
    setWebhookResponse(null);

    setTimeout(() => {
      setTransmitting(false);
      setWebhookResponse({
        status: 200,
        erpSystem: "SAP / Tally ERP Gateway",
        batchId: `BATCH-AMC-${Date.now()}`,
        vouchersPosted: activeVouchers.length,
        totalDebits: doubleEntryCheck.totalDebit,
        totalCredits: doubleEntryCheck.totalCredit,
        capitalizedAssetTags: activeVouchers.flatMap((v) => v.assetTags),
        message: "Double-entry vouchers accepted into Institutional General Ledger. Capitalized asset tags registered in Fixed Asset register.",
      });

      toast({
        title: "ERP Webhook Handoff Successful",
        description: `Posted ${activeVouchers.length} double-entry vouchers to institutional accounting database.`,
      });
    }, 1200);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-indigo-100 dark:bg-indigo-950 flex items-center justify-center text-indigo-600">
              <Database className="w-4 h-4" />
            </div>
            <div>
              <DialogTitle className="text-xl">General Ledger (Tally / SAP / ERP) Accounting Connector</DialogTitle>
              <DialogDescription>
                Export approved &amp; paid invoices (including 6-month batches) into TallyPrime or institutional ERP ledgers.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Format Selection & Double-Entry Check */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Target Accounting / ERP System</Label>
              <Select value={targetFormat} onValueChange={(v: ExportFormat) => setTargetFormat(v)}>
                <SelectTrigger className="text-xs">
                  <SelectValue placeholder="Select an option" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="tally_xml">TallyPrime / Tally.ERP 9 (XML Masters + Vouchers)</SelectItem>
                  <SelectItem value="sap_csv">SAP ERP (BAPI / IDoc Accounting CSV)</SelectItem>
                  <SelectItem value="generic_csv">Generic Double-Entry / Excel (CSV)</SelectItem>
                  <SelectItem value="webhook_json">ERP Webhook / REST JSON Payload</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col justify-end space-y-1">
              <span className="text-[11px] text-slate-500 font-semibold uppercase">Double-Entry Balance Verification</span>
              <div className="flex flex-wrap items-center gap-2">
                {doubleEntryCheck.isBalanced ? (
                  <Badge className="bg-emerald-600 text-white gap-1 text-xs">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Balanced: Debits = Credits (₹{doubleEntryCheck.totalDebit.toLocaleString("en-IN")})
                  </Badge>
                ) : (
                  <Badge variant="destructive" className="gap-1 text-xs">
                    <AlertCircle className="w-3.5 h-3.5" /> Imbalance Detected
                  </Badge>
                )}
                {doubleEntryCheck.capitalizedCount > 0 && (
                  <Badge variant="outline" className="text-indigo-600 border-indigo-400 text-xs">
                    {doubleEntryCheck.capitalizedCount} Capitalized Assets
                  </Badge>
                )}
              </div>
            </div>
          </div>

          {/* Period / 6-Month Filter & Duplicate Guard */}
          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                Export Period Filter
              </div>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                  <Checkbox
                    checked={skipAlreadyExported}
                    onCheckedChange={(checked) => setSkipAlreadyExported(!!checked)}
                  />
                  Skip already exported ({exportedVoucherNums.length})
                </label>
                {exportedVoucherNums.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleResetExportHistory}
                    className="h-6 px-2 text-[11px] text-slate-500 hover:text-slate-800 gap-1"
                  >
                    <RotateCcw className="w-3 h-3" /> Reset
                  </Button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div className="space-y-1">
                <Label className="text-[11px] text-slate-500">Date Range Preset</Label>
                <Select
                  value={datePreset}
                  onValueChange={(v: DatePreset) => {
                    setDatePreset(v);
                    setSelectedVoucherNums([]);
                  }}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="last_6_months">Last 6 Months</SelectItem>
                    <SelectItem value="last_3_months">Last 3 Months</SelectItem>
                    <SelectItem value="current_fy">Current Financial Year (Apr–Mar)</SelectItem>
                    <SelectItem value="all">All Available Invoices</SelectItem>
                    <SelectItem value="custom">Custom Date Range</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {datePreset === "custom" ? (
                <>
                  <div className="space-y-1">
                    <Label className="text-[11px] text-slate-500">From Date</Label>
                    <Input
                      type="date"
                      value={customFrom}
                      onChange={(e) => setCustomFrom(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] text-slate-500">To Date</Label>
                    <Input
                      type="date"
                      value={customTo}
                      onChange={(e) => setCustomTo(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                </>
              ) : (
                <div className="sm:col-span-2 text-xs text-slate-500 pb-1.5 font-mono">
                  {effectiveRange.from
                    ? `Showing invoices from ${effectiveRange.from} to ${effectiveRange.to}`
                    : "Showing all approved/paid invoices"}
                </div>
              )}
            </div>
          </div>

          {/* TallyPrime Configuration Panel */}
          {targetFormat === "tally_xml" && (
            <div className="rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/50 dark:bg-indigo-950/20 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <Settings2 className="w-3.5 h-3.5 text-indigo-600" />
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Tally Company: <span className="font-mono text-indigo-700 dark:text-indigo-300">{tallyConfig.companyName}</span>
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <Checkbox
                      checked={!!tallyConfig.eduModeDates}
                      onCheckedChange={(checked) =>
                        setTallyConfig((prev) => ({ ...prev, eduModeDates: !!checked }))
                      }
                    />
                    Tally EDU Mode (clamp dates to 1st)
                  </label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowTallySettings((v) => !v)}
                    className="h-7 text-[11px]"
                  >
                    {showTallySettings ? "Hide Settings" : "Edit Ledgers / Company"}
                  </Button>
                </div>
              </div>

              {showTallySettings && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2 border-t border-indigo-200/70 dark:border-indigo-900">
                  <div className="space-y-1">
                    <Label className="text-[11px]">Tally Company Name (Exact)</Label>
                    <Input
                      value={tallyConfig.companyName}
                      onChange={(e) => setTallyConfig((p) => ({ ...p, companyName: e.target.value }))}
                      placeholder="e.g. AMC_TEST or AMC Group of Institutions"
                      className="h-8 text-xs bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px]">Input CGST Ledger</Label>
                    <Input
                      value={tallyConfig.cgstLedger}
                      onChange={(e) => setTallyConfig((p) => ({ ...p, cgstLedger: e.target.value }))}
                      className="h-8 text-xs bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px]">Input SGST Ledger</Label>
                    <Input
                      value={tallyConfig.sgstLedger}
                      onChange={(e) => setTallyConfig((p) => ({ ...p, sgstLedger: e.target.value }))}
                      className="h-8 text-xs bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px]">Input IGST Ledger</Label>
                    <Input
                      value={tallyConfig.igstLedger}
                      onChange={(e) => setTallyConfig((p) => ({ ...p, igstLedger: e.target.value }))}
                      className="h-8 text-xs bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-[11px]">Bank Disbursement Ledger</Label>
                    <Input
                      value={tallyConfig.bankLedger}
                      onChange={(e) => setTallyConfig((p) => ({ ...p, bankLedger: e.target.value }))}
                      className="h-8 text-xs bg-white dark:bg-slate-950"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Vouchers Overview */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Ready for General Ledger Handoff ({activeVouchers.length} of {filteredVouchers.length} vouchers)
              </h4>
              <span className="text-xs text-slate-500 font-mono">
                Total Batch Value: ₹{doubleEntryCheck.totalDebit.toLocaleString("en-IN")}
              </span>
            </div>

            <div className="border rounded-lg overflow-x-auto max-h-60">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-100 dark:bg-slate-900 border-b sticky top-0">
                  <tr>
                    <th className="p-2.5 w-8"></th>
                    <th className="p-2.5 font-semibold">Voucher Ref</th>
                    <th className="p-2.5 font-semibold">Date</th>
                    <th className="p-2.5 font-semibold">Vendor / Creditor</th>
                    <th className="p-2.5 font-semibold">Cost Center</th>
                    <th className="p-2.5 font-semibold text-right">Amount (₹)</th>
                    <th className="p-2.5 font-semibold">Asset Tags</th>
                    <th className="p-2.5 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filteredVouchers.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-6 text-center text-slate-500">
                        No approved/paid invoices match the selected date range and filters.
                      </td>
                    </tr>
                  ) : (
                    filteredVouchers.map((v) => {
                      const isExported = exportedVoucherNums.includes(v.voucherNumber);
                      const isSelected =
                        selectedVoucherNums.length === 0 || selectedVoucherNums.includes(v.voucherNumber);

                      return (
                        <tr key={v.voucherNumber} className="hover:bg-slate-50 dark:hover:bg-slate-900/50">
                          <td className="p-2.5">
                            <Checkbox
                              checked={isSelected}
                              onCheckedChange={() => toggleVoucherSelection(v.voucherNumber)}
                            />
                          </td>
                          <td className="p-2.5 font-mono font-bold text-slate-800 dark:text-slate-200">
                            {v.voucherNumber}
                          </td>
                          <td className="p-2.5">{v.date}</td>
                          <td className="p-2.5 font-medium">{v.vendorName}</td>
                          <td className="p-2.5 text-slate-600 dark:text-slate-400">{v.lines[0]?.costCenter}</td>
                          <td className="p-2.5 text-right font-mono font-bold">
                            ₹{v.totalAmount.toLocaleString("en-IN")}
                          </td>
                          <td className="p-2.5">
                            {v.assetTags.length > 0 ? (
                              <Badge variant="outline" className="font-mono text-[10px] text-indigo-600 border-indigo-400">
                                {v.assetTags[0]}
                              </Badge>
                            ) : (
                              <span className="text-slate-400 text-[10px]">Expense (Consumable)</span>
                            )}
                          </td>
                          <td className="p-2.5 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <Badge variant="secondary" className="text-[10px]">
                                {v.voucherType.toUpperCase()}
                              </Badge>
                              {isExported && (
                                <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 text-[10px]">
                                  Exported
                                </Badge>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Webhook Response Preview */}
          {webhookResponse && (
            <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 rounded-lg text-xs space-y-1.5">
              <div className="flex items-center gap-1.5 font-bold text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" /> ERP Handoff Acknowledgment (Batch #{webhookResponse.batchId})
              </div>
              <p className="text-slate-700 dark:text-slate-300">{webhookResponse.message}</p>
              {webhookResponse.capitalizedAssetTags?.length > 0 && (
                <div className="pt-1 text-[11px] font-mono text-indigo-700 dark:text-indigo-300">
                  Fixed Asset Tags Capitalized: {webhookResponse.capitalizedAssetTags.join(", ")}
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="flex flex-col sm:flex-row gap-2 sm:justify-between">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              onClick={() => setShowWebhookConfirm(true)}
              disabled={transmitting || activeVouchers.length === 0}
              className="gap-1.5 text-xs text-[#0B1437] dark:text-white border-slate-300 dark:border-slate-700 hover:bg-[#0B1437] hover:text-white transition-colors group"
            >
              <Send className="w-3.5 h-3.5 text-indigo-600 group-hover:text-white transition-colors" />
              {transmitting ? "Posting to ERP..." : "Transmit to ERP Webhook"}
            </Button>

            {targetFormat === "tally_xml" && (
              <Button
                variant="outline"
                onClick={handleDownloadMasters}
                disabled={activeVouchers.length === 0}
                className="gap-1.5 text-xs border-indigo-300 text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:text-indigo-300"
              >
                <Layers className="w-3.5 h-3.5" /> 1. Export Masters XML
              </Button>
            )}

            <Button
              onClick={handleDownload}
              disabled={activeVouchers.length === 0}
              className="bg-[#0B1437] hover:bg-[#111f54] text-white gap-1.5 text-xs shadow-sm"
            >
              <Download className="w-3.5 h-3.5" />
              {targetFormat === "tally_xml" ? "2. Export Vouchers XML" : "Export Batch File"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>

      <AlertDialog open={showWebhookConfirm} onOpenChange={setShowWebhookConfirm}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-lg font-bold text-slate-900 dark:text-white">
              Confirm ERP Webhook Transmission
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-slate-600 dark:text-slate-400">
              Are you sure you want to transmit {activeVouchers.length} double-entry {activeVouchers.length === 1 ? "voucher" : "vouchers"} totaling ₹{doubleEntryCheck.totalDebit.toLocaleString("en-IN")} to the ERP webhook endpoint?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setShowWebhookConfirm(false);
                handleWebhookHandoff();
              }}
              className="bg-[#0B1437] hover:bg-[#111f54] text-white"
            >
              Confirm &amp; Transmit
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
