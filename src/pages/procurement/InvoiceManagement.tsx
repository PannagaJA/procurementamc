import { useState, useEffect } from "react";
import { FilterSelect, statusFilterOptions, applyFilter } from "@/components/FilterSelect";
import Layout from "@/components/Layout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { ConfirmActionDialog } from "@/components/ConfirmActionDialog";
import { DatePicker } from "@/components/ui/date-picker";
import { ProcurementTimeline } from "@/components/procurement/ProcurementTimeline";
import { buildInvoiceSteps } from "@/lib/procurement/lifecycleProgress";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { usePagination } from "@/hooks/use-pagination";
import { PaginationControls } from "@/components/PaginationControls";
import { supabase } from "@/integrations/supabase/client";
import {
  submitInvoice,
  approveInvoice,
  recordPayment,
  listInvoices,
  uploadInvoiceDocument,
} from "@/lib/procurement/invoice.functions";
import {
  validateInvoiceFileMeta,
  validateInvoiceSubmission,
} from "@/lib/procurement/invoiceValidation";
import { extractAdvanceLimit } from "@/lib/procurement/threeWayMatch";
import { listPurchaseOrders } from "@/lib/procurement/po.functions";
import { listGrns } from "@/lib/procurement/grn.functions";
import {
  Receipt,
  PlusCircle,
  CheckCircle2,
  AlertOctagon,
  CreditCard,
  RefreshCw,
  FileCheck,
  ShieldCheck,
  Scale,
  DollarSign,
  ArrowRight,
  Database,
  Upload,
  ExternalLink,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { GlAccountingModal } from "@/components/procurement/GlAccountingModal";
import { InvoiceHoldResolution } from "@/components/procurement/InvoiceHoldResolution";

export default function InvoiceManagement() {
  const { toast } = useToast();
  const auth = useAuth();
  const [invoices, setInvoices] = useState<any[]>([]);
  const { pagination, setPage, setPageSize, setTotal } = usePagination(10, 1);
  const [pos, setPos] = useState<any[]>([]);
  const [grns, setGrns] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Filter tabs
  const [statusFilter, setStatusFilter] = useState("active");

  // Submit Invoice Modal
  const [submitOpen, setSubmitOpen] = useState(false);
  const [selectedPoId, setSelectedPoId] = useState("");
  const [selectedGrnId, setSelectedGrnId] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [vendorGstin, setVendorGstin] = useState("");
  const [invoiceAmount, setInvoiceAmount] = useState<number | "">(0);
  const [tdsAmount, setTdsAmount] = useState<number | "">(0);
  const [advanceAdjusted, setAdvanceAdjusted] = useState<number | "">(0);
  const [invoiceCopyUrl, setInvoiceCopyUrl] = useState("");
  const [invoiceCopyName, setInvoiceCopyName] = useState("");
  const [uploadingInvoiceCopy, setUploadingInvoiceCopy] = useState(false);
  const [isAdvance, setIsAdvance] = useState(false);
  const [isServicePo, setIsServicePo] = useState(false);
  const [serviceCertUrl, setServiceCertUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);
  // Revised invoice for one returned to the vendor (null for a new invoice)
  const [revisionOf, setRevisionOf] = useState<any>(null);

  // Payment Modal
  const [payOpen, setPayOpen] = useState(false);
  const [activeInvoice, setActiveInvoice] = useState<any>(null);
  const [payAmount, setPayAmount] = useState<number | "">(0);
  const [paymentMode, setPaymentMode] = useState<
    "bank_transfer" | "neft" | "rtgs" | "cheque" | "upi"
  >("bank_transfer");
  const [externalRef, setExternalRef] = useState("");
  const [paymentTermsRef, setPaymentTermsRef] = useState("Immediate RTGS");
  const [paymentRemarks, setPaymentRemarks] = useState("");
  const [paying, setPaying] = useState(false);

  // Action state
  const [acting, setActing] = useState(false);
  const [glModalOpen, setGlModalOpen] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [invRes, poRes, grnRes] = await Promise.all([
        (listInvoices as any)(),
        (listPurchaseOrders as any)(),
        (listGrns as any)(),
      ]);

      if (invRes?.ok) {
        const list = invRes.invoices || [];
        setInvoices(list);
        setTotal(list.length);
      }
      if (poRes?.ok) setPos(poRes.purchaseOrders || []);
      if (grnRes?.ok) setGrns(grnRes.grns || []);
    } catch (e: any) {
      toast({ title: "Error loading data", description: e.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // When PO selection changes in Submit Invoice Modal
  useEffect(() => {
    if (!selectedPoId) {
      setVendorGstin("");
      setIsAdvance(false);
      return;
    }
    const po = pos.find((p) => p.id === selectedPoId);
    if (po) {
      const gstinVal = po.vendors?.gst_number || po.vendors?.gstin || "";
      setVendorGstin(gstinVal);
      const poTotal = Number(po.total_value || 0);
      const { advanceCap } = extractAdvanceLimit(po.payment_terms, poTotal);
      const livePoInvs = invoices.filter(
        (inv: any) =>
          inv.po_id === selectedPoId &&
          ["matched", "approved", "paid"].includes(inv.match_status),
      );
      const advancePaid = livePoInvs
        .filter((inv: any) => inv.gst_details_json?.is_advance === true)
        .reduce((s: number, inv: any) => s + Number(inv.approved_amount ?? inv.invoice_amount ?? 0), 0);
      const advanceAlreadyAdjusted = livePoInvs
        .filter((inv: any) => !inv.gst_details_json?.is_advance)
        .reduce((s: number, inv: any) => s + Number(inv.gst_details_json?.advance_adjusted || 0), 0);
      const unadjustedAdvance = Math.max(0, advancePaid - advanceAlreadyAdjusted);

      const matchedGrn = grns.find(
        (g) =>
          g.po_id === selectedPoId && (g.status === "accepted" || g.status === "partially_accepted"),
      );
      if (matchedGrn) {
        setSelectedGrnId(matchedGrn.id);
        setIsAdvance(false);
        setInvoiceAmount(Number(matchedGrn.accepted_value || poTotal || 0));
        setAdvanceAdjusted(unadjustedAdvance);
      } else if (advanceCap > advancePaid) {
        setSelectedGrnId("");
        setIsAdvance(true);
        setInvoiceAmount(Math.max(0, advanceCap - advancePaid));
        setAdvanceAdjusted(0);
      } else {
        setSelectedGrnId("");
        setIsAdvance(false);
        setInvoiceAmount(poTotal);
        setAdvanceAdjusted(unadjustedAdvance);
      }
    }
  }, [selectedPoId, pos, grns, invoices]);

  const [confirmInvoiceOpen, setConfirmInvoiceOpen] = useState(false);
  const [confirmPayOpen, setConfirmPayOpen] = useState(false);
  const [invoiceToApprove, setInvoiceToApprove] = useState<any | null>(null);

  const handleInvoiceFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const metaCheck = validateInvoiceFileMeta(file);
    if (!metaCheck.ok) {
      toast({ title: "Invalid File", description: metaCheck.error, variant: "destructive" });
      e.target.value = "";
      return;
    }
    setUploadingInvoiceCopy(true);
    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Failed to read file."));
        reader.readAsDataURL(file);
      });
      const res = await (uploadInvoiceDocument as any)({
        data: {
          fileName: file.name,
          mimeType: file.type || "application/pdf",
          base64Data,
        },
      });
      if (!res?.ok) {
        toast({ title: "Upload Failed", description: res?.error || "Could not upload file.", variant: "destructive" });
        return;
      }
      setInvoiceCopyUrl(res.url);
      setInvoiceCopyName(file.name);

      const ext = res.extracted;
      if (ext) {
        const filled: string[] = [];
        if (ext.invoice_number && !revisionOf) {
          setInvoiceNumber(ext.invoice_number);
          filled.push("Invoice #");
        }
        if (ext.invoice_date) {
          setInvoiceDate(ext.invoice_date);
          filled.push("Date");
        }
        if (ext.vendor_gstin) {
          setVendorGstin(ext.vendor_gstin);
          filled.push("GSTIN");
        }
        if (ext.invoice_amount && !isAdvance) {
          setInvoiceAmount(ext.invoice_amount);
          filled.push("Amount");
        }
        if (typeof ext.tds_amount === "number" && ext.tds_amount > 0 && !isAdvance) {
          setTdsAmount(ext.tds_amount);
          filled.push("TDS");
        }
        toast({
          title: "Invoice Uploaded & Auto-Filled",
          description:
            filled.length > 0
              ? `Extracted ${filled.join(", ")} from ${file.name}. Please verify before submitting.`
              : `${file.name} attached.`,
        });
      } else {
        toast({
          title: "Invoice Copy Uploaded",
          description:
            res.ocrStatus === "unavailable"
              ? `${file.name} attached (add GEMINI_API_KEY in .env to enable auto-fill).`
              : `${file.name} attached. Please verify or enter fields manually.`,
        });
      }
    } catch (err: any) {
      toast({ title: "Upload Error", description: err.message, variant: "destructive" });
    } finally {
      setUploadingInvoiceCopy(false);
    }
  };

  const handleSubmitInvoice = async () => {
    if (!selectedPoId) {
      toast({
        title: "Validation Error",
        description: "Select an issued Purchase Order.",
        variant: "destructive",
      });
      return;
    }
    const check = validateInvoiceSubmission({
      invoiceNumber,
      invoiceDate,
      vendorGstin,
      invoiceAmount: Number(invoiceAmount || 0),
      tdsAmount: Number(tdsAmount || 0),
      advanceAdjusted: Number(advanceAdjusted || 0),
      invoiceCopyUrl,
      requireAttachment: !revisionOf,
    });
    if (!check.ok) {
      toast({
        title: "Validation Error",
        description: check.error,
        variant: "destructive",
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await (submitInvoice as any)({
        data: {
          po_id: selectedPoId,
          grn_id: isServicePo || isAdvance ? null : selectedGrnId || null,
          invoice_number: invoiceNumber,
          invoice_date: check.invoiceDate,
          invoice_amount: Number(invoiceAmount || 0),
          tds_amount: isAdvance ? 0 : check.tdsAmount,
          advance_adjusted: isAdvance ? 0 : check.advanceAdjusted,
          is_advance: isAdvance,
          invoice_copy_url: invoiceCopyUrl || null,
          gst_details_json: {
            gstin: check.gstin,
            invoice_date: check.invoiceDate,
            tds_amount: check.tdsAmount,
            advance_adjusted: check.advanceAdjusted,
            net_payable: check.netPayable,
            invoice_copy_url: invoiceCopyUrl || null,
          },
          is_service_po: isServicePo,
          service_completion_cert_url: serviceCertUrl || null,
          revision_of: revisionOf?.id ?? null,
        },
      });

      if (!res.ok) {
        toast({
          title: "Invoice Submission Blocked",
          description: res.error,
          variant: "destructive",
        });
        return;
      }

      if (res.matchStatus === "matched") {
        toast({
          title: "Three-Way Match Passed",
          description: `Invoice ${res.invoice.invoice_number} matched PO and GRN values. Ready for approval.`,
        });
      } else {
        toast({
          title: "Invoice Placed On Hold",
          description: `Discrepancy detected: ${res.holdReason}`,
          variant: "destructive",
        });
      }

      setSubmitOpen(false);
      setRevisionOf(null);
      setInvoiceNumber("");
      setInvoiceDate(new Date().toISOString().slice(0, 10));
      setVendorGstin("");
      setTdsAmount(0);
      setAdvanceAdjusted(0);
      setIsAdvance(false);
      setInvoiceCopyUrl("");
      setInvoiceCopyName("");
      loadData();
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  const handleApprove = async (inv: any) => {
    setActing(true);
    try {
      const res = await (approveInvoice as any)({
        data: { invoice_id: inv.id },
      });

      if (!res.ok) {
        toast({ title: "Approval Blocked", description: res.error, variant: "destructive" });
        return;
      }

      toast({
        title: "Invoice Approved",
        description: `Invoice ${inv.invoice_number} approved for payment.`,
      });
      loadData();
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    } finally {
      setActing(false);
    }
  };

  const handleRevise = (inv: any) => {
    setRevisionOf(inv);
    setSelectedPoId(inv.po_id);
    setInvoiceNumber(`${inv.invoice_number}/R1`);
    setIsServicePo(!!inv.is_service_po);
    setServiceCertUrl(inv.service_completion_cert_url || "");
    setSubmitOpen(true);
  };

  const canResolve = [
    "admin",
    "finance",
    "director_admin_finance",
    "procurement_officer",
    "procurement_executive",
  ].some((r) => auth.hasRole(r as any));
  const canDeduct = ["admin", "finance", "director_admin_finance"].some((r) => auth.hasRole(r as any));

  const handleOpenPay = (inv: any) => {
    setActiveInvoice(inv);
    setPayAmount(
      Number(inv.gst_details_json?.net_payable ?? inv.approved_amount ?? inv.invoice_amount ?? 0),
    );
    setExternalRef(`UTR-${Date.now().toString().slice(-8)}`);
    const poNum = inv.purchase_orders?.po_number || "";
    setPaymentRemarks(
      poNum
        ? `Full and final settlement against ${poNum}`
        : `Full and final settlement against ${inv.invoice_number}`,
    );
    setPayOpen(true);
  };

  const handleRecordPayment = async () => {
    const amountNum = Number(payAmount || 0);
    if (!activeInvoice || amountNum <= 0) return;
    setPaying(true);
    try {
      const res = await (recordPayment as any)({
        data: {
          invoice_id: activeInvoice.id,
          amount: amountNum,
          payment_mode: paymentMode,
          payment_terms_ref: paymentRemarks.trim() || paymentTermsRef,
          external_ref: externalRef,
          remarks: paymentRemarks.trim(),
        },
      });

      if (!res.ok) {
        toast({
          title: "Payment Recording Failed",
          description: res.error,
          variant: "destructive",
        });
        return;
      }

      toast({
        title: "Payment Recorded & Settled",
        description: `Payment of ₹${Number(payAmount).toLocaleString("en-IN")} logged. PO settlement status updated.`,
      });
      setPayOpen(false);
      loadData();
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    } finally {
      setPaying(false);
    }
  };

  const supersededIds = new Set(
    invoices.map((i: any) => i.revision_of).filter(Boolean),
  );
  const invoiceFilterOptions = statusFilterOptions(
    invoices,
    (i: any) =>
      i.match_status === "returned" &&
      (supersededIds.has(i.id) ||
        (i.invoice_events ?? []).some((e: any) => e.action === "superseded"))
        ? "superseded"
        : i.match_status,
    ["paid", "rejected", "superseded"],
    {
      matched: "Matched (ready to approve)",
      on_hold: "On Hold",
      returned: "Returned to Vendor",
      superseded: "Returned (Replaced)",
      approved: "Approved for Payment",
    },
  );

  return (
    <Layout>
      <div className="w-full max-w-full space-y-6 pb-12">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
          <div>
            <h1 className="text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              Invoices & Three-Way Match Verification
            </h1>
            <p className="text-slate-600 dark:text-slate-400 mt-1">
              Verify Purchase Order (PO) ↔ Goods Receipt Note (GRN) ↔ Invoice agreement before
              payment release.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {(auth.hasRole("admin") ||
              auth.hasRole("finance") ||
              auth.hasRole("director_admin_finance")) && (
              <Button
                onClick={() => setGlModalOpen(true)}
                className="gap-2 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-bold shadow-xs transition-all"
              >
                <Database className="w-4 h-4 text-white" /> GL Handoff (Tally / SAP)
              </Button>
            )}
            {(auth.hasRole("admin") ||
              auth.hasRole("finance") ||
              auth.hasRole("director_admin_finance") ||
              auth.hasRole("procurement_officer") ||
              auth.hasRole("procurement_executive")) && (
              <Button
                onClick={() => setSubmitOpen(true)}
                className="gap-2 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-bold shadow-xs transition-all"
              >
                <PlusCircle className="w-4 h-4" /> Submit Invoice
              </Button>
            )}
          </div>
        </div>

        {/* Status filter */}
        <FilterSelect
          value={statusFilter}
          onChange={(v) => {
            setStatusFilter(v);
            setPage(1);
          }}
          options={invoiceFilterOptions}
          title="Filter invoices"
        />

        {/* Invoices List */}
        <div className="space-y-4">
          {loading ? (
            <div className="space-y-3 p-4">{[...Array(4)].map((_, i) => (<Skeleton key={i} className="h-20 w-full rounded-xl" />))}</div>
          ) : invoices.length === 0 ? (
            <Card className="border-slate-100 shadow-none">
              <div className="flex flex-col items-center justify-center py-14 text-center px-8">
                <svg xmlns="http://www.w3.org/2000/svg" className="w-14 h-14 mb-4 text-slate-300" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 17v-2m3 2v-4m3 4v-6M3 21h18M3 10.5L12 3l9 7.5" /></svg>
                <p className="text-base font-semibold text-slate-500">No data found</p>
                <p className="text-sm text-slate-400 mt-1">No invoices submitted yet. Submit an invoice against an issued Purchase Order.</p>
              </div>
            </Card>
          ) : (
            (() => {
              const filteredInvoices = applyFilter(invoices, invoiceFilterOptions, statusFilter);

              if (filteredInvoices.length === 0) {
                return (
                  <Card className="border-slate-100 shadow-none">
              <div className="flex flex-col items-center justify-center py-14 text-center px-8">
                <svg xmlns="http://www.w3.org/2000/svg" className="w-14 h-14 mb-4 text-slate-300" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 17v-2m3 2v-4m3 4v-6M3 21h18M3 10.5L12 3l9 7.5" /></svg>
                <p className="text-base font-semibold text-slate-500">No data found</p>
                <p className="text-sm text-slate-400 mt-1">No invoices found under the selected &quot;{invoiceFilterOptions.find((o) => o.id === statusFilter)?.label}&quot; status filter.</p>
              </div>
            </Card>
                );
              }

              const startIndex = (pagination.page - 1) * pagination.pageSize;
              const paginatedInvoices = filteredInvoices.slice(
                startIndex,
                startIndex + pagination.pageSize,
              );
              const totalPages = Math.ceil(filteredInvoices.length / pagination.pageSize);

              return (
                <>
                  {paginatedInvoices.map((inv) => {
                    const po = inv.purchase_orders;
                    const grn = inv.grns;
                    const isMatched = inv.match_status === "matched";
                    const isOnHold = inv.match_status === "on_hold";
                    const isApproved = inv.match_status === "approved";
                    const isPaid = inv.match_status === "paid";
                    const poVal = Number(po?.total_value || 0);
                    const grnVal = Number(grn?.accepted_value || 0);
                    const invVal = Number(inv.invoice_amount || 0);

                    const prNumber =
                      (Array.isArray(po?.purchase_requisitions)
                        ? po?.purchase_requisitions[0]?.pr_number
                        : po?.purchase_requisitions?.pr_number) ||
                      po?.pr_number ||
                      "—";

                    const grnNumber =
                      grn?.grn_number ||
                      (inv.is_service_po ? "Service Certificate" : "—");

                    const gstin =
                      inv.gst_details_json?.gstin ||
                      inv.vendors?.gst_number ||
                      "—";

                    // Re-evaluate reconciliation from actual values at render time.
                    const exceedsGrn = !inv.is_service_po && grn && invVal > grnVal + 1;
                    const exceedsPo = invVal > poVal + 1;
                    const hasValueMismatch = exceedsGrn || exceedsPo;
                    const reconciliationLabel = (() => {
                      if (isPaid)
                        return {
                          icon: "💰",
                          text: "Settled",
                          cls: "text-indigo-700 dark:text-indigo-300",
                        };
                      if (isApproved)
                        return {
                          icon: "✅",
                          text: "Approved for Disbursement",
                          cls: "text-emerald-700 dark:text-emerald-300",
                        };
                      if (inv.match_status === "returned")
                        return {
                          icon: "↩️",
                          text: "Returned to Vendor",
                          cls: "text-slate-600 dark:text-slate-300",
                        };
                      if (hasValueMismatch)
                        return {
                          icon: "❌",
                          text: "Amount Mismatch — Not Reconciled",
                          cls: "text-red-700 dark:text-red-400 font-semibold",
                        };
                      if (isMatched)
                        return {
                          icon: "✅",
                          text: "Fully Reconciled",
                          cls: "text-emerald-700 dark:text-emerald-300",
                        };
                      if (isOnHold)
                        return {
                          icon: "⚠️",
                          text: "Verification Hold",
                          cls: "text-amber-700 dark:text-amber-400",
                        };
                      return { icon: "⏳", text: "Pending", cls: "text-slate-500" };
                    })();

                    return (
                      <Card
                        key={inv.id}
                        className="overflow-hidden border border-slate-200 dark:border-slate-800 hover:border-slate-300"
                      >
                        <CardHeader className="bg-slate-50/50 dark:bg-slate-900/50 pb-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-bold whitespace-nowrap text-base text-slate-900 dark:text-slate-100">
                                  Invoice: {inv.invoice_number}
                                </span>
                                <Badge
                                  variant={
                                    isPaid
                                      ? "default"
                                      : isApproved
                                        ? "secondary"
                                        : isMatched
                                          ? "outline"
                                          : "destructive"
                                  }
                                >
                                  {inv.match_status === "returned" ? "RETURNED" : inv.match_status.toUpperCase().replace("_", " ")}
                                </Badge>
                                {inv.is_service_po && (
                                  <Badge
                                    variant="outline"
                                    className="text-xs text-blue-600 border-blue-400"
                                  >
                                    Service PO (Completion Certificate)
                                  </Badge>
                                )}
                                {inv.gst_details_json?.is_advance && (
                                  <Badge
                                    variant="outline"
                                    className="text-xs text-indigo-700 border-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 dark:text-indigo-300"
                                  >
                                    Advance Payment
                                  </Badge>
                                )}
                              </div>
                              <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-1">
                                <span>
                                  Vendor:{" "}
                                  <strong className="text-slate-700 dark:text-slate-300">
                                    {inv.vendors?.name || "Direct"}
                                  </strong>
                                </span>
                                <span>•</span>
                                <span>
                                  PO:{" "}
                                  <strong className="font-mono text-slate-700 dark:text-slate-300">
                                    {po?.po_number || "—"}
                                  </strong>
                                </span>
                                <span>•</span>
                                <span>
                                  PR:{" "}
                                  <strong className="font-mono text-slate-700 dark:text-slate-300">
                                    {prNumber}
                                  </strong>
                                </span>
                                <span>•</span>
                                <span>
                                  GRN:{" "}
                                  <strong className="font-mono text-slate-700 dark:text-slate-300">
                                    {grnNumber}
                                  </strong>
                                </span>
                                <span>•</span>
                                <span>
                                  GSTIN:{" "}
                                  <strong className="font-mono text-slate-700 dark:text-slate-300">
                                    {gstin}
                                  </strong>
                                </span>
                                {inv.gst_details_json?.invoice_date && (
                                  <>
                                    <span>•</span>
                                    <span>
                                      Date:{" "}
                                      <strong className="font-mono text-slate-700 dark:text-slate-300">
                                        {inv.gst_details_json.invoice_date}
                                      </strong>
                                    </span>
                                  </>
                                )}
                                {(Number(inv.gst_details_json?.tds_amount || 0) > 0 ||
                                  Number(inv.gst_details_json?.advance_adjusted || 0) > 0) && (
                                  <>
                                    <span>•</span>
                                    <span>
                                      Net Payable:{" "}
                                      <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                                        ₹{Number(inv.gst_details_json?.net_payable ?? inv.invoice_amount ?? 0).toLocaleString("en-IN")}
                                      </strong>
                                      {" "}(TDS: ₹{Number(inv.gst_details_json?.tds_amount || 0).toLocaleString("en-IN")}
                                      {Number(inv.gst_details_json?.advance_adjusted || 0) > 0
                                        ? `, Adv: ₹${Number(inv.gst_details_json?.advance_adjusted || 0).toLocaleString("en-IN")}`
                                        : ""})
                                    </span>
                                  </>
                                )}
                                {inv.gst_details_json?.invoice_copy_url && (
                                  <>
                                    <span>•</span>
                                    <a
                                      href={inv.gst_details_json.invoice_copy_url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-indigo-600 hover:underline font-medium"
                                    >
                                      View Invoice Copy <ExternalLink className="w-3 h-3" />
                                    </a>
                                  </>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              {(auth.hasRole("admin") || auth.hasRole("finance")) && (
                                <>
                                  {isMatched && (
                                    <Button
                                      size="sm"
                                      onClick={() => setInvoiceToApprove(inv)}
                                      disabled={acting}
                                      className="gap-1 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-semibold"
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5" /> Approve Invoice
                                    </Button>
                                  )}
                                  {isApproved && (
                                    <Button
                                      size="sm"
                                      onClick={() => handleOpenPay(inv)}
                                      disabled={acting}
                                      className="gap-1 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full"
                                    >
                                      <CreditCard className="w-3.5 h-3.5" /> Record Payment
                                    </Button>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        </CardHeader>
                        <CardContent className="pt-4 text-sm space-y-3">
                          <ProcurementTimeline steps={buildInvoiceSteps(inv)} compact />
                          {/* Visual Three-Way Match Comparator */}
                          <div className="p-3.5 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5">
                            <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
                              <span className="flex items-center gap-1.5">
                                <Scale className="w-4 h-4 text-indigo-500" /> Three-Way Verification
                                Matrix
                              </span>
                              <span className={reconciliationLabel.cls}>
                                {reconciliationLabel.icon} {reconciliationLabel.text}
                              </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              {/* 1. PO */}
                              <div className="p-2.5 bg-white dark:bg-slate-900 rounded-lg border">
                                <span className="text-slate-400 block text-[11px]">
                                  1. PO Authorised Value
                                </span>
                                <span className="font-mono font-bold whitespace-nowrap text-sm text-slate-800 dark:text-slate-100">
                                  ₹{poVal.toLocaleString("en-IN")}
                                </span>
                                <span className="text-[10px] text-slate-500 block mt-0.5">
                                  PO: {po?.po_number || "—"} • PR: {prNumber}
                                </span>
                              </div>

                              {/* 2. GRN */}
                              <div className="p-2.5 bg-white dark:bg-slate-900 rounded-lg border">
                                <span className="text-slate-400 block text-[11px]">
                                  2. GRN Accepted Value
                                </span>
                                <span className="font-mono font-bold whitespace-nowrap text-sm text-slate-800 dark:text-slate-100">
                                  {inv.is_service_po
                                    ? "N/A (Service)"
                                    : `₹${grnVal.toLocaleString("en-IN")}`}
                                </span>
                                <span className="text-[10px] text-slate-500 block mt-0.5">
                                  GRN: {grnNumber} {grn?.status ? `(${grn.status})` : ""}
                                </span>
                              </div>

                              {/* 3. Invoice */}
                              <div className="p-2.5 bg-white dark:bg-slate-900 rounded-lg border">
                                <span className="text-slate-400 block text-[11px]">
                                  3. Claimed Invoice Amount
                                </span>
                                <span className="font-mono font-bold whitespace-nowrap text-sm text-slate-800 dark:text-slate-100">
                                  ₹{invVal.toLocaleString("en-IN")}
                                </span>
                                <span className="text-[10px] text-slate-500 block mt-0.5">
                                  Invoice: {inv.invoice_number}
                                </span>
                              </div>
                            </div>

                            {/* Hold reason message (from DB) */}
                            {isOnHold && inv.hold_reason && (
                              <div className="p-2.5 bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-900 rounded-lg text-xs text-red-900 dark:text-red-200 flex items-start gap-2">
                                <AlertOctagon className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                                <div>
                                  <span className="font-semibold">Match Discrepancy / Hold: </span>
                                  {inv.hold_reason}
                                </div>
                              </div>
                            )}

                            {/* Value mismatch warning — caught at render time */}
                            {hasValueMismatch && !isOnHold && inv.approved_amount == null && !["returned", "paid"].includes(inv.match_status) && (
                              <div className="p-2.5 bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-900 rounded-lg text-xs text-red-900 dark:text-red-200 flex items-start gap-2">
                                <AlertOctagon className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                                <div>
                                  <span className="font-semibold">Three-Way Match Failed: </span>
                                  {exceedsGrn
                                    ? `Invoice amount ₹${invVal.toLocaleString("en-IN")} exceeds GRN accepted value ₹${grnVal.toLocaleString("en-IN")}. Payment should not be released.`
                                    : `Invoice amount ₹${invVal.toLocaleString("en-IN")} exceeds PO authorised value ₹${poVal.toLocaleString("en-IN")}.`}
                                </div>
                              </div>
                            )}

                            <InvoiceHoldResolution
                              inv={inv}
                              canResolve={canResolve}
                              canDeduct={canDeduct}
                              onChanged={loadData}
                              onRevise={handleRevise}
                            />

                            {/* Payment Settlement Details (when Paid) */}
                            {isPaid && inv.payments && inv.payments.length > 0 && (
                              <div className="p-3 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs space-y-1.5 mt-2">
                                <div className="flex items-center justify-between text-emerald-800 dark:text-emerald-300 font-semibold">
                                  <span className="flex items-center gap-1.5">
                                    <CreditCard className="w-4 h-4 text-emerald-600" /> Payment
                                    Voucher Settled
                                  </span>
                                  <Badge
                                    variant="outline"
                                    className="text-emerald-700 border-emerald-400 bg-white dark:bg-slate-900 text-[10px]"
                                  >
                                    {(
                                      inv.payments[0].payment_mode || "bank_transfer"
                                    ).toUpperCase()}
                                  </Badge>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-slate-600 dark:text-slate-400 pt-1">
                                  <div>
                                    <span className="text-slate-400 block text-[10px]">
                                      Disbursed Amount
                                    </span>
                                    <span className="font-mono font-bold whitespace-nowrap text-slate-800 dark:text-slate-100 text-xs">
                                      ₹
                                      {Number(
                                        inv.payments[0].amount || invVal,
                                      ).toLocaleString("en-IN")}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-slate-400 block text-[10px]">
                                      Transaction / UTR Ref
                                    </span>
                                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-100 text-xs">
                                      {inv.payments[0].external_ref || "—"}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-slate-400 block text-[10px]">
                                      Disbursement Date
                                    </span>
                                    <span className="text-slate-700 dark:text-slate-300 text-xs">
                                      {inv.payments[0].paid_at
                                        ? new Date(inv.payments[0].paid_at).toLocaleString()
                                        : "Settled"}
                                    </span>
                                  </div>
                                </div>
                                {inv.payments[0].payment_terms_ref && (
                                  <div className="pt-1 border-t border-emerald-100 dark:border-emerald-900/60 text-[11px] text-slate-600 dark:text-slate-300">
                                    <span className="font-semibold text-slate-500">Remarks: </span>
                                    {inv.payments[0].payment_terms_ref}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}

                  <PaginationControls
                    currentPage={pagination.page}
                    totalPages={totalPages || 1}
                    pageSize={pagination.pageSize}
                    totalItems={filteredInvoices.length}
                    currentItemsCount={paginatedInvoices.length}
                    onPageChange={setPage}
                    onPageSizeChange={setPageSize}
                  />
                </>
              );
            })()
          )}
        </div>

        {/* Modal: Submit Invoice */}
        <Dialog
          open={submitOpen}
          onOpenChange={(o) => {
            setSubmitOpen(o);
            if (!o) setRevisionOf(null);
          }}
        >
          <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{revisionOf ? "Enter Revised Invoice" : "Submit Vendor Invoice"}</DialogTitle>
              <DialogDescription>
                {revisionOf
                  ? `Replaces returned invoice ${revisionOf.invoice_number}. The three-way match runs again.`
                  : "Finance entry for vendor invoice with automatic 3-way match validation."}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2">
              <div className="space-y-1">
                <Label>Issued Purchase Order</Label>
                <Select value={selectedPoId} onValueChange={setSelectedPoId} disabled={!!revisionOf}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select PO..." />
                  </SelectTrigger>
                  <SelectContent>
                    {(() => {
                      const eligiblePos = pos.filter((p) => {
                        if (revisionOf) return p.id === revisionOf.po_id;
                        // Exclude closed, cancelled, or rejected POs
                        if (
                          p.status === "closed" ||
                          p.status === "cancelled" ||
                          p.status === "rejected"
                        )
                          return false;

                        // Hide POs already fully invoiced; partial deliveries can be billed in parts
                        // (the server's cumulative three-way match stops over-billing).
                        const invoiced = invoices
                          .filter(
                            (inv: any) =>
                              inv.po_id === p.id &&
                              ["matched", "approved", "paid"].includes(inv.match_status),
                          )
                          .reduce(
                            (sum: number, inv: any) => sum + Number(inv.approved_amount ?? inv.invoice_amount ?? 0),
                            0,
                          );
                        if (invoiced >= Number(p.total_value || 0) - 1) return false;

                        // If goods PO, must have an accepted GRN OR advance payment terms remaining
                        const isService = p.type === "service" || p.po_type === "service";
                        if (!isService) {
                          const hasAcceptedGrn = grns.some(
                            (g) =>
                              g.po_id === p.id &&
                              (g.status === "accepted" || g.status === "partially_accepted"),
                          );
                          const { advanceCap } = extractAdvanceLimit(
                            p.payment_terms,
                            Number(p.total_value || 0),
                          );
                          const advPaid = invoices
                            .filter(
                              (inv: any) =>
                                inv.po_id === p.id &&
                                inv.gst_details_json?.is_advance === true &&
                                ["matched", "approved", "paid"].includes(inv.match_status),
                            )
                            .reduce(
                              (s: number, inv: any) =>
                                s + Number(inv.approved_amount ?? inv.invoice_amount ?? 0),
                              0,
                            );
                          const hasAdvanceEligible =
                            advanceCap > advPaid &&
                            ["issued", "partially_closed", "amended"].includes(p.status);
                          if (!hasAcceptedGrn && !hasAdvanceEligible) return false;
                        } else {
                          // Service PO must be issued or approved
                          if (!["issued", "approved", "amended"].includes(p.status)) return false;
                        }
                        return true;
                      });

                      if (eligiblePos.length === 0) {
                        return (
                          <SelectItem value="_no_po" disabled className="text-slate-700 dark:text-slate-300 font-medium text-xs py-2 text-center">
                            No Purchase Orders found
                          </SelectItem>
                        );
                      }

                      return eligiblePos.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.po_number} — {p.vendors?.name} (₹
                          {Number(p.total_value).toLocaleString("en-IN")})
                        </SelectItem>
                      ));
                    })()}
                  </SelectContent>
                </Select>
              </div>

              {selectedPoId &&
                (() => {
                  const po = pos.find((p) => p.id === selectedPoId);
                  const poPr =
                    (Array.isArray(po?.purchase_requisitions)
                      ? po?.purchase_requisitions[0]?.pr_number
                      : po?.purchase_requisitions?.pr_number) ||
                    po?.pr_number ||
                    "—";
                  const matchedGrn = grns.find(
                    (g) =>
                      g.po_id === selectedPoId &&
                      (g.status === "accepted" || g.status === "partially_accepted"),
                  );
                  return (
                    <div className="p-3 bg-slate-50 dark:bg-slate-900 rounded-lg border text-xs space-y-1 text-slate-600 dark:text-slate-400">
                      <div>
                        Linked PO:{" "}
                        <strong className="font-mono text-slate-800 dark:text-slate-200">
                          {po?.po_number}
                        </strong>
                      </div>
                      <div>
                        Linked PR:{" "}
                        <strong className="font-mono text-slate-800 dark:text-slate-200">
                          {poPr}
                        </strong>
                      </div>
                      {!isServicePo && !isAdvance && (
                        <div>
                          Goods Receipt Note:{" "}
                          <strong className="font-mono text-slate-800 dark:text-slate-200">
                            {matchedGrn
                              ? `${matchedGrn.grn_number} (Accepted: ₹${Number(
                                  matchedGrn.accepted_value || 0,
                                ).toLocaleString("en-IN")})`
                              : "No accepted GRN found"}
                          </strong>
                        </div>
                      )}
                      {(() => {
                        const { advancePercent, advanceCap } = extractAdvanceLimit(
                          po?.payment_terms,
                          Number(po?.total_value || 0),
                        );
                        if (advanceCap <= 0) return null;
                        const advUsed = invoices
                          .filter(
                            (inv: any) =>
                              inv.po_id === selectedPoId &&
                              inv.gst_details_json?.is_advance === true &&
                              ["matched", "approved", "paid"].includes(inv.match_status),
                          )
                          .reduce(
                            (s: number, inv: any) =>
                              s + Number(inv.approved_amount ?? inv.invoice_amount ?? 0),
                            0,
                          );
                        const advRemaining = Math.max(0, advanceCap - advUsed);
                        return (
                          <div className="pt-1.5 mt-1.5 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                            <div className="text-[11px] text-indigo-700 dark:text-indigo-300">
                              Advance Terms: <strong>{advancePercent}%</strong> (Cap ₹
                              {advanceCap.toLocaleString("en-IN")} • Used ₹
                              {advUsed.toLocaleString("en-IN")} • Remaining ₹
                              {advRemaining.toLocaleString("en-IN")})
                            </div>
                            {advRemaining > 0 && (
                              <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-800 dark:text-slate-200">
                                <Checkbox
                                  checked={isAdvance}
                                  onCheckedChange={(c) => {
                                    const next = !!c;
                                    setIsAdvance(next);
                                    if (next) {
                                      setInvoiceAmount(advRemaining);
                                      setAdvanceAdjusted(0);
                                      setTdsAmount(0);
                                    } else if (matchedGrn) {
                                      setInvoiceAmount(
                                        Number(matchedGrn.accepted_value || po?.total_value || 0),
                                      );
                                      setAdvanceAdjusted(advUsed);
                                    }
                                  }}
                                />
                                <span>Submit as Pre-Delivery Advance Payment (No GRN required)</span>
                              </label>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  );
                })()}

              <div className="space-y-1.5">
                <Label>
                  Tax Invoice Copy (PDF / Image, max 5 MB){!revisionOf && " *"}
                </Label>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900 w-full">
                    <Upload className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span className="truncate">
                      {uploadingInvoiceCopy
                        ? "Uploading & reading invoice..."
                        : invoiceCopyName
                          ? invoiceCopyName
                          : "Choose PDF, JPG, PNG, or WEBP (max 5 MB)"}
                    </span>
                    <input
                      type="file"
                      accept=".pdf,image/jpeg,image/png,image/webp"
                      className="hidden"
                      disabled={uploadingInvoiceCopy}
                      onChange={handleInvoiceFileChange}
                    />
                  </label>
                </div>
                {invoiceCopyUrl && (
                  <a
                    href={invoiceCopyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-indigo-600 hover:underline"
                  >
                    Uploaded — Preview file <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Vendor Invoice Number *</Label>
                  <Input
                    placeholder="e.g. INV-2026-0042"
                    value={invoiceNumber}
                    onChange={(e) => setInvoiceNumber(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Invoice Date *</Label>
                  <DatePicker
                    value={invoiceDate}
                    onChange={setInvoiceDate}
                    maxDate={new Date()}
                    placeholder="Select invoice date"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Vendor GSTIN *</Label>
                  <Input
                    placeholder="e.g. 29AAACL1965L1Z1"
                    maxLength={15}
                    value={vendorGstin}
                    onChange={(e) => setVendorGstin(e.target.value.toUpperCase())}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Claimed Invoice Amount (₹) *</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0"
                    value={invoiceAmount}
                    onChange={(e) =>
                      setInvoiceAmount(e.target.value === "" ? "" : Number(e.target.value))
                    }
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>TDS Rate (%)</Label>
                  <Select
                    disabled={isAdvance}
                    onValueChange={(pctStr) => {
                      const pct = Number(pctStr) || 0;
                      const amt = Math.round(((Number(invoiceAmount || 0) * pct) / 100) * 100) / 100;
                      setTdsAmount(amt);
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select %" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="0">0% (None)</SelectItem>
                      <SelectItem value="1">1% (194C Ind.)</SelectItem>
                      <SelectItem value="2">2% (194C Co.)</SelectItem>
                      <SelectItem value="10">10% (194J Prof.)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>TDS Deduction (₹)</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0"
                    disabled={isAdvance}
                    value={tdsAmount}
                    onChange={(e) =>
                      setTdsAmount(e.target.value === "" ? "" : Number(e.target.value))
                    }
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <div className="space-y-1">
                  <Label>Advance Adjusted (₹)</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0"
                    disabled={isAdvance}
                    value={advanceAdjusted}
                    onChange={(e) =>
                      setAdvanceAdjusted(e.target.value === "" ? "" : Number(e.target.value))
                    }
                  />
                </div>
                {Number(invoiceAmount || 0) > 0 && (
                  <div className="h-9 px-3 bg-slate-50 dark:bg-slate-900 rounded-md border text-xs flex items-center justify-between">
                    <span className="text-slate-600 dark:text-slate-400">Net Payable</span>
                    <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                      ₹
                      {Math.max(
                        0,
                        Number(invoiceAmount || 0) -
                          Number(tdsAmount || 0) -
                          Number(advanceAdjusted || 0),
                      ).toLocaleString("en-IN")}
                    </strong>
                  </div>
                )}
              </div>

              <div className="flex items-center space-x-2 pt-1">
                <Checkbox
                  id="srv-po"
                  checked={isServicePo}
                  onCheckedChange={(c) => setIsServicePo(!!c)}
                />
                <Label htmlFor="srv-po" className="text-xs cursor-pointer">
                  Service / AMC PO (Completion certificate in lieu of GRN)
                </Label>
              </div>

              {isServicePo && (
                <div className="space-y-1">
                  <Label>Service Completion Certificate Reference / URL</Label>
                  <Input
                    placeholder="e.g. CERT-AMC-2026-01"
                    value={serviceCertUrl}
                    onChange={(e) => setServiceCertUrl(e.target.value)}
                  />
                </div>
              )}
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setSubmitOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={() => setConfirmInvoiceOpen(true)}
                disabled={
                  submitting ||
                  uploadingInvoiceCopy ||
                  !selectedPoId ||
                  !invoiceNumber.trim() ||
                  (!revisionOf && !invoiceCopyUrl)
                }
                className="bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-bold"
              >
                {submitting ? "Verifying..." : "Submit & Run 3-Way Match"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Modal: Record Payment */}
        <Dialog open={payOpen} onOpenChange={setPayOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Record Payment Release</DialogTitle>
              <DialogDescription>
                Release payment for approved invoice {activeInvoice?.invoice_number}.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2">
              <div className="p-3 bg-slate-50 dark:bg-slate-900 rounded text-xs flex justify-between items-center">
                <span className="text-slate-500">
                  {activeInvoice?.approved_amount != null ? "Approved Amount (after deductions):" : "Approved Invoice Amount:"}
                </span>
                <span className="font-mono font-bold whitespace-nowrap text-sm text-slate-800 dark:text-slate-100">
                  ₹{Number(activeInvoice?.approved_amount ?? activeInvoice?.invoice_amount ?? 0).toLocaleString("en-IN")}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Payment Mode</Label>
                  <Select value={paymentMode} onValueChange={(v: any) => setPaymentMode(v)}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select an option" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="bank_transfer">Bank Transfer / NEFT</SelectItem>
                      <SelectItem value="rtgs">RTGS</SelectItem>
                      <SelectItem value="cheque">Cheque</SelectItem>
                      <SelectItem value="upi">UPI / Online</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>Payment Amount (₹)</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0"
                    value={payAmount}
                    onChange={(e) =>
                      setPayAmount(e.target.value === "" ? "" : Number(e.target.value))
                    }
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label>Bank UTR / Transaction Reference</Label>
                <Input
                  placeholder="e.g. UTR-9876543210"
                  value={externalRef}
                  onChange={(e) => setExternalRef(e.target.value)}
                />
              </div>

              <div className="space-y-1">
                <Label>Payment Remarks / Settlement Note</Label>
                <Textarea
                  rows={2}
                  placeholder="e.g. Full and final settlement against PO-2026-____"
                  value={paymentRemarks}
                  onChange={(e) => setPaymentRemarks(e.target.value)}
                />
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setPayOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={() => setConfirmPayOpen(true)}
                disabled={paying || Number(payAmount) <= 0}
                className="bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full"
              >
                {paying ? "Releasing..." : "Confirm Payment Release"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <ConfirmActionDialog
          open={confirmInvoiceOpen}
          onOpenChange={setConfirmInvoiceOpen}
          title="Confirm Invoice Submission"
          description={`Submit invoice ${invoiceNumber || ""} for ₹${Number(invoiceAmount || 0).toLocaleString("en-IN")} and run Three-Way Match?`}
          confirmLabel="Confirm & Submit"
          loading={submitting}
          onConfirm={async () => {
            setConfirmInvoiceOpen(false);
            await handleSubmitInvoice();
          }}
        />

        <ConfirmActionDialog
          open={confirmPayOpen}
          onOpenChange={setConfirmPayOpen}
          title="Confirm Payment Disbursement"
          description={`Release payment of ₹${Number(payAmount || 0).toLocaleString("en-IN")} for invoice ${activeInvoice?.invoice_number || ""}?`}
          confirmLabel="Release Payment"
          loading={paying}
          onConfirm={async () => {
            setConfirmPayOpen(false);
            await handleRecordPayment();
          }}
        />

        <ConfirmActionDialog
          open={!!invoiceToApprove}
          onOpenChange={(open) => {
            if (!open) setInvoiceToApprove(null);
          }}
          title="Confirm Invoice Approval"
          description={`Approve invoice ${invoiceToApprove?.invoice_number || ""} for ₹${Number(invoiceToApprove?.invoice_amount || 0).toLocaleString("en-IN")}? Once approved, it will be ready for payment release.`}
          confirmLabel="Approve Invoice"
          loading={acting}
          onConfirm={async () => {
            const target = invoiceToApprove;
            setInvoiceToApprove(null);
            if (target) await handleApprove(target);
          }}
        />

        {/* Direct General Ledger (Tally / SAP) Accounting Connector Modal */}
        <GlAccountingModal
          open={glModalOpen}
          onOpenChange={setGlModalOpen}
          invoices={invoices}
          onInvoicesUpdated={loadData}
        />
      </div>
    </Layout>
  );
}
