import { useState, useEffect } from "react";
import { FilterSelect, statusFilterOptions, applyFilter } from "@/components/FilterSelect";
import Layout from "@/components/Layout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  extractSpecialCaseJustification,
  isSpecialCaseRfq,
} from "@/lib/procurement/specialCase";
import { ProcurementTimeline } from "@/components/procurement/ProcurementTimeline";
import { buildCsSteps } from "@/lib/procurement/lifecycleProgress";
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
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { usePagination } from "@/hooks/use-pagination";
import { PaginationControls } from "@/components/PaginationControls";
import { supabase } from "@/integrations/supabase/client";
import {
  prepareComparativeStatement,
  approveCs,
  rejectCs,
  listComparativeStatements,
} from "@/lib/procurement/cs.functions";
import { listRfqs } from "@/lib/procurement/rfq.functions";
import {
  Scale,
  PlusCircle,
  CheckCircle,
  XCircle,
  AlertCircle,
  ShieldCheck,
  RefreshCw,
  Trophy,
  FileEdit,
  ArrowRight,
  Clock,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { RateBenchmarkingWidget } from "@/components/procurement/RateBenchmarkingWidget";

export default function ComparativeStatements() {
  const { toast } = useToast();
  const auth = useAuth();
  const [csList, setCsList] = useState<any[]>([]);
  const { pagination, setPage, setPageSize, setTotal } = usePagination(10, 1);
  const [rfqList, setRfqList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [csFilter, setCsFilter] = useState("active");

  // Prepare CS Modal
  const [prepOpen, setPrepOpen] = useState(false);
  const [csToApprove, setCsToApprove] = useState<any | null>(null);
  const [selectedRfqId, setSelectedRfqId] = useState("");
  const [selectedRfq, setSelectedRfq] = useState<any>(null);
  const [vendorQuotes, setVendorQuotes] = useState<any[]>([]);
  const [recommendedVendorId, setRecommendedVendorId] = useState("");
  const [isLowestPrice, setIsLowestPrice] = useState(true);
  const [nonLowestRationale, setNonLowestRationale] = useState("");
  const [negotiationNotes, setNegotiationNotes] = useState("");
  const [priceReasonableness, setPriceReasonableness] = useState("");
  const [specialCase, setSpecialCase] = useState(false);
  const [specialCaseJustification, setSpecialCaseJustification] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Approval/Rejection Modals
  const [activeCs, setActiveCs] = useState<any>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectionRemarks, setRejectionRemarks] = useState("");
  const [acting, setActing] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [csRes, rfqRes] = await Promise.all([
        (listComparativeStatements as any)(),
        (listRfqs as any)(),
      ]);

      if (csRes?.ok) {
        const list = csRes.comparativeStatements || [];
        setCsList(list);
        setTotal(list.length);
      }
      if (rfqRes?.ok) setRfqList(rfqRes.rfqs || []);
    } catch (e: any) {
      toast({ title: "Error loading data", description: e.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // When RFQ selection changes in Prepare modal
  useEffect(() => {
    if (!selectedRfqId) {
      setSelectedRfq(null);
      setVendorQuotes([]);
      return;
    }
    const found = rfqList.find((r) => r.id === selectedRfqId);
    setSelectedRfq(found || null);

    if (found && found.quotation_lines) {
      // Group quote lines by vendor
      const map = new Map<string, any>();
      for (const line of found.quotation_lines) {
        if (!map.has(line.vendor_id)) {
          const vObj =
            found.rfq_vendors?.find((rv: any) => rv.vendor_id === line.vendor_id)?.vendors ||
            line.vendors;
          map.set(line.vendor_id, {
            vendor_id: line.vendor_id,
            vendor_name: vObj?.name || line.vendors?.name || "Vendor",
            total_quoted: 0,
            delivery_days: line.delivery_days || 7,
            warranty_months: line.warranty_months || 12,
            meets_tech_spec: true,
            technical_remarks: line.technical_remarks || "",
            lines: [],
          });
        }
        const vEntry = map.get(line.vendor_id);
        vEntry.total_quoted += Number(line.total_price || 0);
        if (line.meets_technical_spec === false) {
          vEntry.meets_tech_spec = false;
        }
        if (line.delivery_days) {
          vEntry.delivery_days = Math.max(vEntry.delivery_days, Number(line.delivery_days));
        }
        if (line.technical_remarks && !vEntry.technical_remarks) {
          vEntry.technical_remarks = line.technical_remarks;
        }
        vEntry.lines.push(line);
      }

      const list = Array.from(map.values()).sort((a, b) => a.total_quoted - b.total_quoted);
      setVendorQuotes(list);

      if (list.length > 0) {
        const lowestCompliant = list.find((v) => v.meets_tech_spec);
        if (lowestCompliant) {
          setRecommendedVendorId(lowestCompliant.vendor_id);
          setIsLowestPrice(true);
        }
      }
    }
  }, [selectedRfqId, rfqList]);

  // Check if recommended vendor is lowest
  useEffect(() => {
    if (vendorQuotes.length > 0 && recommendedVendorId) {
      const lowestCompliant = vendorQuotes.find((v) => v.meets_tech_spec);
      const isLow = lowestCompliant?.vendor_id === recommendedVendorId;
      setIsLowestPrice(isLow);
    }
  }, [recommendedVendorId, vendorQuotes]);

  const handlePrepareCs = async () => {
    if (!selectedRfqId || !recommendedVendorId) {
      toast({
        title: "Validation Error",
        description: "Please select an RFQ and recommended vendor.",
        variant: "destructive",
      });
      return;
    }

    if (!isLowestPrice && (!nonLowestRationale || !nonLowestRationale.trim())) {
      toast({
        title: "Non-Lowest Price Rationale Required",
        description:
          "You must provide a justification when recommending a vendor other than the lowest quote.",
        variant: "destructive",
      });
      return;
    }

    setSubmitting(true);
    try {
      const lineScores = vendorQuotes.map((vq, idx) => ({
        vendor_id: vq.vendor_id,
        quoted_total: vq.total_quoted,
        price_score: Math.max(0, 100 - idx * 10),
        technical_score: vq.meets_tech_spec ? 100 : 40,
        delivery_score: 90,
        warranty_score: 90,
        total_score: vq.meets_tech_spec ? 95 : 50,
        rank: idx + 1,
        notes: vq.meets_tech_spec ? "Technically compliant" : "Failed technical spec",
      }));

      const res = await (prepareComparativeStatement as any)({
        data: {
          rfq_id: selectedRfqId,
          recommended_vendor_id: recommendedVendorId,
          is_lowest_price: isLowestPrice,
          non_lowest_rationale: nonLowestRationale || null,
          negotiation_notes: negotiationNotes || null,
          price_reasonableness_notes: priceReasonableness || null,
          line_scores: lineScores,
          special_case: specialCase,
          special_case_justification: specialCase ? specialCaseJustification.trim() : null,
        },
      });

      if (!res.ok) {
        toast({ title: "Failed to submit CS", description: res.error, variant: "destructive" });
        return;
      }

      toast({
        title: "Comparative Statement Prepared",
        description: `Routed to ${res.routing?.role?.toUpperCase()} for authority review.`,
      });
      setPrepOpen(false);
      loadData();
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproveCs = (cs: any) => {
    setCsToApprove(cs);
  };

  const executeApproveCs = async () => {
    if (!csToApprove) return;
    const cs = csToApprove;
    setCsToApprove(null);
    setActing(true);
    try {
      const res = await (approveCs as any)({
        data: { cs_id: cs.id },
      });
      if (!res.ok) {
        toast({ title: "Approval Failed", description: res.error, variant: "destructive" });
        return;
      }
      toast({
        title: "CS Approved",
        description: `Comparative Statement ${cs.cs_number} approved.`,
      });
      loadData();
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    } finally {
      setActing(false);
    }
  };

  const handleRejectCs = async () => {
    if (!activeCs || !rejectionRemarks.trim()) {
      toast({
        title: "Remarks Required",
        description: "Please enter rejection remarks.",
        variant: "destructive",
      });
      return;
    }
    setActing(true);
    try {
      const res = await (rejectCs as any)({
        data: {
          cs_id: activeCs.id,
          rejection_remarks: rejectionRemarks,
        },
      });
      if (!res.ok) {
        toast({ title: "Rejection Failed", description: res.error, variant: "destructive" });
        return;
      }
      toast({ title: "CS Rejected", description: "Sent back to procurement." });
      setRejectOpen(false);
      setRejectionRemarks("");
      loadData();
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    } finally {
      setActing(false);
    }
  };

  const csFilterOptions = statusFilterOptions(csList, (c: any) => c.status, ["approved", "rejected"]);

  return (
    <Layout>
      <div className="w-full max-w-full space-y-6 pb-12">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
          <div>
            <h1 className="text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              Comparative Statements & Evaluation
            </h1>
            <p className="text-slate-600 dark:text-slate-400 mt-1">
              Multi-vendor technical/commercial comparison, mandatory non-lowest rationale gate, and
              authority matrix approval routing.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {(auth.hasRole("admin") ||
              auth.hasRole("procurement_officer") ||
              auth.hasRole("procurement_executive")) && (
              <Button
                onClick={() => {
                  setPrepOpen(true);
                  loadData();
                }}
                className="gap-2 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-bold shadow-xs transition-all"
              >
                <PlusCircle className="w-4 h-4" /> Prepare CS
              </Button>
            )}
          </div>
        </div>

        {/* Status filter */}
        <FilterSelect
          value={csFilter}
          onChange={(v) => {
            setCsFilter(v);
            setPage(1);
          }}
          options={csFilterOptions}
          title="Filter comparative statements"
        />

        {/* CS List */}
        <div className="space-y-4">
          {loading ? (
            <div className="space-y-3 p-4">{[...Array(3)].map((_, i) => (<Skeleton key={i} className="h-20 w-full rounded-xl" />))}</div>
          ) : csList.length === 0 ? (
            <Card className="border-slate-100 shadow-none">
              <div className="flex flex-col items-center justify-center py-14 text-center px-8">
                <svg xmlns="http://www.w3.org/2000/svg" className="w-14 h-14 mb-4 text-slate-300" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 17v-2m3 2v-4m3 4v-6M3 21h18M3 10.5L12 3l9 7.5" /></svg>
                <p className="text-base font-semibold text-slate-500">No data found</p>
                <p className="text-sm text-slate-400 mt-1">No Comparative Statements evaluated yet. Prepare one from an RFQ with quotation
                responses.</p>
              </div>
            </Card>
          ) : (
            (() => {
              const filteredCsList = applyFilter(csList, csFilterOptions, csFilter);
              if (filteredCsList.length === 0)
                return (
                  <Card className="border-slate-100 shadow-none">
                <div className="flex flex-col items-center justify-center py-12 text-center px-8">
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-10 h-10 mb-3 text-slate-300" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z" /></svg>
                  <p className="text-sm font-semibold text-slate-500">No results match this filter</p>
                  <p className="text-xs text-slate-400 mt-1">No comparative statements match this filter. Choose History or All to see others.</p>
                </div>
              </Card>
                );
              const startIndex = (pagination.page - 1) * pagination.pageSize;
              const paginatedCsList = filteredCsList.slice(
                startIndex,
                startIndex + pagination.pageSize,
              );
              return (
                <>
                  {paginatedCsList.map((cs) => {
                    const pr = cs.rfqs?.purchase_requisitions;
                    const isPending = cs.status === "submitted";

                    return (
                      <Card
                        key={cs.id}
                        className="overflow-hidden border border-slate-200 dark:border-slate-800 hover:border-slate-300"
                      >
                        <CardHeader className="bg-slate-50/50 dark:bg-slate-900/50 pb-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-bold whitespace-nowrap text-base text-slate-900 dark:text-slate-100">
                                  {cs.cs_number || "CS-PENDING"}
                                </span>
                                <Badge
                                  variant={
                                    cs.status === "approved"
                                      ? "default"
                                      : cs.status === "rejected"
                                        ? "destructive"
                                        : "secondary"
                                  }
                                >
                                  {cs.status.toUpperCase()}
                                </Badge>
                                {cs.is_lowest_price ? (
                                  <Badge
                                    variant="outline"
                                    className="text-emerald-700 dark:text-emerald-400 border-emerald-500 gap-1 text-xs"
                                  >
                                    <CheckCircle className="w-3 h-3" /> L1 Lowest Price
                                  </Badge>
                                ) : (
                                  <Badge
                                    variant="outline"
                                    className="text-amber-700 dark:text-amber-400 border-amber-500 gap-1 text-xs"
                                  >
                                    <AlertCircle className="w-3 h-3" /> Non-Lowest (Rationale Provided)
                                  </Badge>
                                )}
                                {isSpecialCaseRfq(cs.rfqs) && (
                                  <Badge className="text-xs bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-100 dark:bg-amber-950 dark:text-amber-300">
                                    Special Case (&lt;3 Quotes)
                                  </Badge>
                                )}
                              </div>
                              <p className="text-xs text-slate-500">
                                RFQ:{" "}
                                <span className="font-medium text-slate-700 dark:text-slate-300">
                                  {cs.rfqs?.rfq_number}
                                </span>{" "}
                                • PR: {pr?.pr_number} • Category: {pr?.category}
                              </p>
                            </div>

                            <div className="flex items-center gap-2">
                              {isPending &&
                                (auth.hasRole("admin") ||
                                (cs.current_approver_role && auth.hasRole(cs.current_approver_role)) ? (
                                  <>
                                    <Button
                                      size="sm"
                                      onClick={() => handleApproveCs(cs)}
                                      disabled={acting}
                                      className="gap-1 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-semibold"
                                    >
                                      <CheckCircle className="w-3.5 h-3.5" /> Approve CS
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="destructive"
                                      onClick={() => {
                                        setActiveCs(cs);
                                        setRejectOpen(true);
                                      }}
                                      disabled={acting}
                                      className="gap-1"
                                    >
                                      <XCircle className="w-3.5 h-3.5" /> Reject
                                    </Button>
                                  </>
                                ) : (
                                  <Badge
                                    variant="outline"
                                    className="text-xs bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-300 gap-1 py-1"
                                  >
                                    <Clock className="w-3.5 h-3.5" />
                                    Awaiting {cs.current_approver_role?.toUpperCase()} Approval
                                  </Badge>
                                ))}
                            </div>
                          </div>
                        </CardHeader>
                        <CardContent className="pt-4 text-sm space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 dark:bg-slate-950 p-3 rounded-lg text-xs">
                            <div>
                              <span className="text-slate-500 block">Recommended Vendor</span>
                              <span className="font-semibold text-slate-800 dark:text-slate-200">
                                {cs.vendors?.name || "Selected Vendor"}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 block">Recommended Amount</span>
                              <span className="font-mono font-bold whitespace-nowrap text-slate-900 dark:text-white">
                                ₹{Number(cs.recommended_total || 0).toLocaleString("en-IN")}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 block">Authority Routing</span>
                              <Badge
                                variant="outline"
                                className="font-semibold bg-purple-50 text-purple-700 border-purple-300 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800"
                              >
                                {cs.current_approver_role?.toUpperCase()}
                              </Badge>
                            </div>
                          </div>

                          {/* Non-lowest justification notice if applicable */}
                          {!cs.is_lowest_price && cs.non_lowest_rationale && (
                            <div className="p-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-900 rounded-lg text-xs text-amber-900 dark:text-amber-200">
                              <span className="font-semibold">Non-Lowest Rationale: </span>
                              {cs.non_lowest_rationale}
                            </div>
                          )}
                          {extractSpecialCaseJustification(cs.rfqs?.notes) && (
                            <div className="p-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-900 rounded-lg text-xs text-amber-900 dark:text-amber-200">
                              <span className="font-semibold">Special Case Justification: </span>
                              {extractSpecialCaseJustification(cs.rfqs?.notes)}
                            </div>
                          )}

                          <ProcurementTimeline steps={buildCsSteps(cs)} compact />

                          {/* Line items table */}
                          {cs.comparative_statement_lines &&
                            cs.comparative_statement_lines.length > 0 && (
                              <div className="overflow-x-auto border rounded-lg">
                                <table className="w-full text-xs text-left">
                                  <thead className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                    <tr>
                                      <th className="p-2">Vendor</th>
                                      <th className="p-2 text-right">Quoted Value</th>
                                      <th className="p-2 text-right">Negotiated Value</th>
                                      <th className="p-2 text-center">Tech Spec</th>
                                      <th className="p-2 text-center">Total Score</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y">
                                    {cs.comparative_statement_lines.map((ls: any) => (
                                      <tr
                                        key={ls.id}
                                        className={
                                          ls.vendor_id === cs.recommended_vendor_id
                                            ? "bg-emerald-50/50 dark:bg-emerald-950/20 font-medium"
                                            : ""
                                        }
                                      >
                                        <td className="p-2">
                                          {ls.vendors?.name || "Vendor"}
                                          {ls.vendor_id === cs.recommended_vendor_id && (
                                            <Badge className="ml-2 text-[10px] bg-emerald-600 text-white">
                                              Recommended
                                            </Badge>
                                          )}
                                        </td>
                                        <td className="p-2 text-right font-mono">
                                          ₹{Number(ls.quoted_total || 0).toLocaleString("en-IN")}
                                        </td>
                                        <td className="p-2 text-right font-mono font-semibold">
                                          ₹
                                          {Number(
                                            ls.final_negotiated_total || ls.quoted_total || 0,
                                          ).toLocaleString("en-IN")}
                                        </td>
                                        <td className="p-2 text-center">
                                          {ls.meets_technical_specs ? (
                                            <Badge
                                              variant="outline"
                                              className="text-emerald-600 border-emerald-500 text-[10px]"
                                            >
                                              YES
                                            </Badge>
                                          ) : (
                                            <Badge
                                              variant="outline"
                                              className="text-red-600 border-red-500 text-[10px]"
                                            >
                                              NO
                                            </Badge>
                                          )}
                                        </td>
                                        <td className="p-2 text-center font-semibold">
                                          {ls.total_score || "-"}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                        </CardContent>
                      </Card>
                    );
                  })}

                  <PaginationControls
                    currentPage={pagination.page}
                    totalPages={Math.max(1, Math.ceil(filteredCsList.length / pagination.pageSize))}
                    pageSize={pagination.pageSize}
                    totalItems={filteredCsList.length}
                    currentItemsCount={paginatedCsList.length}
                    onPageChange={setPage}
                    onPageSizeChange={setPageSize}
                  />
                </>
              );
            })()
          )}
        </div>

        {/* Modal: Prepare Comparative Statement */}
        <Dialog open={prepOpen} onOpenChange={setPrepOpen}>
          <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Prepare Comparative Statement</DialogTitle>
              <DialogDescription>
                Compare vendor quotations, evaluate technical compliance, and formulate
                recommendation.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label>Select RFQ</Label>
                <Select value={selectedRfqId} onValueChange={setSelectedRfqId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select RFQ with responses..." />
                  </SelectTrigger>
                  <SelectContent>
                    {(() => {
                      const eligibleRfqs = rfqList.filter(
                        (r) =>
                          r.status === "sent" &&
                          r.purpose !== "rate_contract" && // rate RFQs become a rate contract, not a CS
                          !csList.some((c: any) => c.rfq_id === r.id && c.status !== "rejected"),
                      );

                      if (eligibleRfqs.length === 0) {
                        return (
                          <SelectItem value="_no_rfq" disabled className="text-muted-foreground text-xs italic py-2">
                            No RFQs with responses found
                          </SelectItem>
                        );
                      }

                      return eligibleRfqs.map((r) => {
                        const pr = r.purchase_requisitions;
                        const items =
                          pr?.pr_line_items?.map((it: any) => it.description).filter(Boolean).join(", ") ||
                          pr?.scope ||
                          pr?.pr_number;
                        const quotesCount = new Set(
                          (r.quotation_lines || []).map((q: any) => q.vendor_id).filter(Boolean),
                        ).size;
                        const minReq = r.required_min_quotations || 3;
                        const ready = quotesCount >= minReq;
                        return (
                          <SelectItem key={r.id} value={r.id}>
                            {r.rfq_number} — {items} ({quotesCount} quote{quotesCount === 1 ? "" : "s"}
                            {ready ? " · Ready" : ` · Min ${minReq} needed`})
                          </SelectItem>
                        );
                      });
                    })()}
                  </SelectContent>
                </Select>
              </div>

              {selectedRfq && vendorQuotes.length < (selectedRfq.required_min_quotations || 3) && (
                <div className="p-3 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 rounded-lg text-xs text-amber-800 dark:text-amber-200 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
                    <span>
                      This RFQ has received <strong>{vendorQuotes.length}</strong> quotation(s). The
                      SOP requires at least{" "}
                      <strong>{selectedRfq.required_min_quotations || 3}</strong> vendor quotations
                      before a Comparative Statement can be prepared.
                    </span>
                  </div>
                  {vendorQuotes.length >= 1 && (
                    <div className="pt-2 border-t border-amber-200 dark:border-amber-800 space-y-2">
                      <label className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-100 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={specialCase}
                          onChange={(e) => setSpecialCase(e.target.checked)}
                          className="rounded border-amber-400"
                        />
                        <span>Special Case: Proceed with {vendorQuotes.length} quotation(s)</span>
                      </label>
                      {specialCase && (
                        <div className="space-y-1">
                          <Label className="text-xs text-amber-900 dark:text-amber-100">
                            Special Case Justification *
                          </Label>
                          <Textarea
                            rows={2}
                            value={specialCaseJustification}
                            onChange={(e) => setSpecialCaseJustification(e.target.value)}
                            placeholder="Explain why fewer than 3 quotations were received (e.g., OEM sole source, remaining vendors did not respond before deadline)..."
                            className="text-xs bg-white dark:bg-slate-950"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Cost Overrun Calculation & Alert (SOP §8.4) */}
              {(() => {
                const prEstimate = Number(selectedRfq?.purchase_requisitions?.estimated_value || 0);
                const lowestVendorQuote = vendorQuotes.length > 0 ? vendorQuotes[0].total_quoted : 0;
                const hasCostOverrun = prEstimate > 0 && lowestVendorQuote > prEstimate;
                const overrunAmount = lowestVendorQuote - prEstimate;
                const overrunPct = prEstimate > 0 ? ((overrunAmount / prEstimate) * 100).toFixed(1) : "0";

                if (!hasCostOverrun) return null;

                return (
                  <div className="p-4 bg-rose-50 dark:bg-rose-950/40 border-2 border-rose-400 rounded-lg space-y-2">
                    <div className="flex items-start gap-3">
                      <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <h4 className="text-sm font-bold text-rose-900 dark:text-rose-100">
                          Quotation Exceeds Approved PR Estimate
                        </h4>
                        <p className="text-xs text-rose-800 dark:text-rose-200">
                          Lowest quotation received is <strong className="font-mono">₹{lowestVendorQuote.toLocaleString("en-IN")}</strong>, which exceeds the approved requisition estimate of <strong className="font-mono">₹{prEstimate.toLocaleString("en-IN")}</strong> by <strong className="font-mono">₹{overrunAmount.toLocaleString("en-IN")} (+{overrunPct}%)</strong>.
                        </p>
                        <p className="text-[11px] text-rose-700 dark:text-rose-300">
                          A Comparative Statement and Purchase Order cannot be created. If needed, please raise a new Purchase Requisition with the appropriate estimate.
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Vendor Quotes Overview */}
              {vendorQuotes.length > 0 && (
                <div className="space-y-3">
                  <Label>Quotation Responses Comparison</Label>
                  <div className="border rounded-lg overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-100 dark:bg-slate-800">
                        <tr>
                          <th className="p-2">Vendor</th>
                          <th className="p-2 text-right">Quoted Total</th>
                          <th className="p-2 text-center">Tech Spec</th>
                          <th className="p-2 text-center">Delivery</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {vendorQuotes.map((vq, i) => (
                          <tr key={vq.vendor_id}>
                            <td className="p-2 font-medium">
                              {vq.vendor_name} {i === 0 && "(Lowest)"}
                            </td>
                            <td className="p-2 text-right font-mono font-semibold">
                              ₹{vq.total_quoted.toLocaleString("en-IN")}
                            </td>
                            <td className="p-2 text-center">
                              {vq.meets_tech_spec ? (
                                <Badge variant="outline" className="text-emerald-600 text-[10px]">
                                  Compliant
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-red-600 text-[10px]">
                                  Non-Compliant
                                </Badge>
                              )}
                            </td>
                            <td className="p-2 text-center">{vq.delivery_days} days</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Recommendation Picker */}
                  <div className="space-y-2 pt-2">
                    <Label>Recommended Vendor</Label>
                    <Select value={recommendedVendorId} onValueChange={setRecommendedVendorId}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select recommended vendor..." />
                      </SelectTrigger>
                      <SelectContent>
                        {vendorQuotes.length === 0 ? (
                          <SelectItem value="_no_vendor" disabled className="text-muted-foreground text-xs italic py-2">
                            No vendor quotes available
                          </SelectItem>
                        ) : (
                          vendorQuotes.map((vq) => (
                            <SelectItem key={vq.vendor_id} value={vq.vendor_id}>
                              {vq.vendor_name} — ₹{vq.total_quoted.toLocaleString("en-IN")}
                            </SelectItem>
                          ))
                        )}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Non-lowest price rationale (CONDITIONAL & REQUIRED) */}
                  {!isLowestPrice && (
                    <div className="p-3 bg-amber-50 dark:bg-amber-950/50 border-2 border-amber-400 rounded-lg space-y-2">
                      <div className="flex items-center gap-2 text-amber-800 dark:text-amber-200 font-semibold text-xs">
                        <AlertCircle className="w-4 h-4 text-amber-600" />
                        Non-Lowest Bidder Justification Mandatory
                      </div>
                      <p className="text-[11px] text-amber-700 dark:text-amber-300">
                        You have selected a vendor that did not submit the lowest quotation. Please
                        record the comprehensive technical or warranty justification before
                        submission.
                      </p>
                      <Textarea
                        placeholder="Detail specific technical superiority, warranty terms, or vendor track record justifying higher cost..."
                        value={nonLowestRationale}
                        onChange={(e) => setNonLowestRationale(e.target.value)}
                        rows={3}
                        className="bg-white dark:bg-slate-900"
                      />
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label>Negotiation Notes</Label>
                    <Input
                      placeholder="Discount achieved through post-quote negotiation..."
                      value={negotiationNotes}
                      onChange={(e) => setNegotiationNotes(e.target.value)}
                    />
                  </div>

                  {/* Historical Rate Benchmarking Widget */}
                  <RateBenchmarkingWidget
                    description={
                      selectedRfq?.title ||
                      selectedRfq?.purchase_requisitions?.pr_line_items?.[0]?.description ||
                      "Routine consumables"
                    }
                    unitRate={
                      vendorQuotes.find((v) => v.vendor_id === recommendedVendorId)?.total_quoted || 0
                    }
                    onApplyJustification={(text) => setPriceReasonableness(text)}
                  />

                  <div className="space-y-2">
                    <Label>Price Reasonableness Remarks</Label>
                    <Input
                      placeholder="Comparison against past purchase orders or market benchmark..."
                      value={priceReasonableness}
                      onChange={(e) => setPriceReasonableness(e.target.value)}
                    />
                  </div>
                </div>
              )}
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setPrepOpen(false)}>
                Cancel
              </Button>
              {(() => {
                const prEstimate = Number(selectedRfq?.purchase_requisitions?.estimated_value || 0);
                const lowestVendorQuote = vendorQuotes.length > 0 ? vendorQuotes[0].total_quoted : 0;
                const hasCostOverrun = prEstimate > 0 && lowestVendorQuote > prEstimate;

                return (
                  <>
                    {hasCostOverrun && (
                      <span className="text-xs text-rose-600 dark:text-rose-400 font-medium mr-auto">
                        Quotation exceeds approved PR estimate. Cannot create Comparative Statement or Purchase Order.
                      </span>
                    )}
                    <Button
                      onClick={handlePrepareCs}
                      disabled={
                        submitting ||
                        !selectedRfqId ||
                        !recommendedVendorId ||
                        vendorQuotes.length === 0 ||
                        (vendorQuotes.length < (selectedRfq?.required_min_quotations || 3) &&
                          !(specialCase && specialCaseJustification.trim())) ||
                        hasCostOverrun
                      }
                      className="bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-bold"
                    >
                      {submitting ? "Submitting..." : "Submit CS for Approval"}
                    </Button>
                  </>
                );
              })()}
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Modal: Reject CS */}
        <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Reject Comparative Statement</DialogTitle>
              <DialogDescription>
                Record observations/reasons for returning CS {activeCs?.cs_number} to procurement.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 py-2">
              <Label>Rejection Observations / Instructions</Label>
              <Textarea
                placeholder="State reasons e.g. insufficient vendor quotes, requirement for further negotiation..."
                value={rejectionRemarks}
                onChange={(e) => setRejectionRemarks(e.target.value)}
                rows={4}
              />
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setRejectOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={handleRejectCs}
                disabled={acting || !rejectionRemarks.trim()}
              >
                {acting ? "Rejecting..." : "Reject CS"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        {/* Confirmation Modal to prevent accidental CS approval */}
        <AlertDialog open={!!csToApprove} onOpenChange={(open) => !open && setCsToApprove(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Confirm Comparative Statement Approval</AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300 pt-2">
                  <p>
                    Are you sure you want to approve Comparative Statement{" "}
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      {csToApprove?.cs_number}
                    </span>
                    ? Once approved, a Purchase Order can be generated against the selected vendor.
                  </p>
                  <div className="p-3 bg-slate-50 dark:bg-slate-800 rounded-lg space-y-1.5 text-xs font-medium">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Selected Vendor:</span>
                      <span className="font-semibold text-slate-800 dark:text-slate-100">
                        {csToApprove?.vendors?.name || "Vendor"}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-slate-200 dark:border-slate-700 pt-1.5 text-sm font-bold">
                      <span className="text-slate-700 dark:text-slate-200">Recommended Total:</span>
                      <span className="text-slate-900 dark:text-white font-mono">
                        ₹{Number(csToApprove?.recommended_total || 0).toLocaleString("en-IN")}
                      </span>
                    </div>
                  </div>
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={executeApproveCs}
                className="bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-semibold"
              >
                Confirm Approval
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </Layout>
  );
}
