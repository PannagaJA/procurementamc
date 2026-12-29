import { useState, useEffect } from "react";
import { FilterSelect } from "@/components/FilterSelect";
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
import { evaluatePrOverrun, getLineScoreBadges } from "@/lib/procurement/csScoring";
import { extractAdvanceLimit } from "@/lib/procurement/threeWayMatch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { getMyPendingApprovals, getMyApprovalHistory } from "@/lib/procurement/approvals.functions";
import { approvePr, rejectPr, escalateToEvp, sendBackPr } from "@/lib/procurement/pr.functions";
import { approveCs, rejectCs } from "@/lib/procurement/cs.functions";
import { approvePo, rejectPo } from "@/lib/procurement/po.functions";
import { approveInvoice, decideDeviation } from "@/lib/procurement/invoice.functions";
import { approveEmergency } from "@/lib/procurement/emergency.functions";
import { decideRateContract } from "@/lib/procurement/rateContract.functions";
import { approveEmpanelment, rejectEmpanelment } from "@/lib/procurement/vendors.functions";
import { rateCategoryLabel } from "@/lib/procurement/rateContracts";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ShieldCheck,
  CheckCircle,
  XCircle,
  AlertTriangle,
  ArrowUpRight,
  RefreshCw,
  FileSpreadsheet,
  Scale,
  ShoppingBag,
  FileEdit,
  Receipt,
  ShieldAlert,
  ScrollText,
  UserCheck,
  History,
  Calendar,
  Filter,
  ChevronDown,
  RotateCcw,
} from "lucide-react";
import { TurnaroundWidget } from "@/components/procurement/TurnaroundWidget";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { PaginationControls } from "@/components/PaginationControls";
import { usePagedList } from "@/hooks/use-paged-list";
import { statusLabel, roleLabel, poTypeLabel, categoryLabel } from "@/lib/procurement/labels";
import { RateBenchmarkingWidget } from "@/components/procurement/RateBenchmarkingWidget";

export default function MyApprovals() {
  const { toast } = useToast();
  const [data, setData] = useState<any>(null);
  const [historyData, setHistoryData] = useState<any>(null);
  const [historyTypeFilter, setHistoryTypeFilter] = useState<
    "all" | "prs" | "pos" | "css" | "invoices" | "rateContracts"
  >("all");
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);

  const prsPage = usePagedList<any>(data?.prs);
  const csPage = usePagedList<any>(data?.comparativeStatements);
  const poPage = usePagedList<any>(data?.purchaseOrders);
  const amendPage = usePagedList<any>(data?.amendments);
  const invPage = usePagedList<any>(data?.invoices);
  const epPage = usePagedList<any>(data?.emergencyProcurements);
  const rcPage = usePagedList<any>(data?.rateContracts);
  const vendorPage = usePagedList<any>(data?.vendors);

  const showHistory = (f: typeof historyTypeFilter) =>
    historyTypeFilter === "all" || historyTypeFilter === f;
  const historyRows: { kind: string; row: any }[] = (
    [
      ["pr", "prs", historyData?.prHistory],
      ["cs", "css", historyData?.csHistory],
      ["po", "pos", historyData?.poHistory],
      ["inv", "invoices", historyData?.invHistory],
      ["rc", "rateContracts", historyData?.rcHistory],
    ] as const
  ).flatMap(([kind, filter, rows]) =>
    showHistory(filter) ? (rows || []).map((row: any) => ({ kind, row })) : [],
  );
  const historyPage = usePagedList(historyRows);

  // Decision Modal
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogType, setDialogType] = useState<
    | "pr_approve"
    | "pr_reject"
    | "pr_send_back"
    | "pr_escalate"
    | "cs_approve"
    | "cs_reject"
    | "po_approve"
    | "po_reject"
    | "am_approve"
    | "am_reject"
    | "inv_approve"
    | "dev_approve"
    | "dev_reject"
    | "ep_approve"
    | "ep_reject"
    | "rc_approve"
    | "rc_reject"
    | "vendor_approve"
    | "vendor_reject"
  >("pr_approve");
  const [activeItem, setActiveItem] = useState<any>(null);
  const [remarks, setRemarks] = useState("");
  const [activeTab, setActiveTab] = useState<string>("prs");

  const loadData = async () => {
    setLoading(true);
    try {
      const [res, histRes] = await Promise.all([
        (getMyPendingApprovals as any)(),
        (getMyApprovalHistory as any)(),
      ]);
      if (res?.ok) {
        setData(res);
        // If PR has 0 items but PO has items, default activeTab to pos
        if ((res.prs || []).length === 0 && (res.purchaseOrders || []).length > 0) {
          setActiveTab("pos");
        } else if ((res.prs || []).length === 0 && (res.comparativeStatements || []).length > 0) {
          setActiveTab("css");
        }
      }
      if (histRes?.ok) {
        setHistoryData(histRes);
      }
    } catch (e: any) {
      toast({ title: "Error loading approvals", description: e.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  // Follow the bell's query (useApprovalNotifications): realtime events refetch it, and the
  // pending lists here update with it. This observer never fetches on its own.
  const { userId } = useAuth();
  const { data: livePending } = useQuery<any>({
    queryKey: ["my-pending-approvals", userId],
    queryFn: () => getMyPendingApprovals({}),
    enabled: false,
  });
  useEffect(() => {
    if (livePending?.ok) setData(livePending);
  }, [livePending]);

  useEffect(() => {
    loadData();
    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab");
    if (tab) {
      setActiveTab(tab);
    }
  }, []);

  const handleOpenAction = (item: any, type: any) => {
    setActiveItem(item);
    setDialogType(type);
    setRemarks("");
    setDialogOpen(true);
  };

  const handleExecuteAction = async () => {
    if (!activeItem) return;

    if ((dialogType.includes("reject") || dialogType === "pr_send_back") && !remarks.trim()) {
      toast({
        title: dialogType === "pr_send_back" ? "Revision Notes Required" : "Rejection Reason Required",
        description:
          dialogType === "pr_send_back"
            ? "Enter notes explaining what needs to be revised."
            : "Enter a reason for rejecting this request.",
        variant: "destructive",
      });
      return;
    }

    setActing(true);
    try {
      if (dialogType === "pr_approve") {
        const res = await (approvePr as any)({ data: { pr_id: activeItem.id, remarks } });
        if (!res.ok) throw new Error(res.error);
        // Over budget: the approval sends it on to the EVP rather than approving it.
        toast(
          res.status === "escalated_to_evp"
            ? { title: "Sent to the EVP", description: `${activeItem.pr_number}: ${res.reason}` }
            : {
                title: "Requisition Approved",
                description: `PR ${activeItem.pr_number} approved.`,
              },
        );
      } else if (dialogType === "pr_reject") {
        const res = await (rejectPr as any)({ data: { pr_id: activeItem.id, remarks } });
        if (!res.ok) throw new Error(res.error);
        toast({
          title: "Requisition Rejected",
          description: `PR ${activeItem.pr_number} rejected.`,
        });
      } else if (dialogType === "pr_send_back") {
        const res = await (sendBackPr as any)({ data: { pr_id: activeItem.id, remarks } });
        if (!res.ok) throw new Error(res.error);
        toast({
          title: "Requisition Sent Back",
          description: `PR ${activeItem.pr_number} returned to requester for revision.`,
        });
      } else if (dialogType === "pr_escalate") {
        const res = await (escalateToEvp as any)({ data: { pr_id: activeItem.id, remarks } });
        if (!res.ok) throw new Error(res.error);
        toast({
          title: "Requisition Escalated",
          description: `PR ${activeItem.pr_number} escalated to EVP.`,
        });
      } else if (dialogType === "cs_approve") {
        const res = await (approveCs as any)({ data: { cs_id: activeItem.id, remarks } });
        if (!res.ok) throw new Error(res.error);
        toast({
          title: "Comparative Statement Approved",
          description: `CS ${activeItem.cs_number} approved.`,
        });
      } else if (dialogType === "cs_reject") {
        const res = await (rejectCs as any)({
          data: { cs_id: activeItem.id, rejection_remarks: remarks },
        });
        if (!res.ok) throw new Error(res.error);
        toast({
          title: "Comparative Statement Rejected",
          description: `CS ${activeItem.cs_number} rejected.`,
        });
      } else if (dialogType === "po_approve") {
        const res = await (approvePo as any)({ data: { po_id: activeItem.id, remarks } });
        if (!res.ok) throw new Error(res.error);
        toast({
          title: "Purchase Order Approved",
          description: `PO ${activeItem.po_number} approved.`,
        });
      } else if (dialogType === "po_reject" || dialogType === "am_reject") {
        // An amendment awaiting re-approval is decided on its purchase order.
        const poId = dialogType === "am_reject" ? activeItem.po_id : activeItem.id;
        const res = await (rejectPo as any)({ data: { po_id: poId, remarks } });
        if (!res.ok) throw new Error(res.error);
        toast({
          title: dialogType === "am_reject" ? "Amendment Rejected" : "Purchase Order Rejected",
          description:
            res.status === "amendment_rejected"
              ? "The order is back to its previous value."
              : res.status === "increase_rejected"
                ? "The increase was rejected; the order stays issued at its previous value."
                : "The purchase order was cancelled.",
        });
      } else if (dialogType === "am_approve") {
        const res = await (approvePo as any)({ data: { po_id: activeItem.po_id, remarks } });
        if (!res.ok) throw new Error(res.error);
        toast({
          title: "Amendment Approved",
          description: `${activeItem.purchase_orders?.po_number ?? "Order"} approved at the new value.`,
        });
      } else if (dialogType === "inv_approve") {
        const res = await (approveInvoice as any)({ data: { invoice_id: activeItem.id, remarks } });
        if (!res.ok) throw new Error(res.error);
        toast({
          title: "Invoice Approved",
          description: `Invoice ${activeItem.invoice_number} approved for payment.`,
        });
      } else if (dialogType === "dev_approve" || dialogType === "dev_reject") {
        const res = await (decideDeviation as any)({
          data: { invoice_id: activeItem.id, approve: dialogType === "dev_approve", remarks },
        });
        if (!res.ok) throw new Error(res.error);
        toast({
          title: dialogType === "dev_approve" ? "Deviation Approved" : "Deviation Rejected",
          description:
            dialogType === "dev_approve"
              ? `Invoice ${activeItem.invoice_number} can now be approved for payment.`
              : `Invoice ${activeItem.invoice_number} stays on hold.`,
        });
      } else if (dialogType === "ep_approve") {
        const res = await (approveEmergency as any)({
          data: { emergency_id: activeItem.id, decision: "approved" },
        });
        if (!res.ok) throw new Error(res.error);
        toast({
          title: "Emergency Procurement Authorized",
          description: "EVP approval registered.",
        });
      } else if (dialogType === "ep_reject") {
        const res = await (approveEmergency as any)({
          data: { emergency_id: activeItem.id, decision: "rejected", rejection_remarks: remarks },
        });
        if (!res.ok) throw new Error(res.error);
        toast({ title: "Emergency Procurement Rejected", description: "Recorded in register." });
      } else if (dialogType === "rc_approve" || dialogType === "rc_reject") {
        const approved = dialogType === "rc_approve";
        const res = await decideRateContract({
          data: { id: activeItem.id, decision: approved ? "approved" : "rejected", remarks },
        });
        if (!res.ok) throw new Error(res.error);
        toast({
          title: approved ? "Rate contract approved" : "Rate contract rejected",
          description: approved
            ? `${activeItem.contract_number} now covers purchases until ${activeItem.valid_to}.`
            : `${activeItem.contract_number} won't be used.`,
        });
      } else if (dialogType === "vendor_approve" || dialogType === "vendor_reject") {
        const approved = dialogType === "vendor_approve";
        const res = approved
          ? await approveEmpanelment({
              data: { vendor_id: activeItem.id, notes: remarks.trim() || null },
            })
          : await rejectEmpanelment({
              data: { vendor_id: activeItem.id, reason: remarks.trim() },
            });
        if (!res.ok) throw new Error((res as any).error);
        toast({
          title: approved ? "Vendor Empanelled" : "Vendor Application Rejected",
          description: approved
            ? `${activeItem.name} is now empanelled for 1 year.`
            : `${activeItem.name} application has been rejected.`,
        });
      }

      setDialogOpen(false);
      loadData();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("approval-updated"));
      }
    } catch (e: any) {
      toast({ title: "Action Failed", description: e.message, variant: "destructive" });
    } finally {
      setActing(false);
    }
  };

  const counts = data?.counts || {
    prs: 0,
    css: 0,
    pos: 0,
    amendments: 0,
    invoices: 0,
    emergency: 0,
    rateContracts: 0,
    total: 0,
  };
  const userRoles: string[] = Array.from(new Set((data?.roles as string[]) || []));

  const historyTotalCount =
    (historyData?.prHistory || []).length +
    (historyData?.csHistory || []).length +
    (historyData?.poHistory || []).length +
    (historyData?.invHistory || []).length +
    (historyData?.rcHistory || []).length;

  const filterOptions = [
    {
      id: "prs",
      label: "PR",
      fullLabel: "Purchase Requisitions (PR)",
      icon: FileSpreadsheet,
      color: "text-blue-600",
      count: counts.prs,
    },
    {
      id: "css",
      label: "CS",
      fullLabel: "Comparative Statements (CS)",
      icon: Scale,
      color: "text-emerald-600",
      count: counts.css,
    },
    {
      id: "pos",
      label: "PO",
      fullLabel: "Purchase Orders (PO)",
      icon: ShoppingBag,
      color: "text-indigo-600",
      count: counts.pos,
    },
    {
      id: "amendments",
      label: "Amend",
      fullLabel: "PO Amendments",
      icon: FileEdit,
      color: "text-purple-600",
      count: counts.amendments,
    },
    {
      id: "invoices",
      label: "Invoices",
      fullLabel: "Vendor Invoices",
      icon: Receipt,
      color: "text-teal-600",
      count: counts.invoices,
    },
    {
      id: "emergency",
      label: "Emergency",
      fullLabel: "Emergency Procurement",
      icon: ShieldAlert,
      color: "text-amber-600",
      count: counts.emergency,
    },
    {
      id: "rateContracts",
      label: "Rate contracts",
      fullLabel: "Rate Contracts (EVP approval)",
      icon: ScrollText,
      color: "text-violet-600",
      count: counts.rateContracts ?? 0,
    },
    {
      id: "vendors",
      label: "Vendors",
      fullLabel: "Vendor Empanelment (EVP)",
      icon: FileSpreadsheet,
      color: "text-teal-600",
      count: counts.vendors ?? 0,
    },
    {
      id: "history",
      label: "History",
      fullLabel: "Approval History",
      icon: History,
      color: "text-slate-500",
      count: historyTotalCount,
    },
  ];

  return (
    <Layout>
      <div className="w-full max-w-full space-y-6 pb-12">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
          <div>
            <h1 className="text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              My Procurement Approvals
            </h1>
            <p className="text-slate-600 dark:text-slate-400 mt-1">
              Requisitions, Comparative Statements, Purchase Orders, Invoices, and Emergency
              authorisations awaiting your role.
            </p>
          </div>
        </div>

        {/* User Roles Banner */}
        <div className="bg-slate-50/80 dark:bg-slate-900/80 p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
          <div className="flex-1 min-w-0">
            <span className="text-slate-500 dark:text-slate-400 font-medium block text-xs">
              Your roles:
            </span>
            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
              {userRoles.length > 0 ? (
                userRoles.map((r: string) => (
                  <Badge
                    key={r}
                    variant="secondary"
                    className="font-semibold text-xs py-0.5 px-2.5 bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300"
                  >
                    {roleLabel(r)}
                  </Badge>
                ))
              ) : (
                <span className="text-slate-400">No procurement roles assigned.</span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2.5 font-semibold text-slate-700 dark:text-slate-300 sm:self-center shrink-0">
            <span className="text-sm">Total Pending:</span>
            <Badge variant="default" className="text-sm px-3 py-1 font-bold">
              {counts.total}
            </Badge>
          </div>
        </div>

        {/* How long open items have been waiting */}
        <TurnaroundWidget />

        {/* Tabs for PR, CS, PO, Amendments, Invoices, Emergency */}
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
          <FilterSelect
            value={activeTab}
            onChange={setActiveTab}
            options={filterOptions.map((o) => ({
              id: o.id,
              label: o.fullLabel,
              count: o.count,
              icon: o.icon,
              color: o.color,
            }))}
            title="Show approvals for"
          />

          {/* Requisitions Tab */}
          <TabsContent value="prs" className="space-y-3">
            {loading ? (
              <div className="space-y-3 p-4">
                {[...Array(4)].map((_, i) => (
                  <Skeleton key={i} className="h-20 w-full rounded-xl" />
                ))}
              </div>
            ) : (data?.prs || []).length === 0 ? (
              <Card className="p-8 text-center border-slate-100">
                <div className="flex flex-col items-center justify-center py-6">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="w-12 h-12 mb-3 text-slate-300"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.5}
                      d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
                    />
                  </svg>
                  <p className="text-base font-semibold text-slate-500">No data found</p>
                  <p className="text-sm text-slate-400 mt-1">
                    No purchase requisitions awaiting your approval.
                  </p>
                </div>
              </Card>
            ) : (
              <>
                {prsPage.pageItems.map((pr: any) => (
                  <Card key={pr.id} className="border border-slate-200 dark:border-slate-800">
                    <CardHeader className="p-4 pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold whitespace-nowrap">
                            {pr.pr_number}
                          </span>
                          <Badge variant="outline">{categoryLabel(pr.category)}</Badge>
                          <Badge variant="secondary">{statusLabel(pr.status)}</Badge>
                          {pr.budget_status === "over" && (
                            <Badge className="bg-red-600 hover:bg-red-600 text-white">
                              Over budget
                            </Badge>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-2">
                          <span>
                            Dept: {pr.departments?.name || "Academic"} • Est. Value: ₹
                            {Number(pr.estimated_value).toLocaleString("en-IN")}
                          </span>
                          <RateBenchmarkingWidget
                            compact
                            description={
                              pr.pr_line_items?.[0]?.description || categoryLabel(pr.category)
                            }
                            unitRate={
                              Number(pr.estimated_value || 0) /
                              Math.max(1, pr.pr_line_items?.length || 1)
                            }
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 my-1">
                        <Button
                          size="sm"
                          onClick={() => handleOpenAction(pr, "pr_approve")}
                          className="bg-[#0B1437] hover:bg-[#111f54] text-white gap-1 rounded-full font-semibold"
                        >
                          <CheckCircle className="w-3.5 h-3.5" /> Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => handleOpenAction(pr, "pr_reject")}
                          className="gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Reject
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleOpenAction(pr, "pr_send_back")}
                          className="gap-1 border-amber-500/70 text-amber-800 hover:bg-amber-50 hover:text-amber-950 dark:text-amber-300 dark:hover:bg-amber-950/40"
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> Send Back
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleOpenAction(pr, "pr_escalate")}
                          className="gap-1"
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" /> Escalate
                        </Button>
                      </div>
                    </CardHeader>
                    <CardContent className="p-4 pt-2 text-xs space-y-2">
                      <p className="text-slate-600 dark:text-slate-300">
                        <span className="font-medium">Justification: </span>
                        {pr.justification}
                      </p>
                      <div className="p-2 bg-slate-50 dark:bg-slate-900 rounded text-slate-500">
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          Routing:{" "}
                        </span>
                        {pr.routing_reason}
                      </div>
                      {pr.budget_status === "over" &&
                        (pr.budget_justification || pr.reappropriation_ref) && (
                          <div className="p-2 rounded border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-900 dark:text-red-200">
                            <span className="font-medium">Why over budget: </span>
                            {pr.budget_justification}
                            {pr.reappropriation_ref && (
                              <span className="font-mono">
                                {" "}
                                (re-appropriation {pr.reappropriation_ref})
                              </span>
                            )}
                          </div>
                        )}
                    </CardContent>
                  </Card>
                ))}
                <PaginationControls {...prsPage.controls} />
              </>
            )}
          </TabsContent>


          {/* Comparative Statements Tab */}
          <TabsContent value="css" className="space-y-3">
            {loading ? (
              <div className="space-y-3 p-4">
                {[...Array(4)].map((_, i) => (
                  <Skeleton key={i} className="h-20 w-full rounded-xl" />
                ))}
              </div>
            ) : (data?.comparativeStatements || []).length === 0 ? (
              <Card className="p-8 text-center border-slate-100">
                <div className="flex flex-col items-center justify-center py-6">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="w-12 h-12 mb-3 text-slate-300"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.5}
                      d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
                    />
                  </svg>
                  <p className="text-base font-semibold text-slate-500">No data found</p>
                  <p className="text-sm text-slate-400 mt-1">
                    No comparative statements awaiting your review.
                  </p>
                </div>
              </Card>
            ) : (
              <>
                {csPage.pageItems.map((cs: any) => (
                  <Card key={cs.id} className="border border-slate-200 dark:border-slate-800">
                    <CardHeader className="p-4 pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold whitespace-nowrap">
                            {cs.cs_number}
                          </span>
                          <Badge variant="outline">
                            {cs.is_lowest_price ? "L1 Lowest" : "Non-Lowest Quote"}
                          </Badge>
                          {isSpecialCaseRfq(cs.rfqs) && (
                            <Badge className="text-xs bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-100 dark:bg-amber-950 dark:text-amber-300">
                              Special Case (&lt;3 Quotes)
                            </Badge>
                          )}
                          {(() => {
                            const overrun = evaluatePrOverrun(
                              cs.rfqs?.purchase_requisitions?.estimated_value,
                              cs.recommended_total,
                            );
                            return overrun.hasOverrun ? (
                              <Badge className="text-xs bg-rose-100 text-rose-800 border border-rose-300 hover:bg-rose-100 dark:bg-rose-950 dark:text-rose-300">
                                Overrun +₹{overrun.overrunAmount.toLocaleString("en-IN")} (+{overrun.overrunPct}%)
                              </Badge>
                            ) : null;
                          })()}
                        </div>
                        <p className="text-xs text-slate-500 mt-1">
                          Recommended Vendor:{" "}
                          <span className="font-semibold text-slate-700 dark:text-slate-300">
                            {cs.vendors?.name}
                          </span>{" "}
                          • Total: ₹{Number(cs.recommended_total).toLocaleString("en-IN")}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 my-1">
                        <Button
                          size="sm"
                          onClick={() => handleOpenAction(cs, "cs_approve")}
                          className="bg-[#0B1437] hover:bg-[#111f54] text-white gap-1 rounded-full font-semibold"
                        >
                          <CheckCircle className="w-3.5 h-3.5" /> Approve CS
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => handleOpenAction(cs, "cs_reject")}
                          className="gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Reject
                        </Button>
                      </div>
                    </CardHeader>
                    <CardContent className="p-4 pt-2 text-xs space-y-2">
                      {!cs.is_lowest_price && (
                        <div className="p-2 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 rounded text-amber-900 dark:text-amber-200">
                          <span className="font-semibold">Non-Lowest Rationale: </span>
                          {cs.non_lowest_rationale}
                        </div>
                      )}
                      {(() => {
                        const overrun = evaluatePrOverrun(
                          cs.rfqs?.purchase_requisitions?.estimated_value,
                          cs.recommended_total,
                        );
                        if (!overrun.hasOverrun && !cs.price_reasonableness_notes) return null;
                        return (
                          <div className="p-2 bg-rose-50 dark:bg-rose-950/40 border border-rose-300 rounded text-rose-900 dark:text-rose-200 space-y-0.5">
                            {overrun.hasOverrun && (
                              <div>
                                <span className="font-semibold">PR Estimate Overrun: </span>
                                Quote ₹{overrun.recommendedTotal.toLocaleString("en-IN")} vs PR Estimate ₹{overrun.prEstimate.toLocaleString("en-IN")} (+₹{overrun.overrunAmount.toLocaleString("en-IN")} / +{overrun.overrunPct}%)
                              </div>
                            )}
                            {cs.price_reasonableness_notes && (
                              <div>
                                <span className="font-semibold">Overrun / Price Reasonableness: </span>
                                {cs.price_reasonableness_notes}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                      {extractSpecialCaseJustification(cs.rfqs?.notes) && (
                        <div className="p-2 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 rounded text-amber-900 dark:text-amber-200">
                          <span className="font-semibold">Special Case Justification: </span>
                          {extractSpecialCaseJustification(cs.rfqs?.notes)}
                        </div>
                      )}
                      {cs.cs_line_scores && cs.cs_line_scores.length > 0 && (() => {
                        const sortedLines = [...cs.cs_line_scores].sort(
                          (a: any, b: any) =>
                            (Number(a.rank) || 999) - (Number(b.rank) || 999) ||
                            Number(b.total_score || 0) - Number(a.total_score || 0),
                        );
                        const { l1VendorId, bestValueVendorId } = getLineScoreBadges(sortedLines);
                        return (
                          <div className="overflow-x-auto border rounded-lg">
                            <table className="w-full text-[11px] text-left">
                              <thead className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                <tr>
                                  <th className="p-1.5">Rank</th>
                                  <th className="p-1.5">Vendor</th>
                                  <th className="p-1.5 text-right">Quoted</th>
                                  <th className="p-1.5 text-center">Scores (P/T/D/W)</th>
                                  <th className="p-1.5 text-right">Total</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y">
                                {sortedLines.map((ls: any, idx: number) => (
                                  <tr
                                    key={ls.id}
                                    className={
                                      ls.vendor_id === cs.recommended_vendor_id
                                        ? "bg-emerald-50/50 dark:bg-emerald-950/20 font-medium"
                                        : ""
                                    }
                                  >
                                    <td className="p-1.5 font-mono">#{ls.rank || idx + 1}</td>
                                    <td className="p-1.5">
                                      <div className="flex flex-wrap items-center gap-1">
                                        <span>{ls.vendors?.name || "Vendor"}</span>
                                        {ls.vendor_id === l1VendorId && (
                                          <Badge variant="outline" className="text-[10px] bg-blue-50 text-blue-700 border-blue-300">
                                            L1
                                          </Badge>
                                        )}
                                        {ls.vendor_id === bestValueVendorId && (
                                          <Badge variant="outline" className="text-[10px] bg-purple-50 text-purple-700 border-purple-300">
                                            Best Value (#1)
                                          </Badge>
                                        )}
                                        {ls.vendor_id === cs.recommended_vendor_id && (
                                          <Badge className="text-[10px] bg-emerald-600 text-white">
                                            Recommended
                                          </Badge>
                                        )}
                                      </div>
                                    </td>
                                    <td className="p-1.5 text-right font-mono">
                                      ₹{Number(ls.quoted_total || 0).toLocaleString("en-IN")}
                                    </td>
                                    <td className="p-1.5 text-center font-mono text-slate-500">
                                      {ls.price_score ?? "-"}/{ls.technical_score ?? "-"}/{ls.delivery_score ?? "-"}/{ls.warranty_score ?? "-"}
                                    </td>
                                    <td className="p-1.5 text-right font-semibold">
                                      {ls.total_score ?? "-"}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        );
                      })()}
                      <div className="p-2 bg-slate-50 dark:bg-slate-900 rounded text-slate-500">
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          Routing Rule:{" "}
                        </span>
                        {cs.routing_reason}
                      </div>
                    </CardContent>
                  </Card>
                ))}
                <PaginationControls {...csPage.controls} />
              </>
            )}
          </TabsContent>


          {/* Purchase Orders Tab */}
          <TabsContent value="pos" className="space-y-3">
            {loading ? (
              <div className="space-y-3 p-4">
                {[...Array(4)].map((_, i) => (
                  <Skeleton key={i} className="h-20 w-full rounded-xl" />
                ))}
              </div>
            ) : (data?.purchaseOrders || []).length === 0 ? (
              <Card className="p-8 text-center border-slate-100">
                <div className="flex flex-col items-center justify-center py-6">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="w-12 h-12 mb-3 text-slate-300"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.5}
                      d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
                    />
                  </svg>
                  <p className="text-base font-semibold text-slate-500">No data found</p>
                  <p className="text-sm text-slate-400 mt-1">
                    No purchase orders awaiting your approval.
                  </p>
                </div>
              </Card>
            ) : (
              <>
                {poPage.pageItems.map((po: any) => (
                  <Card key={po.id} className="border border-slate-200 dark:border-slate-800">
                    <CardHeader className="p-4 pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold whitespace-nowrap">
                            {po.po_number}
                          </span>
                          <Badge variant="outline">{poTypeLabel(po.type)}</Badge>
                          {po.budget_status === "over_pending_evp" && (
                            <Badge className="bg-red-600 hover:bg-red-600 text-white">
                              Over budget
                            </Badge>
                          )}
                          {(() => {
                            const poTot = Number(po.total_value || Number(po.price || 0) + Number(po.taxes || 0));
                            const { advancePercent, advanceCap } = extractAdvanceLimit(po.payment_terms, poTot);
                            return advanceCap > 0 ? (
                              <Badge
                                variant="outline"
                                className="text-indigo-700 border-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 dark:text-indigo-300"
                              >
                                Advance: {advancePercent}% (₹{advanceCap.toLocaleString("en-IN")})
                              </Badge>
                            ) : null;
                          })()}
                        </div>
                        <p className="text-xs text-slate-500 mt-1">
                          Vendor:{" "}
                          <span className="font-semibold text-slate-700 dark:text-slate-300">
                            {po.vendors?.name}
                          </span>{" "}
                          • Total Value: ₹
                          {(Number(po.price || 0) + Number(po.taxes || 0)).toLocaleString("en-IN")}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 my-1">
                        <Button
                          size="sm"
                          onClick={() => handleOpenAction(po, "po_approve")}
                          className="bg-[#0B1437] hover:bg-[#111f54] text-white gap-1 rounded-full font-semibold"
                        >
                          <CheckCircle className="w-3.5 h-3.5" /> Approve PO
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => handleOpenAction(po, "po_reject")}
                          className="gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Reject
                        </Button>
                      </div>
                    </CardHeader>
                    <CardContent className="p-4 pt-2 text-xs space-y-1">
                      <p className="text-slate-600 dark:text-slate-300 whitespace-pre-line">
                        <span className="font-medium">Scope: </span>
                        {po.scope_of_supply}
                      </p>
                      {po.payment_terms && (
                        <p className="text-slate-600 dark:text-slate-300">
                          <span className="font-medium">Payment Terms: </span>
                          {po.payment_terms}
                        </p>
                      )}
                      <div className="p-2 bg-slate-50 dark:bg-slate-900 rounded text-slate-500">
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          Routing Rule:{" "}
                        </span>
                        {po.routing_reason}
                      </div>
                    </CardContent>
                  </Card>
                ))}
                <PaginationControls {...poPage.controls} />
              </>
            )}
          </TabsContent>


          {/* Amendments Tab */}
          <TabsContent value="amendments" className="space-y-3">
            {loading ? (
              <div className="space-y-3 p-4">
                {[...Array(4)].map((_, i) => (
                  <Skeleton key={i} className="h-20 w-full rounded-xl" />
                ))}
              </div>
            ) : (data?.amendments || []).length === 0 ? (
              <Card className="p-8 text-center border-slate-100">
                <div className="flex flex-col items-center justify-center py-6">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="w-12 h-12 mb-3 text-slate-300"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.5}
                      d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
                    />
                  </svg>
                  <p className="text-base font-semibold text-slate-500">No data found</p>
                  <p className="text-sm text-slate-400 mt-1">
                    No order amendments requiring re-approval.
                  </p>
                </div>
              </Card>
            ) : (
              <>
                {amendPage.pageItems.map((am: any) => (
                  <Card key={am.id} className="border border-slate-200 dark:border-slate-800">
                    <CardHeader className="p-4 pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold whitespace-nowrap">
                            {am.purchase_orders?.po_number} Amendment
                          </span>
                          <Badge variant="outline" className="text-purple-700 border-purple-400">
                            Needs re-approval
                          </Badge>
                        </div>
                        <p className="text-xs text-slate-500 mt-1">
                          Vendor: {am.purchase_orders?.vendors?.name} • ₹
                          {Number(am.old_value_total).toLocaleString("en-IN")} → ₹
                          {Number(am.new_value_total).toLocaleString("en-IN")}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 my-1">
                        <Button
                          size="sm"
                          onClick={() => handleOpenAction(am, "am_approve")}
                          className="bg-[#0B1437] hover:bg-[#111f54] text-white gap-1 rounded-full font-semibold"
                        >
                          <CheckCircle className="w-3.5 h-3.5" /> Approve Amendment
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => handleOpenAction(am, "am_reject")}
                          className="gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Reject
                        </Button>
                      </div>
                    </CardHeader>
                    <CardContent className="p-4 pt-2 text-xs space-y-1">
                      <p className="text-slate-600 dark:text-slate-300">
                        <span className="font-medium">Reason: </span>
                        {am.reason}
                      </p>
                    </CardContent>
                  </Card>
                ))}
                <PaginationControls {...amendPage.controls} />
              </>
            )}
          </TabsContent>


          {/* Invoices Tab */}
          <TabsContent value="invoices" className="space-y-3">
            {loading ? (
              <div className="space-y-3 p-4">
                {[...Array(4)].map((_, i) => (
                  <Skeleton key={i} className="h-20 w-full rounded-xl" />
                ))}
              </div>
            ) : (data?.invoices || []).length === 0 ? (
              <Card className="p-8 text-center border-slate-100">
                <div className="flex flex-col items-center justify-center py-6">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="w-12 h-12 mb-3 text-slate-300"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.5}
                      d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
                    />
                  </svg>
                  <p className="text-base font-semibold text-slate-500">No data found</p>
                  <p className="text-sm text-slate-400 mt-1">No invoices awaiting approval.</p>
                </div>
              </Card>
            ) : (
              <>
                {invPage.pageItems.map((inv: any) => (
                  <Card key={inv.id} className="border border-slate-200 dark:border-slate-800">
                    <CardHeader className="p-4 pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold whitespace-nowrap">
                            Invoice: {inv.invoice_number}
                          </span>
                          {inv.deviation_status === "requested" ? (
                            <Badge
                              variant="outline"
                              className="text-amber-700 border-amber-400 dark:text-amber-300"
                            >
                              Deviation request
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="text-emerald-700 border-emerald-400"
                            >
                              Matches order & delivery
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 mt-1">
                          Vendor: {inv.vendors?.name} • PO: {inv.purchase_orders?.po_number} •
                          Amount: ₹{Number(inv.invoice_amount).toLocaleString("en-IN")}
                        </p>
                        {inv.deviation_status === "requested" && (
                          <div className="mt-2 space-y-1 text-xs">
                            <p className="text-red-700 dark:text-red-300">{inv.hold_reason}</p>
                            <p className="text-slate-600 dark:text-slate-300">
                              <span className="font-semibold">Why accept it: </span>
                              {inv.deviation_reason}
                            </p>
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 my-1">
                        {inv.deviation_status === "requested" ? (
                          <>
                            <Button
                              size="sm"
                              onClick={() => handleOpenAction(inv, "dev_approve")}
                              className="bg-[#0B1437] hover:bg-[#111f54] text-white gap-1 rounded-full font-semibold"
                            >
                              <CheckCircle className="w-3.5 h-3.5" /> Accept Difference
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() => handleOpenAction(inv, "dev_reject")}
                            >
                              Reject
                            </Button>
                          </>
                        ) : (
                          <Button
                            size="sm"
                            onClick={() => handleOpenAction(inv, "inv_approve")}
                            className="bg-[#0B1437] hover:bg-[#111f54] text-white gap-1 rounded-full font-semibold"
                          >
                            <CheckCircle className="w-3.5 h-3.5" /> Approve for Payment
                          </Button>
                        )}
                      </div>
                    </CardHeader>
                  </Card>
                ))}
                <PaginationControls {...invPage.controls} />
              </>
            )}
          </TabsContent>


          {/* Emergency Tab */}
          <TabsContent value="emergency" className="space-y-3">
            {loading ? (
              <div className="space-y-3 p-4">
                {[...Array(4)].map((_, i) => (
                  <Skeleton key={i} className="h-20 w-full rounded-xl" />
                ))}
              </div>
            ) : (data?.emergencyProcurements || []).length === 0 ? (
              <Card className="p-8 text-center border-slate-100">
                <div className="flex flex-col items-center justify-center py-6">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="w-12 h-12 mb-3 text-slate-300"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.5}
                      d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
                    />
                  </svg>
                  <p className="text-base font-semibold text-slate-500">No data found</p>
                  <p className="text-sm text-slate-400 mt-1">
                    No emergency procurements awaiting EVP authorization.
                  </p>
                </div>
              </Card>
            ) : (
              <>
                {epPage.pageItems.map((ep: any) => (
                  <Card key={ep.id} className="border border-slate-200 dark:border-slate-800">
                    <CardHeader className="p-4 pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold whitespace-nowrap">
                            {ep.emergency_number}
                          </span>
                          <Badge variant="outline" className="text-amber-700 border-amber-400">
                            {ep.is_post_facto ? "Post-Facto Ratification" : "Emergency Request"}
                          </Badge>
                        </div>
                        <p className="text-xs text-slate-500 mt-1">
                          Dept: {ep.departments?.name || "Central"} • Estimated Cost: ₹
                          {Number(ep.estimated_cost).toLocaleString("en-IN")}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 my-1">
                        <Button
                          size="sm"
                          onClick={() => handleOpenAction(ep, "ep_approve")}
                          className="bg-[#0B1437] hover:bg-[#111f54] text-white gap-1 rounded-full font-semibold"
                        >
                          <CheckCircle className="w-3.5 h-3.5" /> Authorize
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => handleOpenAction(ep, "ep_reject")}
                          className="gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Reject
                        </Button>
                      </div>
                    </CardHeader>
                    <CardContent className="p-4 pt-2 text-xs space-y-1">
                      <p className="text-slate-600 dark:text-slate-300">
                        <span className="font-medium">Description: </span>
                        {ep.description}
                      </p>
                      <p className="text-amber-800 dark:text-amber-300">
                        <span className="font-medium">Reason Standard Process Failed: </span>
                        {ep.reason_standard_process_failed}
                      </p>
                    </CardContent>
                  </Card>
                ))}
                <PaginationControls {...epPage.controls} />
              </>
            )}
          </TabsContent>


          {/* Rate Contracts Tab (SOP Section VI: approved by the EVP, from 3+ quotations) */}
          <TabsContent value="rateContracts" className="space-y-3">
            {loading ? (
              <div className="space-y-3 p-4">
                {[...Array(4)].map((_, i) => (
                  <Skeleton key={i} className="h-20 w-full rounded-xl" />
                ))}
              </div>
            ) : (data?.rateContracts || []).length === 0 ? (
              <Card className="p-8 text-center border-slate-100">
                <div className="flex flex-col items-center justify-center py-6">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="w-12 h-12 mb-3 text-slate-300"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.5}
                      d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
                    />
                  </svg>
                  <p className="text-base font-semibold text-slate-500">No data found</p>
                  <p className="text-sm text-slate-400 mt-1">
                    No rate contracts awaiting EVP approval.
                  </p>
                </div>
              </Card>
            ) : (
              <>
                {rcPage.pageItems.map((rc: any) => (
                  <Card key={rc.id} className="border border-slate-200 dark:border-slate-800">
                    <CardHeader className="p-4 pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold whitespace-nowrap">
                            {rc.contract_number}
                          </span>
                          <Badge variant="outline" className="text-violet-700 border-violet-400">
                            {rateCategoryLabel(rc.category)}
                          </Badge>
                          {rc.rfqs?.rfq_number && (
                            <Badge variant="secondary">From {rc.rfqs.rfq_number}</Badge>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 mt-1">
                          {rc.title} • Vendor: {rc.vendors?.name} • Valid {rc.valid_from} to{" "}
                          {rc.valid_to}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 my-1">
                        <Button
                          size="sm"
                          onClick={() => handleOpenAction(rc, "rc_approve")}
                          className="bg-[#0B1437] hover:bg-[#111f54] text-white gap-1 rounded-full font-semibold"
                        >
                          <CheckCircle className="w-3.5 h-3.5" /> Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => handleOpenAction(rc, "rc_reject")}
                          className="gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Reject
                        </Button>
                      </div>
                    </CardHeader>
                    <CardContent className="p-4 pt-2 text-xs space-y-2">
                      <div className="flex flex-wrap gap-x-4 gap-y-1">
                        {(rc.approved_rates_json || []).map((r: any, i: number) => (
                          <span key={i}>
                            {r.description}:{" "}
                            <span className="font-mono font-semibold">
                              ₹{Number(r.rate).toLocaleString("en-IN")}
                            </span>
                            /{r.unit}
                            {rc.vendors?.name && (
                              <span className="text-slate-600 dark:text-slate-400 font-normal ml-1">
                                ({rc.vendors.name})
                              </span>
                            )}
                          </span>
                        ))}
                      </div>
                      {rc.quotes?.length ? (
                        <p className="text-slate-600 dark:text-slate-300">
                          <span className="font-medium">
                            Quotes (sum of unit rates, used only to rank):{" "}
                          </span>
                          {rc.quotes
                            .map(
                              (q: any, i: number) =>
                                `${q.vendor_name} ₹${Number(q.total).toLocaleString("en-IN")}${i === 0 ? " (lowest)" : ""}`,
                            )
                            .join(" · ")}
                        </p>
                      ) : (
                        <p className="text-amber-700 dark:text-amber-300">
                          Registered before the 3-quotation rule: no quotes on record.
                        </p>
                      )}
                      {rc.selection_note && (
                        <p className="text-amber-800 dark:text-amber-300">
                          <span className="font-medium">Why not the lowest quote: </span>
                          {rc.selection_note}
                        </p>
                      )}
                    </CardContent>
                  </Card>
                ))}
                <PaginationControls {...rcPage.controls} />
              </>
            )}
          </TabsContent>

          {/* Vendor Empanelment Tab */}
          <TabsContent value="vendors" className="space-y-3">
            {loading ? (
              <p className="text-sm text-slate-500">Loading vendor applications...</p>
            ) : !data?.vendors?.length ? (
              <Card>
                <CardContent className="py-12 text-center text-slate-500">
                  No vendor empanelment applications awaiting EVP approval.
                </CardContent>
              </Card>
            ) : (
              <>
                {vendorPage.pageItems.map((v: any) => (
                  <Card key={v.id} className="border-slate-200 dark:border-slate-800">
                    <CardHeader className="p-4 pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-base text-slate-900 dark:text-white">
                            {v.name}
                          </span>
                          <Badge variant="outline" className="text-xs">
                            {v.status}
                          </Badge>
                        </div>
                        <p className="text-xs text-slate-500 mt-1">
                          GST: {v.gst_number || "N/A"} • PAN: {v.pan_number || "N/A"} • Applied:{" "}
                          {v.created_at?.slice(0, 10) || "—"}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 my-1">
                        <Button
                          size="sm"
                          onClick={() => handleOpenAction(v, "vendor_approve")}
                          className="bg-[#0B1437] hover:bg-[#111f54] text-white gap-1 rounded-full font-semibold"
                        >
                          <CheckCircle className="w-3.5 h-3.5" /> Approve (1 Yr)
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => handleOpenAction(v, "vendor_reject")}
                          className="gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Reject
                        </Button>
                      </div>
                    </CardHeader>
                  </Card>
                ))}
                <PaginationControls {...vendorPage.controls} />
              </>
            )}
          </TabsContent>


          {/* History Tab */}
          <TabsContent value="history" className="space-y-4">
            {/* Filter by Type */}
            <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
              <Button
                variant={historyTypeFilter === "all" ? "default" : "outline"}
                size="sm"
                onClick={() => setHistoryTypeFilter("all")}
                className="rounded-full text-xs h-8 gap-1.5"
              >
                All History
                <Badge variant="secondary" className="px-1.5 py-0 text-[10px] ml-1">
                  {(historyData?.prHistory || []).length +
                    (historyData?.csHistory || []).length +
                    (historyData?.poHistory || []).length +
                    (historyData?.invHistory || []).length +
                    (historyData?.rcHistory || []).length}
                </Badge>
              </Button>
              <Button
                variant={historyTypeFilter === "prs" ? "default" : "outline"}
                size="sm"
                onClick={() => setHistoryTypeFilter("prs")}
                className="rounded-full text-xs h-8 gap-1.5 text-blue-600 dark:text-blue-400"
              >
                Requisitions (PR)
                <Badge variant="secondary" className="px-1.5 py-0 text-[10px] ml-1">
                  {(historyData?.prHistory || []).length}
                </Badge>
              </Button>
              <Button
                variant={historyTypeFilter === "css" ? "default" : "outline"}
                size="sm"
                onClick={() => setHistoryTypeFilter("css")}
                className="rounded-full text-xs h-8 gap-1.5 text-emerald-600 dark:text-emerald-400"
              >
                Comparative Statements
                <Badge variant="secondary" className="px-1.5 py-0 text-[10px] ml-1">
                  {(historyData?.csHistory || []).length}
                </Badge>
              </Button>
              <Button
                variant={historyTypeFilter === "pos" ? "default" : "outline"}
                size="sm"
                onClick={() => setHistoryTypeFilter("pos")}
                className="rounded-full text-xs h-8 gap-1.5 text-indigo-600 dark:text-indigo-400"
              >
                Purchase Orders
                <Badge variant="secondary" className="px-1.5 py-0 text-[10px] ml-1">
                  {(historyData?.poHistory || []).length}
                </Badge>
              </Button>
              <Button
                variant={historyTypeFilter === "invoices" ? "default" : "outline"}
                size="sm"
                onClick={() => setHistoryTypeFilter("invoices")}
                className="rounded-full text-xs h-8 gap-1.5 text-teal-600 dark:text-teal-400"
              >
                Invoices
                <Badge variant="secondary" className="px-1.5 py-0 text-[10px] ml-1">
                  {(historyData?.invHistory || []).length}
                </Badge>
              </Button>
              <Button
                variant={historyTypeFilter === "rateContracts" ? "default" : "outline"}
                size="sm"
                onClick={() => setHistoryTypeFilter("rateContracts")}
                className="rounded-full text-xs h-8 gap-1.5 text-violet-600 dark:text-violet-400"
              >
                Rate Contracts
                <Badge variant="secondary" className="px-1.5 py-0 text-[10px] ml-1">
                  {(historyData?.rcHistory || []).length}
                </Badge>
              </Button>
            </div>

            {/* Content List */}
            {(() => {
              // historyPage keeps type order (PRs, CS, POs, invoices, RCs); split the page back by type.
              const ofKind = (k: string) =>
                historyPage.pageItems.filter((i) => i.kind === k).map((i) => i.row);
              const prs = ofKind("pr");
              const css = ofKind("cs");
              const pos = ofKind("po");
              const invs = ofKind("inv");
              const rcs = ofKind("rc");

              if (historyPage.controls.totalItems === 0) {
                return (
                  <Card className="p-8 text-center border-slate-100">
                    <div className="flex flex-col items-center justify-center py-6">
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        className="w-12 h-12 mb-3 text-slate-300"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={1.5}
                          d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
                        />
                      </svg>
                      <p className="text-base font-semibold text-slate-500">No data found</p>
                      <p className="text-sm text-slate-400 mt-1">
                        No approval history found for your role or department yet.
                      </p>
                    </div>
                  </Card>
                );
              }

              return (
                <div className="space-y-3">
                  {/* PRs */}
                  {prs.map((pr: any) => {
                    const isApproved = pr.status === "approved";
                    const isRejected = pr.status === "rejected";
                    return (
                      <Card
                        key={`pr-${pr.id}`}
                        className="border border-slate-200 dark:border-slate-800"
                      >
                        <CardHeader className="p-4 pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge className="bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                                PR
                              </Badge>
                              <span className="font-mono font-bold whitespace-nowrap">
                                {pr.pr_number}
                              </span>
                              <Badge variant="outline">{categoryLabel(pr.category)}</Badge>
                              <Badge
                                variant={
                                  isApproved ? "default" : isRejected ? "destructive" : "secondary"
                                }
                                className={isApproved ? "bg-emerald-600 text-white" : ""}
                              >
                                {statusLabel(pr.status)}
                              </Badge>
                            </div>
                            <p className="text-xs text-slate-500 mt-1">
                              Dept: {pr.departments?.name || "Academic"} • Est. Value: ₹
                              {Number(pr.estimated_value).toLocaleString("en-IN")}
                              {pr.updated_at &&
                                ` • Updated: ${new Date(pr.updated_at).toLocaleDateString()}`}
                            </p>
                          </div>
                        </CardHeader>
                        <CardContent className="p-4 pt-1 text-xs space-y-1">
                          {pr.justification && (
                            <p className="text-slate-600 dark:text-slate-300">
                              <span className="font-medium">Justification: </span>
                              {pr.justification}
                            </p>
                          )}
                          {pr.routing_reason && (
                            <p className="text-slate-500">
                              <span className="font-medium">Routing: </span>
                              {pr.routing_reason}
                            </p>
                          )}
                        </CardContent>
                      </Card>
                    );
                  })}

                  {/* CS */}
                  {css.map((cs: any) => {
                    const isApproved = cs.status === "approved";
                    const isRejected = cs.status === "rejected";
                    return (
                      <Card
                        key={`cs-${cs.id}`}
                        className="border border-slate-200 dark:border-slate-800"
                      >
                        <CardHeader className="p-4 pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                                CS
                              </Badge>
                              <span className="font-mono font-bold whitespace-nowrap">
                                {cs.cs_number}
                              </span>
                              <Badge
                                variant={
                                  isApproved ? "default" : isRejected ? "destructive" : "secondary"
                                }
                                className={isApproved ? "bg-emerald-600 text-white" : ""}
                              >
                                {statusLabel(cs.status)}
                              </Badge>
                            </div>
                            <p className="text-xs text-slate-500 mt-1">
                              RFQ: {cs.rfqs?.rfq_number || "—"} • Recommended Total: ₹
                              {Number(cs.recommended_total || 0).toLocaleString("en-IN")}
                              {cs.updated_at &&
                                ` • Updated: ${new Date(cs.updated_at).toLocaleDateString()}`}
                            </p>
                          </div>
                        </CardHeader>
                        {cs.remarks && (
                          <CardContent className="p-4 pt-1 text-xs">
                            <p className="text-slate-600 dark:text-slate-300">
                              <span className="font-medium">Remarks: </span>
                              {cs.remarks}
                            </p>
                          </CardContent>
                        )}
                      </Card>
                    );
                  })}

                  {/* POs */}
                  {pos.map((po: any) => {
                    return (
                      <Card
                        key={`po-${po.id}`}
                        className="border border-slate-200 dark:border-slate-800"
                      >
                        <CardHeader className="p-4 pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge className="bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300">
                                PO
                              </Badge>
                              <span className="font-mono font-bold whitespace-nowrap">
                                {po.po_number}
                              </span>
                              <Badge variant="outline">{po.vendors?.name || "Vendor"}</Badge>
                              <Badge
                                variant={po.status === "issued" ? "default" : "secondary"}
                                className={po.status === "issued" ? "bg-indigo-600 text-white" : ""}
                              >
                                {statusLabel(po.status)}
                              </Badge>
                            </div>
                            <p className="text-xs text-slate-500 mt-1">
                              Total Value: ₹{Number(po.total_value).toLocaleString("en-IN")} • PR
                              Ref: {po.purchase_requisitions?.pr_number || "Direct"}
                              {po.updated_at &&
                                ` • Updated: ${new Date(po.updated_at).toLocaleDateString()}`}
                            </p>
                          </div>
                        </CardHeader>
                        {po.scope_of_supply && (
                          <CardContent className="p-4 pt-1 text-xs">
                            <p className="text-slate-600 dark:text-slate-300">
                              <span className="font-medium">Scope: </span>
                              {po.scope_of_supply}
                            </p>
                          </CardContent>
                        )}
                      </Card>
                    );
                  })}

                  {/* Invoices */}
                  {invs.map((inv: any) => {
                    return (
                      <Card
                        key={`inv-${inv.id}`}
                        className="border border-slate-200 dark:border-slate-800"
                      >
                        <CardHeader className="p-4 pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge className="bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300">
                                Invoice
                              </Badge>
                              <span className="font-mono font-bold whitespace-nowrap">
                                {inv.invoice_number}
                              </span>
                              <Badge variant="outline">{inv.vendors?.name || "Vendor"}</Badge>
                              <Badge
                                variant={inv.match_status === "paid" ? "default" : "secondary"}
                                className={
                                  inv.match_status === "paid" ? "bg-emerald-600 text-white" : ""
                                }
                              >
                                {statusLabel(inv.match_status)}
                              </Badge>
                            </div>
                            <p className="text-xs text-slate-500 mt-1">
                              PO: {inv.purchase_orders?.po_number || "—"} • Amount: ₹
                              {Number(inv.invoice_amount).toLocaleString("en-IN")}
                              {inv.updated_at &&
                                ` • Updated: ${new Date(inv.updated_at).toLocaleDateString()}`}
                            </p>
                          </div>
                        </CardHeader>
                      </Card>
                    );
                  })}

                  {/* Rate Contracts */}
                  {rcs.map((rc: any) => {
                    const isApproved = rc.status === "active";
                    const isRejected = rc.status === "rejected";
                    return (
                      <Card
                        key={`rc-${rc.id}`}
                        className="border border-slate-200 dark:border-slate-800"
                      >
                        <CardHeader className="p-4 pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge className="bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300">
                                Rate Contract
                              </Badge>
                              <span className="font-mono font-bold whitespace-nowrap">
                                {rc.contract_number}
                              </span>
                              {rc.vendors?.name && (
                                <Badge variant="outline">{rc.vendors.name}</Badge>
                              )}
                              <Badge
                                variant={
                                  isApproved ? "default" : isRejected ? "destructive" : "secondary"
                                }
                                className={isApproved ? "bg-emerald-600 text-white" : ""}
                              >
                                {isApproved
                                  ? "Approved"
                                  : isRejected
                                    ? "Rejected"
                                    : statusLabel(rc.status)}
                              </Badge>
                              {rc.rfqs?.rfq_number && (
                                <Badge variant="secondary">From {rc.rfqs.rfq_number}</Badge>
                              )}
                            </div>
                            <p className="text-xs text-slate-500 mt-1">
                              {rc.title} • Valid {rc.valid_from} to {rc.valid_to}
                              {(rc.approved_at || rc.updated_at) &&
                                ` • Decided: ${new Date(rc.approved_at || rc.updated_at).toLocaleDateString()}`}
                            </p>
                          </div>
                        </CardHeader>
                        <CardContent className="p-4 pt-1 text-xs space-y-1">
                          <div className="flex flex-wrap gap-x-4 gap-y-1">
                            {(rc.approved_rates_json || []).map((r: any, i: number) => (
                              <span key={i}>
                                {r.description}:{" "}
                                <span className="font-mono font-semibold">
                                  ₹{Number(r.rate).toLocaleString("en-IN")}
                                </span>
                                /{r.unit}
                                {rc.vendors?.name && (
                                  <span className="text-slate-600 dark:text-slate-400 font-normal ml-1">
                                    ({rc.vendors.name})
                                  </span>
                                )}
                              </span>
                            ))}
                          </div>
                          {rc.decision_remarks && (
                            <p className="text-slate-600 dark:text-slate-300">
                              <span className="font-medium">Remarks: </span>
                              {rc.decision_remarks}
                            </p>
                          )}
                        </CardContent>
                      </Card>
                    );
                  })}
                  <PaginationControls {...historyPage.controls} />
                </div>
              );
            })()}
          </TabsContent>
        </Tabs>

        {/* Action Remarks Modal */}
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>
                {dialogType.includes("approve")
                  ? "Approve Item"
                  : dialogType === "pr_send_back"
                    ? "Send PR Back for Revision"
                    : dialogType.includes("reject")
                      ? "Reject Item"
                      : "Escalate Item"}
              </DialogTitle>
              <DialogDescription>
                Record your authorization decision and remarks in the audit trail.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 py-2">
              <Label className="flex items-center justify-between">
                <span>Remarks / Observations</span>
                {(dialogType.includes("reject") || dialogType === "pr_send_back") && (
                  <span className="text-xs text-red-500 font-semibold">
                    {dialogType === "pr_send_back"
                      ? "(Mandatory for Send Back)"
                      : "(Mandatory for Rejection)"}
                  </span>
                )}
              </Label>
              <Textarea
                placeholder={
                  dialogType === "pr_send_back"
                    ? "Explain what needs to be changed or corrected..."
                    : dialogType.includes("reject")
                      ? "Enter required reason for rejection..."
                      : "Enter audit remarks (optional)..."
                }
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                rows={3}
                className={
                  (dialogType.includes("reject") || dialogType === "pr_send_back") && !remarks.trim()
                    ? "border-red-300 focus-visible:ring-red-400"
                    : ""
                }
              />
              {(dialogType.includes("reject") || dialogType === "pr_send_back") && !remarks.trim() && (
                <p className="text-xs text-red-500">
                  {dialogType === "pr_send_back"
                    ? "Revision notes are required before sending the PR back."
                    : "A written reason is required before confirming rejection."}
                </p>
              )}
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={handleExecuteAction}
                disabled={
                  acting ||
                  ((dialogType.includes("reject") || dialogType === "pr_send_back") &&
                    !remarks.trim())
                }
                className={
                  dialogType.includes("reject")
                    ? "border border-rose-200 bg-rose-50/70 text-rose-700 hover:bg-rose-100 hover:text-rose-900 hover:border-rose-300 rounded-full font-semibold"
                    : "bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-semibold"
                }
              >
                {acting ? "Processing..." : "Confirm"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Layout>
  );
}
