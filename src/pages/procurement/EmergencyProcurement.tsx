import { useState, useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import Layout from "@/components/Layout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { ConfirmActionDialog } from "@/components/ConfirmActionDialog";
import { ProcurementTimeline } from "@/components/procurement/ProcurementTimeline";
import { buildEmergencySteps } from "@/lib/procurement/lifecycleProgress";
import { Progress } from "@/components/ui/progress";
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
import { useAuth } from "@/lib/auth";
import {
  requestEmergencyProcurement,
  approveEmergency,
  listEmergencyProcurements,
  createEmergencyPo,
  EMERGENCY_CAP_LIMIT,
} from "@/lib/procurement/emergency.functions";
import { BUDGET_CATEGORIES } from "@/lib/procurement/budgetLedger";
import { ITEM_GROUPS } from "@/lib/procurement/itemGroups";
import {
  PlusCircle,
  CheckCircle2,
  XCircle,
  ShieldAlert,
  AlertTriangle,
  Clock,
  Building2,
  Lock,
  Download,
  FileText,
  FileSpreadsheet,
  ShoppingCart,
  Trash2,
} from "lucide-react";
import {
  detectEmergencyAnomalies,
  exportQuarterlyEmergencyAuditReport,
  FISCAL_QUARTERS,
  type FiscalQuarter,
  type EmergencyAnomaly,
} from "@/lib/procurement/emergencyAnomalyDetector";

export default function EmergencyProcurement() {
  const { toast } = useToast();
  const { hasRole, isReadOnly } = useAuth();
  const canAuthorize = hasRole("evp") || hasRole("admin");
  const canOrder = hasRole("procurement_officer") || hasRole("admin");
  const navigate = useNavigate();
  const [data, setData] = useState<any>(null);
  const { pagination, setPage, setPageSize, setTotal } = usePagination(10, 1);
  const [departments, setDepartments] = useState<any[]>([]);
  const [vendors, setVendors] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Request Modal
  const [requestOpen, setRequestOpen] = useState(false);
  const [departmentId, setDepartmentId] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [description, setDescription] = useState("");
  const [estimatedCost, setEstimatedCost] = useState<number | "">(0);
  const [reasonFailed, setReasonFailed] = useState("");
  const [isPostFacto, setIsPostFacto] = useState(false);
  const [quotesCount, setQuotesCount] = useState<number | "">(1);
  const [priceReasonableness, setPriceReasonableness] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Rejection Modal
  const [rejectOpen, setRejectOpen] = useState(false);
  const [activeEp, setActiveEp] = useState<any>(null);
  const [rejectionRemarks, setRejectionRemarks] = useState("");
  const [acting, setActing] = useState(false);

  // Emergency PO Modal (one order per EVP-authorised entry)
  type PoLine = {
    description: string;
    unit: string;
    qty: number | "";
    unit_price: number | "";
    item_group: string;
  };
  const [poEp, setPoEp] = useState<any>(null);
  const [poVendorId, setPoVendorId] = useState("");
  const [poCategory, setPoCategory] = useState("");
  const [poLines, setPoLines] = useState<PoLine[]>([]);
  const [poTaxes, setPoTaxes] = useState<number | "">(0);
  const [poDelivery, setPoDelivery] = useState("");
  const [poPaymentTerms, setPoPaymentTerms] = useState("");
  const [creatingPo, setCreatingPo] = useState(false);
  const [confirmEpPoOpen, setConfirmEpPoOpen] = useState(false);

  // Quarterly Audit & Anomaly Detection State
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [selectedQuarter, setSelectedQuarter] = useState<FiscalQuarter>("Q1 (Apr–Jun)");
  const [auditExportFormat, setAuditExportFormat] = useState<"pdf" | "csv">("pdf");
  const [anomalies, setAnomalies] = useState<EmergencyAnomaly[]>([]);

  const loadData = async () => {
    setLoading(true);
    try {
      const [epRes, deptRes] = await Promise.all([
        (listEmergencyProcurements as any)(),
        supabase.from("departments").select("id, name"),
      ]);

      if (epRes?.ok) {
        setData(epRes);
        setTotal((epRes.emergencyProcurements || []).length);
        const detected = detectEmergencyAnomalies(
          epRes.emergencyProcurements || [],
          deptRes.data || [],
        );
        setAnomalies(detected);
      }
      setDepartments(deptRes.data || []);
      setVendors(epRes?.vendors || []);
    } catch (e: any) {
      toast({ title: "Error loading data", description: e.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const handleExportAudit = () => {
    const list = data?.emergencyProcurements || [];
    exportQuarterlyEmergencyAuditReport({
      quarter: selectedQuarter,
      financialYear: ledger.financial_year || "2026-27",
      records: list,
      ledger,
      departments,
      anomalies,
      format: auditExportFormat,
    });
    setAuditModalOpen(false);
    toast({
      title: "Audit Report Generated",
      description: `Formal quarterly Emergency Procurement audit export (${auditExportFormat.toUpperCase()}) prepared successfully.`,
    });
  };

  useEffect(() => {
    loadData();
  }, []);

  const ledger = data?.ledger || {
    financial_year: "2026-27",
    running_total: 0,
    cap_limit: EMERGENCY_CAP_LIMIT,
  };
  const runningTotal = Number(ledger.running_total || 0);
  const capLimit = Number(ledger.cap_limit || EMERGENCY_CAP_LIMIT);
  const remaining = Math.max(0, capLimit - runningTotal);
  const usagePercent = Math.min(100, Math.round((runningTotal / capLimit) * 100));

  const openPoDialog = (ep: any) => {
    setPoEp(ep);
    setPoVendorId(ep.vendor_id || "");
    setPoCategory("");
    setPoLines([
      {
        description: ep.description || "",
        unit: "",
        qty: 1,
        unit_price: Number(ep.estimated_cost) || "",
        item_group: "not_consumable",
      },
    ]);
    setPoTaxes(0);
    setPoDelivery("");
    setPoPaymentTerms("");
  };
  const updatePoLine = (i: number, patch: Partial<PoLine>) =>
    setPoLines((lines) => lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const poSubtotal = poLines.reduce(
    (s, l) => s + (Number(l.qty) || 0) * (Number(l.unit_price) || 0),
    0,
  );
  const poTotal = poSubtotal + (Number(poTaxes) || 0);
  const poApproved = Number(poEp?.estimated_cost || 0);

  const handleCreatePo = async () => {
    setCreatingPo(true);
    try {
      const res = await (createEmergencyPo as any)({
        data: {
          emergency_id: poEp.id,
          vendor_id: poVendorId,
          category: poCategory,
          lines: poLines.map((l) => ({
            ...l,
            qty: Number(l.qty) || 0,
            unit_price: Number(l.unit_price) || 0,
          })),
          taxes: Number(poTaxes) || 0,
          delivery_timeline: poDelivery.trim() || null,
          payment_terms: poPaymentTerms.trim() || null,
        },
      });
      if (!res?.ok) {
        toast({
          title: "Emergency PO not created",
          description: res?.error,
          variant: "destructive",
        });
        return;
      }
      toast({
        title: "Purchase Order Created",
        description: `${res.po.po_number} is approved on the EVP's authorisation of ${poEp.emergency_number}. Issue it from Purchase Orders to send it to the vendor.`,
      });
      setPoEp(null);
      navigate({ to: "/procurement/orders" });
    } catch (e: any) {
      toast({ title: "Emergency PO not created", description: e.message, variant: "destructive" });
    } finally {
      setCreatingPo(false);
    }
  };

  const handleRequest = async () => {
    const costNum = Number(estimatedCost || 0);
    const quotesNum = quotesCount === "" ? 1 : Math.max(1, Number(quotesCount));

    if (!description.trim() || !reasonFailed.trim() || costNum <= 0) {
      toast({
        title: "Validation Error",
        description: "Please complete all required fields.",
        variant: "destructive",
      });
      return;
    }

    if (costNum > remaining) {
      toast({
        title: "Statutory Cap Exceeded",
        description: `Cost ₹${costNum.toLocaleString("en-IN")} exceeds remaining annual headroom ₹${remaining.toLocaleString("en-IN")}.`,
        variant: "destructive",
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await (requestEmergencyProcurement as any)({
        data: {
          department_id: departmentId || null,
          vendor_id: vendorId || null,
          description,
          estimated_cost: costNum,
          reason_standard_process_failed: reasonFailed,
          is_post_facto: isPostFacto,
          quotations_obtained_count: quotesNum,
          price_reasonableness_note: priceReasonableness || null,
        },
      });

      if (!res.ok) {
        toast({ title: "Request Blocked", description: res.error, variant: "destructive" });
        return;
      }

      toast({
        title: "Emergency Request Submitted",
        description: `Logged in register (${res.emergencyProcurement.emergency_number}). Awaiting EVP authorization.`,
      });
      setRequestOpen(false);
      setDescription("");
      setReasonFailed("");
      setEstimatedCost(0);
      loadData();
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  const handleApprove = async (ep: any) => {
    setActing(true);
    try {
      const res = await (approveEmergency as any)({
        data: {
          emergency_id: ep.id,
          decision: "approved",
        },
      });

      if (!res.ok) {
        toast({ title: "Approval Blocked", description: res.error, variant: "destructive" });
        return;
      }

      toast({
        title: "Emergency Procurement Authorized",
        description: `EVP approval recorded. Annual ledger updated to ₹${Number(res.runningTotal).toLocaleString("en-IN")}.`,
      });
      loadData();
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    } finally {
      setActing(false);
    }
  };

  const handleReject = async () => {
    if (!activeEp || !rejectionRemarks.trim()) return;
    setActing(true);
    try {
      const res = await (approveEmergency as any)({
        data: {
          emergency_id: activeEp.id,
          decision: "rejected",
          rejection_remarks: rejectionRemarks,
        },
      });

      if (!res.ok) {
        toast({ title: "Rejection Failed", description: res.error, variant: "destructive" });
        return;
      }

      toast({ title: "Emergency Request Rejected", description: "Recorded in register." });
      setRejectOpen(false);
      loadData();
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    } finally {
      setActing(false);
    }
  };

  return (
    <Layout>
      <div className="w-full max-w-full space-y-6 pb-12">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
          <div>
            <h1 className="text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              Emergency Procurement Register
            </h1>
            <p className="text-slate-600 dark:text-slate-400 mt-1">
              Hard statutory annual cap of ₹10,00,000, post-facto 48-hour ratification rule, and
              exclusive EVP authorization.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              onClick={() => setAuditModalOpen(true)}
              className="gap-2 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-bold shadow-xs transition-all"
            >
              <Download className="w-4 h-4 text-white" /> Quarterly Audit Report
            </Button>
            <Button
              onClick={() => setRequestOpen(true)}
              className={
                isReadOnly
                  ? "hidden"
                  : "gap-2 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-bold shadow-xs transition-all"
              }
            >
              <PlusCircle className="w-4 h-4" /> Request Emergency Procurement
            </Button>
          </div>
        </div>

        {/* Annual Hard Cap Gauge Banner */}
        <Card className="bg-gradient-to-r from-amber-50/80 via-orange-50/60 to-red-50/40 dark:from-amber-950/40 dark:via-orange-950/40 dark:to-red-950/40 border-amber-300 dark:border-amber-900">
          <CardHeader className="pb-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-amber-600" />
                <CardTitle className="text-lg">
                  Statutory Annual Emergency Ledger — FY {ledger.financial_year}
                </CardTitle>
              </div>
              <Badge
                variant="outline"
                className="font-mono text-xs border-amber-500 text-amber-900 dark:text-amber-200"
              >
                Hard Cap: ₹{capLimit.toLocaleString("en-IN")}
              </Badge>
            </div>
            <CardDescription className="text-xs text-amber-800 dark:text-amber-300">
              Institution-wide aggregate spend ceiling across all departments (Annual Statutory
              Ceiling).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-semibold">
                <span className="text-slate-700 dark:text-slate-300">
                  Used: ₹{runningTotal.toLocaleString("en-IN")} ({usagePercent}%)
                </span>
                <span className="text-emerald-700 dark:text-emerald-400">
                  Remaining Balance: ₹{remaining.toLocaleString("en-IN")}
                </span>
              </div>
              <Progress value={usagePercent} className="h-3 bg-amber-200 dark:bg-amber-950" />
            </div>
          </CardContent>
        </Card>

        {/* Repeat-Pattern Anomaly Alert Box */}
        {anomalies.length > 0 && (
          <Card className="border-2 border-red-400 bg-red-50/70 dark:bg-red-950/30 dark:border-red-900 shadow-sm">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-red-900 dark:text-red-200">
                  <ShieldAlert className="w-5 h-5 text-red-600 shrink-0" />
                  <CardTitle className="text-base font-bold">
                    Repeat-Pattern Anomaly Flagged ({anomalies.length} finding
                    {anomalies.length > 1 ? "s" : ""})
                  </CardTitle>
                </div>
                <Badge variant="destructive" className="text-xs">
                  RFQ/PR Bypass Risk Detected
                </Badge>
              </div>
              <CardDescription className="text-xs text-red-800/90 dark:text-red-300">
                Mandatory audit review: departments repeatedly utilizing emergency procurement for
                identical routine items within 90 days.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 pt-1">
              {anomalies.map((a) => (
                <div
                  key={a.id}
                  className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/60 text-xs space-y-1.5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <span className="font-bold text-slate-900 dark:text-slate-100">
                      {a.departmentName} — Item: {a.itemKeyword} ({a.matchedCount} repeat requests)
                    </span>
                    <span className="font-mono font-bold text-red-600 dark:text-red-400">
                      Total: ₹{a.totalCost.toLocaleString("en-IN")}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-400">{a.details}</p>
                  <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-100 dark:border-slate-800">
                    <span className="text-red-700 dark:text-red-300 font-semibold">
                      Recommendation: {a.recommendedAction}
                    </span>
                    <span className="font-mono text-slate-400">
                      Incidents: {a.incidentNumbers.join(", ")}
                    </span>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {/* Emergency Procurements List */}
        <div className="space-y-4">
          {loading ? (
            <div className="space-y-3 p-4">
              {[...Array(4)].map((_, i) => (
                <Skeleton key={i} className="h-20 w-full rounded-xl" />
              ))}
            </div>
          ) : (data?.emergencyProcurements || []).length === 0 ? (
            <Card className="border-slate-100 shadow-none">
              <div className="flex flex-col items-center justify-center py-14 text-center px-8">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  className="w-14 h-14 mb-4 text-slate-300"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.5}
                    d="M9 17v-2m3 2v-4m3 4v-6M3 21h18M3 10.5L12 3l9 7.5"
                  />
                </svg>
                <p className="text-base font-semibold text-slate-500">No data found</p>
                <p className="text-sm text-slate-400 mt-1">
                  No emergency procurements registered for this financial year.
                </p>
              </div>
            </Card>
          ) : (
            (() => {
              const allItems = data?.emergencyProcurements || [];
              const startIndex = (pagination.page - 1) * pagination.pageSize;
              const paginatedItems = allItems.slice(startIndex, startIndex + pagination.pageSize);
              return (
                <>
                  {paginatedItems.map((ep: any) => {
                    const isPending = ep.evp_approval_status === "pending";
                    const isApproved = ep.evp_approval_status === "approved";

                    return (
                      <Card
                        key={ep.id}
                        className="overflow-hidden border border-slate-200 dark:border-slate-800 hover:border-slate-300"
                      >
                        <CardHeader className="bg-slate-50/50 dark:bg-slate-900/50 pb-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-bold whitespace-nowrap text-base text-slate-900 dark:text-slate-100">
                                  {ep.emergency_number}
                                </span>
                                <Badge
                                  variant={
                                    isApproved ? "default" : isPending ? "secondary" : "destructive"
                                  }
                                >
                                  {ep.evp_approval_status.toUpperCase()}
                                </Badge>
                                {ep.is_post_facto ? (
                                  <Badge
                                    variant="outline"
                                    className="text-xs text-purple-700 border-purple-400"
                                  >
                                    Post-Facto Ratification
                                  </Badge>
                                ) : (
                                  <Badge
                                    variant="outline"
                                    className="text-xs text-amber-700 border-amber-400"
                                  >
                                    Prior Approval
                                  </Badge>
                                )}
                              </div>
                              <p className="text-xs text-slate-500">
                                Dept: {ep.departments?.name || "Central"} • Vendor:{" "}
                                {ep.vendors?.name || "Direct Procurement"}
                              </p>
                            </div>

                            <div className="flex items-center gap-2">
                              {isPending && canAuthorize ? (
                                <>
                                  <Button
                                    size="sm"
                                    onClick={() => handleApprove(ep)}
                                    disabled={acting}
                                    className="gap-1 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-semibold"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" /> EVP Authorize
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="destructive"
                                    onClick={() => {
                                      setActiveEp(ep);
                                      setRejectOpen(true);
                                    }}
                                    disabled={acting}
                                    className="gap-1"
                                  >
                                    <XCircle className="w-3.5 h-3.5" /> Reject
                                  </Button>
                                </>
                              ) : isPending ? (
                                <Badge
                                  variant="outline"
                                  className="text-amber-600 border-amber-300 bg-amber-50 dark:bg-amber-950/40 text-xs"
                                >
                                  Awaiting EVP Authorization
                                </Badge>
                              ) : isApproved && ep.purchase_requisitions?.purchase_orders?.[0] ? (
                                <Badge
                                  variant="outline"
                                  className="gap-1 text-xs text-emerald-700 border-emerald-300 bg-emerald-50 dark:text-emerald-300 dark:border-emerald-800 dark:bg-emerald-950/40"
                                >
                                  <ShoppingCart className="w-3 h-3" />
                                  {ep.purchase_requisitions.purchase_orders[0].po_number} ·{" "}
                                  {ep.purchase_requisitions.purchase_orders[0].status}
                                </Badge>
                              ) : isApproved && !ep.pr_id && canOrder ? (
                                <Button
                                  size="sm"
                                  onClick={() => openPoDialog(ep)}
                                  className="gap-1"
                                >
                                  <ShoppingCart className="w-3.5 h-3.5" /> Create Emergency PO
                                </Button>
                              ) : isApproved && !ep.pr_id ? (
                                <Badge
                                  variant="outline"
                                  className="text-xs text-slate-600 border-slate-300 dark:text-slate-300 dark:border-slate-700"
                                >
                                  Awaiting emergency PO
                                </Badge>
                              ) : null}
                            </div>
                          </div>
                        </CardHeader>
                        <CardContent className="pt-4 text-sm space-y-3">
                          <ProcurementTimeline steps={buildEmergencySteps(ep)} compact />
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 dark:bg-slate-950 p-3 rounded-lg text-xs">
                            <div>
                              <span className="text-slate-500 block">Estimated Cost</span>
                              <span className="font-mono font-bold whitespace-nowrap text-slate-900 dark:text-white">
                                ₹{Number(ep.estimated_cost || 0).toLocaleString("en-IN")}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 block">Quotes Received</span>
                              <span className="font-semibold text-slate-800 dark:text-slate-200">
                                {ep.quotations_obtained_count ?? 0}{" "}
                                {Number(ep.quotations_obtained_count) === 1 ? "quote" : "quotes"}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 block">Requested At</span>
                              <span className="text-slate-600 dark:text-slate-400">
                                {new Date(ep.created_at).toLocaleString("en-IN")}
                              </span>
                            </div>
                          </div>

                          <div className="text-xs space-y-1.5">
                            <div>
                              <span className="font-semibold text-slate-700 dark:text-slate-300">
                                Justification:{" "}
                              </span>
                              {ep.description}
                            </div>
                            <div className="p-2 bg-amber-50/60 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded text-amber-900 dark:text-amber-200">
                              <span className="font-semibold">
                                Failure of Standard Process Justification:{" "}
                              </span>
                              {ep.reason_standard_process_failed}
                            </div>
                            {ep.price_reasonableness_note && (
                              <div>
                                <span className="font-semibold text-slate-700 dark:text-slate-300">
                                  Price Reasonableness:{" "}
                                </span>
                                {ep.price_reasonableness_note}
                              </div>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}

                  <PaginationControls
                    currentPage={pagination.page}
                    totalPages={pagination.totalPages}
                    pageSize={pagination.pageSize}
                    totalItems={pagination.total}
                    currentItemsCount={paginatedItems.length}
                    onPageChange={setPage}
                    onPageSizeChange={setPageSize}
                  />
                </>
              );
            })()
          )}
        </div>

        {/* Modal: Request Emergency Procurement */}
        <Dialog open={requestOpen} onOpenChange={setRequestOpen}>
          <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Request Emergency Procurement</DialogTitle>
              <DialogDescription>
                Initiate urgent purchase subject to the ₹10,00,000 annual statutory cap and EVP
                authorization.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Department</Label>
                  <Select value={departmentId} onValueChange={setDepartmentId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select Department..." />
                    </SelectTrigger>
                    <SelectContent>
                      {departments.map((d) => (
                        <SelectItem key={d.id} value={d.id}>
                          {d.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label>Vendor (If selected)</Label>
                  <Select value={vendorId} onValueChange={setVendorId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select Vendor..." />
                    </SelectTrigger>
                    <SelectContent>
                      {vendors.map((v) => (
                        <SelectItem key={v.id} value={v.id}>
                          {v.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1">
                <Label>Procurement Description & Urgency</Label>
                <Textarea
                  placeholder="Detail items, equipment breakdown, safety hazard..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={2}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Estimated Cost (₹)</Label>
                  <Input
                    type="number"
                    min="0"
                    placeholder="0"
                    value={estimatedCost}
                    onChange={(e) =>
                      setEstimatedCost(e.target.value === "" ? "" : Number(e.target.value))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label>Quotes Obtained Count</Label>
                  <Input
                    type="number"
                    min="1"
                    placeholder="1"
                    value={quotesCount}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "") {
                        setQuotesCount("");
                      } else {
                        const n = parseInt(val, 10);
                        setQuotesCount(isNaN(n) ? "" : n);
                      }
                    }}
                  />
                </div>
              </div>

              {/* Cap Warning */}
              {Number(estimatedCost) > remaining && (
                <div className="p-2.5 bg-red-50 dark:bg-red-950/40 border border-red-300 rounded text-xs text-red-900 dark:text-red-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>
                    HARD BLOCK: Cost ₹{Number(estimatedCost).toLocaleString("en-IN")} exceeds
                    remaining annual cap ₹{remaining.toLocaleString("en-IN")}.
                  </span>
                </div>
              )}

              <div className="space-y-1">
                <Label>Reason Standard Procurement Process Failed (Mandatory)</Label>
                <Textarea
                  placeholder="Explain operational crisis, imminent downtime, or student impact preventing 3-quote RFQ..."
                  value={reasonFailed}
                  onChange={(e) => setReasonFailed(e.target.value)}
                  rows={3}
                />
              </div>

              <div className="space-y-1">
                <Label>Price Reasonableness Note</Label>
                <Input
                  placeholder="OEM catalogue price comparison, benchmark rate..."
                  value={priceReasonableness}
                  onChange={(e) => setPriceReasonableness(e.target.value)}
                />
              </div>

              <div className="flex items-center space-x-2 pt-1">
                <Checkbox
                  id="post-facto"
                  checked={isPostFacto}
                  onCheckedChange={(c) => setIsPostFacto(!!c)}
                />
                <Label htmlFor="post-facto" className="text-xs cursor-pointer">
                  Post-Facto Ratification (Work already initiated due to critical
                  life/safety/crisis)
                </Label>
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setRequestOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={handleRequest}
                disabled={
                  submitting ||
                  Number(estimatedCost) <= 0 ||
                  Number(estimatedCost) > remaining ||
                  !reasonFailed.trim()
                }
                className="bg-amber-600 hover:bg-amber-700 text-white"
              >
                {submitting ? "Registering..." : "Register Emergency Request"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Modal: Reject Emergency */}
        <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Reject Emergency Request</DialogTitle>
              <DialogDescription>
                Record EVP observations and mandate standard RFQ procurement.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 py-2">
              <Label>Rejection Observations</Label>
              <Textarea
                placeholder="State why emergency criteria was not met..."
                value={rejectionRemarks}
                onChange={(e) => setRejectionRemarks(e.target.value)}
                rows={3}
              />
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setRejectOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={handleReject}
                disabled={acting || !rejectionRemarks.trim()}
              >
                {acting ? "Rejecting..." : "Reject Emergency Request"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Modal: Emergency PO */}
        <Dialog open={!!poEp} onOpenChange={(open) => !open && setPoEp(null)}>
          <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <ShoppingCart className="w-5 h-5" /> Emergency Purchase Order ·{" "}
                {poEp?.emergency_number}
              </DialogTitle>
              <DialogDescription>
                Approved on the EVP's authorisation. Not charged to the department budget or the
                monthly limits. One order per emergency, up to the approved ₹
                {poApproved.toLocaleString("en-IN")}.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Vendor (empanelled)</Label>
                  <Select value={poVendorId} onValueChange={setPoVendorId}>
                    <SelectTrigger className="text-xs">
                      <SelectValue placeholder="Choose the vendor" />
                    </SelectTrigger>
                    <SelectContent>
                      {vendors.map((v) => (
                        <SelectItem key={v.id} value={v.id}>
                          {v.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Category</Label>
                  <Select value={poCategory} onValueChange={setPoCategory}>
                    <SelectTrigger className="text-xs">
                      <SelectValue placeholder="Choose the category" />
                    </SelectTrigger>
                    <SelectContent>
                      {BUDGET_CATEGORIES.map((c) => (
                        <SelectItem key={c.value} value={c.value}>
                          {c.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-xs font-semibold">Items</Label>
                {poLines.map((l, i) => (
                  <div
                    key={i}
                    className="grid grid-cols-12 gap-2 items-center rounded-lg border border-slate-200 dark:border-slate-800 p-2"
                  >
                    <Input
                      className="col-span-12 sm:col-span-5 text-xs"
                      placeholder="Description"
                      value={l.description}
                      onChange={(e) => updatePoLine(i, { description: e.target.value })}
                    />
                    <Input
                      className="col-span-3 sm:col-span-2 text-xs"
                      placeholder="Unit"
                      value={l.unit}
                      onChange={(e) => updatePoLine(i, { unit: e.target.value })}
                    />
                    <Input
                      className="col-span-3 sm:col-span-2 text-xs"
                      type="number"
                      min={0}
                      placeholder="Qty"
                      value={l.qty}
                      onChange={(e) =>
                        updatePoLine(i, {
                          qty: e.target.value === "" ? "" : Number(e.target.value),
                        })
                      }
                    />
                    <Input
                      className="col-span-5 sm:col-span-2 text-xs"
                      type="number"
                      min={0}
                      placeholder="Unit price ₹"
                      value={l.unit_price}
                      onChange={(e) =>
                        updatePoLine(i, {
                          unit_price: e.target.value === "" ? "" : Number(e.target.value),
                        })
                      }
                    />
                    <Button
                      variant="destructive"
                      size="icon"
                      className="col-span-1 h-8 w-8"
                      disabled={poLines.length === 1}
                      onClick={() => setPoLines((lines) => lines.filter((_, j) => j !== i))}
                      aria-label="Remove item"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                    <div className="col-span-12">
                      <Select
                        value={l.item_group}
                        onValueChange={(v) => updatePoLine(i, { item_group: v })}
                      >
                        <SelectTrigger className="text-xs h-8">
                          <SelectValue placeholder="Item group" />
                        </SelectTrigger>
                        <SelectContent>
                          {ITEM_GROUPS.map((g) => (
                            <SelectItem key={g.id} value={g.id}>
                              {g.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                ))}
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1 text-xs"
                  onClick={() =>
                    setPoLines((lines) => [
                      ...lines,
                      {
                        description: "",
                        unit: "",
                        qty: 1,
                        unit_price: "",
                        item_group: "not_consumable",
                      },
                    ])
                  }
                >
                  <PlusCircle className="w-3.5 h-3.5" /> Add item
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Taxes ₹</Label>
                  <Input
                    type="number"
                    min={0}
                    className="text-xs"
                    value={poTaxes}
                    onChange={(e) =>
                      setPoTaxes(e.target.value === "" ? "" : Number(e.target.value))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Delivery</Label>
                  <Input
                    className="text-xs"
                    placeholder="e.g. Within 24 hours"
                    value={poDelivery}
                    onChange={(e) => setPoDelivery(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Payment terms</Label>
                  <Input
                    className="text-xs"
                    placeholder="e.g. 15 days after delivery"
                    value={poPaymentTerms}
                    onChange={(e) => setPoPaymentTerms(e.target.value)}
                  />
                </div>
              </div>

              <div
                className={`p-3 rounded-lg text-xs flex justify-between ${
                  poTotal > poApproved + 1
                    ? "bg-red-50 text-red-800 dark:bg-red-950/30 dark:text-red-300"
                    : "bg-slate-50 text-slate-700 dark:bg-slate-900 dark:text-slate-300"
                }`}
              >
                <span>
                  Order total{" "}
                  <strong className="font-mono">₹{poTotal.toLocaleString("en-IN")}</strong>
                </span>
                <span>
                  {poTotal > poApproved + 1
                    ? `₹${(poTotal - poApproved).toLocaleString("en-IN")} over the EVP's approval`
                    : `₹${Math.max(0, poApproved - poTotal).toLocaleString("en-IN")} of the approval unused`}
                </span>
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setPoEp(null)}>
                Cancel
              </Button>
              <Button
                onClick={() => setConfirmEpPoOpen(true)}
                disabled={
                  creatingPo ||
                  !poVendorId ||
                  !poCategory ||
                  !(poTotal > 0) ||
                  poTotal > poApproved + 1
                }
              >
                {creatingPo ? "Creating..." : "Create Purchase Order"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <ConfirmActionDialog
          open={confirmEpPoOpen}
          onOpenChange={setConfirmEpPoOpen}
          title="Confirm Emergency Purchase Order"
          description={`Create an approved Emergency PO for ₹${Number(poTotal || 0).toLocaleString("en-IN")}?`}
          confirmLabel="Confirm & Create PO"
          loading={creatingPo}
          onConfirm={async () => {
            setConfirmEpPoOpen(false);
            await handleCreatePo();
          }}
        />

        {/* Modal: Quarterly Emergency Audit Report */}
        <Dialog open={auditModalOpen} onOpenChange={setAuditModalOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-amber-600" /> Quarterly Emergency Register
                Audit Report
              </DialogTitle>
              <DialogDescription>
                Formal quarterly reporting to Director of Admin & Finance, Procurement Committee,
                and EVP.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Audit Quarter</Label>
                <Select value={selectedQuarter} onValueChange={(v: any) => setSelectedQuarter(v)}>
                  <SelectTrigger className="text-xs">
                    <SelectValue placeholder="Select an option" />
                  </SelectTrigger>
                  <SelectContent>
                    {FISCAL_QUARTERS.map((q) => (
                      <SelectItem key={q.name} value={q.name}>
                        {q.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Export Document Format</Label>
                <Select
                  value={auditExportFormat}
                  onValueChange={(v: any) => setAuditExportFormat(v)}
                >
                  <SelectTrigger className="text-xs">
                    <SelectValue placeholder="Select an option" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="pdf">
                      Official PDF Audit Register (Signed Columns)
                    </SelectItem>
                    <SelectItem value="csv">Excel Spreadsheet (CSV Data)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="p-3 rounded-lg bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 text-xs space-y-1">
                <span className="font-semibold text-amber-900 dark:text-amber-200">
                  Statutory Governance Audit Inclusions:
                </span>
                <ul className="list-disc list-inside text-[11px] text-amber-800 dark:text-amber-300 space-y-0.5">
                  <li>Full 48-hour post-facto ratification verification register</li>
                  <li>Statutory ₹10,00,000 annual hard cap consumption ledger</li>
                  <li>Repeat pattern anomaly detection findings</li>
                  <li>Official 3-tier signature authority verification block</li>
                </ul>
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setAuditModalOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={handleExportAudit}
                className="bg-[#0B1437] hover:bg-[#111f54] text-white gap-1.5 rounded-full font-bold"
              >
                <Download className="w-3.5 h-3.5" /> Download {auditExportFormat.toUpperCase()}{" "}
                Report
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Layout>
  );
}
