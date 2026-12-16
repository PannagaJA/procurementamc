import { useEffect, useMemo, useState } from "react";
import { parse } from "date-fns";
import * as XLSX from "xlsx";
import Layout from "@/components/Layout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { getProcurementReportData } from "@/lib/procurement/reports.functions";
import {
  AlertTriangle,
  FileSpreadsheet,
  FileText,
  Receipt,
  ShoppingCart,
} from "lucide-react";

const FY_OPTIONS = [
  { value: "all", label: "All Financial Years", from: "", to: "" },
  { value: "2026-27", label: "FY 2026–27 (Apr 2026 – Mar 2027)", from: "2026-04-01", to: "2027-03-31" },
  { value: "2025-26", label: "FY 2025–26 (Apr 2025 – Mar 2026)", from: "2025-04-01", to: "2026-03-31" },
  { value: "2024-25", label: "FY 2024–25 (Apr 2024 – Mar 2025)", from: "2024-04-01", to: "2025-03-31" },
];

const inr = (v: unknown) => `₹${Number(v || 0).toLocaleString("en-IN")}`;
const dstr = (iso: string | null | undefined) => (iso ? String(iso).slice(0, 10) : "—");

export default function ProcurementReports() {
  const { toast } = useToast();
  const [fy, setFy] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [statusFilters, setStatusFilters] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);

  const [prs, setPrs] = useState<any[]>([]);
  const [rfqs, setRfqs] = useState<any[]>([]);
  const [css, setCss] = useState<any[]>([]);
  const [pos, setPos] = useState<any[]>([]);
  const [grns, setGrns] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [emergency, setEmergency] = useState<any[]>([]);
  const [vendors, setVendors] = useState<any[]>([]);

  const loadData = async (fromVal: string, toVal: string) => {
    setLoading(true);
    try {
      const res = await (getProcurementReportData as any)({
        data: { fromDate: fromVal || null, toDate: toVal || null },
      });
      if (!res?.ok) {
        toast({
          title: "Error loading report data",
          description: res?.error || "Access denied or query failed.",
          variant: "destructive",
        });
        return;
      }
      setPrs(res.prs || []);
      setRfqs(res.rfqs || []);
      setCss(res.css || []);
      setPos(res.pos || []);
      setGrns(res.grns || []);
      setInvoices(res.invoices || []);
      setEmergency(res.emergency || []);
      setVendors(res.vendors || []);
    } catch (e: any) {
      toast({
        title: "Error",
        description: e?.message || "Failed to load reports.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(fromDate, toDate);
  }, [fromDate, toDate]);

  const handleFyChange = (val: string) => {
    setFy(val);
    const opt = FY_OPTIONS.find((o) => o.value === val);
    setFromDate(opt?.from ?? "");
    setToDate(opt?.to ?? "");
  };

  const getStatus = (tab: string) => statusFilters[tab] ?? "all";
  const setTabStatus = (tab: string, val: string) =>
    setStatusFilters((prev) => ({ ...prev, [tab]: val }));

  const filterByStatus = (items: any[], tab: string, field: string) => {
    const s = getStatus(tab);
    return s === "all" ? items : items.filter((i) => String(i?.[field] ?? "") === s);
  };

  const uniqueStatuses = (items: any[], field: string) =>
    Array.from(new Set(items.map((i) => String(i?.[field] ?? "")).filter(Boolean))).sort();

  const fPrs = useMemo(() => filterByStatus(prs, "prs", "status"), [prs, statusFilters]);
  const fRfqs = useMemo(() => filterByStatus(rfqs, "rfqs", "status"), [rfqs, statusFilters]);
  const fCss = useMemo(() => filterByStatus(css, "cs", "status"), [css, statusFilters]);
  const fPos = useMemo(() => filterByStatus(pos, "pos", "status"), [pos, statusFilters]);
  const fGrns = useMemo(() => filterByStatus(grns, "grns", "status"), [grns, statusFilters]);
  const fInvoices = useMemo(
    () => filterByStatus(invoices, "invoices", "match_status"),
    [invoices, statusFilters],
  );
  const fEmergency = useMemo(
    () => filterByStatus(emergency, "emergency", "evp_approval_status"),
    [emergency, statusFilters],
  );
  const fVendors = useMemo(
    () => filterByStatus(vendors, "vendors", "status"),
    [vendors, statusFilters],
  );

  const StatusFilterBar = ({
    tab,
    items,
    field,
  }: {
    tab: string;
    items: any[];
    field: string;
  }) => {
    const options = uniqueStatuses(items, field);
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <span className="text-xs text-slate-500">
          Showing {filterByStatus(items, tab, field).length} of {items.length} records
        </span>
        <Select value={getStatus(tab)} onValueChange={(v) => setTabStatus(tab, v)}>
          <SelectTrigger className="w-48 h-8 text-xs">
            <SelectValue placeholder="Filter by status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            {options.map((opt) => (
              <SelectItem key={opt} value={opt}>
                {opt.replace(/_/g, " ")}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  };

  const totals = useMemo(() => {
    const prValue = fPrs.reduce((s, r) => s + Number(r.estimated_value || 0), 0);
    const poValue = fPos.reduce((s, r) => s + Number(r.total_amount || 0), 0);
    const invValue = fInvoices.reduce((s, r) => s + Number(r.invoice_amount || 0), 0);
    const paidValue = fInvoices
      .filter((r) => r.match_status === "paid")
      .reduce((s, r) => s + Number(r.approved_amount ?? r.invoice_amount ?? 0), 0);
    const epValue = fEmergency
      .filter((r) => r.evp_approval_status !== "rejected")
      .reduce((s, r) => s + Number(r.estimated_cost || 0), 0);
    return { prValue, poValue, invValue, paidValue, epValue };
  }, [fPrs, fPos, fInvoices, fEmergency]);

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();

    const summaryRows = [
      {
        Metric: "Report Filter",
        Count: fy === "all" ? "Custom / All" : fy,
        Amount_INR: `${fromDate || "Start"} to ${toDate || "Present"}`,
      },
      {
        Metric: "Purchase Requisitions (PR)",
        Status_Filter: getStatus("prs"),
        Count: fPrs.length,
        Amount_INR: totals.prValue,
      },
      { Metric: "RFQs & Solicitations", Status_Filter: getStatus("rfqs"), Count: fRfqs.length, Amount_INR: "" },
      { Metric: "Comparative Statements (CS)", Status_Filter: getStatus("cs"), Count: fCss.length, Amount_INR: "" },
      { Metric: "Purchase Orders (PO)", Status_Filter: getStatus("pos"), Count: fPos.length, Amount_INR: totals.poValue },
      { Metric: "Goods Receipt Notes (GRN)", Status_Filter: getStatus("grns"), Count: fGrns.length, Amount_INR: "" },
      { Metric: "Invoices Logged", Status_Filter: getStatus("invoices"), Count: fInvoices.length, Amount_INR: totals.invValue },
      {
        Metric: "Invoices Paid",
        Status_Filter: getStatus("invoices"),
        Count: fInvoices.filter((i) => i.match_status === "paid").length,
        Amount_INR: totals.paidValue,
      },
      { Metric: "Emergency Procurements", Status_Filter: getStatus("emergency"), Count: fEmergency.length, Amount_INR: totals.epValue },
      { Metric: "Vendors in Master", Status_Filter: getStatus("vendors"), Count: fVendors.length, Amount_INR: "" },
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), "Summary");

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        fPrs.map((r) => ({
          PR_Number: r.pr_number,
          Date: dstr(r.created_at),
          Department: r.departments?.name || "—",
          Category: r.category,
          Scope: r.scope,
          Estimated_Value_INR: Number(r.estimated_value || 0),
          Status: r.status,
          Approver_Role: r.current_approver_role || "—",
        })),
      ),
      "Purchase Requisitions",
    );

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        fRfqs.map((r) => ({
          RFQ_Number: r.rfq_number,
          PR_Number: r.purchase_requisitions?.pr_number || "—",
          Date: dstr(r.created_at),
          Deadline: dstr(r.response_deadline),
          Purpose: r.purpose || "standard",
          Invited_Vendors: r.rfq_vendors?.length || 0,
          Quotes_Received: r.quotation_lines?.length || 0,
          Status: r.status,
        })),
      ),
      "RFQs",
    );

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        fCss.map((r) => ({
          CS_Number: r.cs_number,
          RFQ_Number: r.rfqs?.rfq_number || "—",
          Date: dstr(r.created_at),
          Recommended_Vendor: r.recommended_vendor_name || "—",
          Total_Value_INR: Number(r.total_amount || r.recommended_total || 0),
          Status: r.status,
          Approved_On: dstr(r.approved_at),
        })),
      ),
      "Comparative Statements",
    );

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        fPos.map((r) => ({
          PO_Number: r.po_number,
          PR_Number: r.purchase_requisitions?.pr_number || "—",
          Vendor: r.vendors?.name || "—",
          Date: dstr(r.created_at),
          Subtotal_INR: Number(r.subtotal || 0),
          Tax_INR: Number(r.tax_amount || 0),
          Total_Amount_INR: Number(r.total_amount || 0),
          Status: r.status,
          Approved_On: dstr(r.approved_at),
        })),
      ),
      "Purchase Orders",
    );

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        fGrns.map((r) => ({
          GRN_Number: r.grn_number,
          PO_Number: r.purchase_orders?.po_number || "—",
          Date: dstr(r.created_at),
          Received_Value_INR: Number(r.received_value || 0),
          Accepted_Value_INR: Number(r.accepted_value || 0),
          Status: r.status,
        })),
      ),
      "GRNs",
    );

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        fInvoices.map((r) => ({
          Invoice_Number: r.invoice_number,
          PO_Number: r.purchase_orders?.po_number || "—",
          Vendor: r.vendors?.name || "—",
          Date: dstr(r.created_at),
          Invoice_Amount_INR: Number(r.invoice_amount || 0),
          Approved_Amount_INR: Number(r.approved_amount ?? r.invoice_amount ?? 0),
          Match_Status: r.match_status,
          Payment_Ref: r.payment_ref || "—",
          Paid_Date: dstr(r.paid_at),
        })),
      ),
      "Invoices & Payments",
    );

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        fEmergency.map((r) => ({
          Emergency_Number: r.emergency_number || "—",
          Department: r.departments?.name || "—",
          Date: dstr(r.created_at),
          Financial_Year: r.financial_year || "—",
          Description: r.description,
          Estimated_Cost_INR: Number(r.estimated_cost || 0),
          EVP_Status: r.evp_approval_status,
        })),
      ),
      "Emergency",
    );

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        fVendors.map((v) => ({
          Vendor_Name: v.name,
          Status: v.status,
          GST_Number: v.gst_number || "—",
          PAN_Number: v.pan_number || "—",
          Email: v.bank_details_json?.email || "—",
          Phone: v.bank_details_json?.phone || "—",
          Empanelled_On: dstr(v.empanelled_on),
          Valid_Till: dstr(v.empanelment_expiry),
        })),
      ),
      "Vendors",
    );

    const suffix = fy !== "all" ? `FY_${fy}` : fromDate || toDate ? `${fromDate || "start"}_to_${toDate || "now"}` : "All";
    XLSX.writeFile(wb, `AMC_Procurement_Report_${suffix}.xlsx`);
    toast({
      title: "Excel Exported",
      description: `Downloaded multi-sheet report (${suffix}) with 9 sheets.`,
    });
  };

  return (
    <Layout>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Procurement Reports &amp; Excel Export
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Filter all procurement records by Financial Year or date range and export a multi-sheet Excel workbook.
            </p>
          </div>
          <Button
            onClick={handleExportExcel}
            disabled={loading}
            className="gap-2 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-semibold self-start sm:self-auto"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Export Multi-Sheet Excel (.xlsx)
          </Button>
        </div>

        {/* Date / FY Filters */}
        <Card>
          <CardContent className="pt-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
              <div className="space-y-1.5">
                <Label>Financial Year</Label>
                <Select value={fy} onValueChange={handleFyChange}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select Financial Year" />
                  </SelectTrigger>
                  <SelectContent>
                    {FY_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>From Date</Label>
                <DatePicker
                  value={fromDate}
                  maxDate={toDate ? parse(toDate, "yyyy-MM-dd", new Date()) : undefined}
                  placeholder="From date"
                  onChange={(val) => {
                    if (val && toDate && val > toDate) {
                      toast({
                        variant: "destructive",
                        title: "Invalid date range",
                        description: "From Date cannot be after To Date.",
                      });
                      return;
                    }
                    setFy("all");
                    setFromDate(val);
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <Label>To Date</Label>
                <DatePicker
                  value={toDate}
                  minDate={fromDate ? parse(fromDate, "yyyy-MM-dd", new Date()) : undefined}
                  placeholder="To date"
                  onChange={(val) => {
                    if (val && fromDate && val < fromDate) {
                      toast({
                        variant: "destructive",
                        title: "Invalid date range",
                        description: "To Date cannot be before From Date.",
                      });
                      return;
                    }
                    setFy("all");
                    setToDate(val);
                  }}
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-slate-500">
                Purchase Requisitions
              </CardTitle>
              <FileText className="h-4 w-4 text-indigo-600" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{prs.length}</div>
              <p className="text-xs text-slate-500 mt-1">Est. {inr(totals.prValue)}</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-slate-500">Purchase Orders</CardTitle>
              <ShoppingCart className="h-4 w-4 text-blue-600" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{pos.length}</div>
              <p className="text-xs text-slate-500 mt-1">Committed {inr(totals.poValue)}</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-slate-500">
                Invoices &amp; Payments
              </CardTitle>
              <Receipt className="h-4 w-4 text-emerald-600" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{invoices.length}</div>
              <p className="text-xs text-slate-500 mt-1">Paid {inr(totals.paidValue)}</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-slate-500">
                Emergency Spend
              </CardTitle>
              <AlertTriangle className="h-4 w-4 text-amber-600" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{emergency.length}</div>
              <p className="text-xs text-slate-500 mt-1">Total {inr(totals.epValue)}</p>
            </CardContent>
          </Card>
        </div>

        {/* Tabbed Preview */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Module Data Preview</CardTitle>
            <CardDescription>
              Each tab below exports as its own formatted sheet in the Excel workbook.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Tabs defaultValue="prs" className="space-y-4">
              <div className="overflow-x-auto pb-1">
                <TabsList className="inline-flex w-max">
                  <TabsTrigger value="prs">PRs ({prs.length})</TabsTrigger>
                  <TabsTrigger value="rfqs">RFQs ({rfqs.length})</TabsTrigger>
                  <TabsTrigger value="cs">CS ({css.length})</TabsTrigger>
                  <TabsTrigger value="pos">POs ({pos.length})</TabsTrigger>
                  <TabsTrigger value="grns">GRNs ({grns.length})</TabsTrigger>
                  <TabsTrigger value="invoices">Invoices ({invoices.length})</TabsTrigger>
                  <TabsTrigger value="emergency">Emergency ({emergency.length})</TabsTrigger>
                  <TabsTrigger value="vendors">Vendors ({vendors.length})</TabsTrigger>
                </TabsList>
              </div>

              <TabsContent value="prs">
                <StatusFilterBar tab="prs" items={prs} field="status" />
                <div className="rounded-md border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>PR #</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Department</TableHead>
                        <TableHead>Category</TableHead>
                        <TableHead className="text-right">Est. Value</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {fPrs.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell className="font-medium whitespace-nowrap">{r.pr_number}</TableCell>
                          <TableCell className="whitespace-nowrap">{dstr(r.created_at)}</TableCell>
                          <TableCell>{r.departments?.name || "—"}</TableCell>
                          <TableCell>{r.category}</TableCell>
                          <TableCell className="text-right whitespace-nowrap">
                            {inr(r.estimated_value)}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline">{r.status}</Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </TabsContent>

              <TabsContent value="rfqs">
                <StatusFilterBar tab="rfqs" items={rfqs} field="status" />
                <div className="rounded-md border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>RFQ #</TableHead>
                        <TableHead>PR #</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Deadline</TableHead>
                        <TableHead className="text-right">Invited</TableHead>
                        <TableHead className="text-right">Quotes</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {fRfqs.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell className="font-medium whitespace-nowrap">{r.rfq_number}</TableCell>
                          <TableCell className="whitespace-nowrap">
                            {r.purchase_requisitions?.pr_number || "—"}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">{dstr(r.created_at)}</TableCell>
                          <TableCell className="whitespace-nowrap">
                            {dstr(r.response_deadline)}
                          </TableCell>
                          <TableCell className="text-right">{r.rfq_vendors?.length || 0}</TableCell>
                          <TableCell className="text-right">
                            {r.quotation_lines?.length || 0}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline">{r.status}</Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </TabsContent>

              <TabsContent value="cs">
                <StatusFilterBar tab="cs" items={css} field="status" />
                <div className="rounded-md border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>CS #</TableHead>
                        <TableHead>RFQ #</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Recommended Vendor</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {fCss.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell className="font-medium whitespace-nowrap">{r.cs_number}</TableCell>
                          <TableCell className="whitespace-nowrap">
                            {r.rfqs?.rfq_number || "—"}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">{dstr(r.created_at)}</TableCell>
                          <TableCell>{r.recommended_vendor_name}</TableCell>
                          <TableCell>
                            <Badge variant="outline">{r.status}</Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </TabsContent>

              <TabsContent value="pos">
                <StatusFilterBar tab="pos" items={pos} field="status" />
                <div className="rounded-md border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>PO #</TableHead>
                        <TableHead>PR #</TableHead>
                        <TableHead>Vendor</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead className="text-right">Total Amount</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {fPos.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell className="font-medium whitespace-nowrap">{r.po_number}</TableCell>
                          <TableCell className="whitespace-nowrap">
                            {r.purchase_requisitions?.pr_number || "—"}
                          </TableCell>
                          <TableCell>{r.vendors?.name || "—"}</TableCell>
                          <TableCell className="whitespace-nowrap">{dstr(r.created_at)}</TableCell>
                          <TableCell className="text-right whitespace-nowrap">
                            {inr(r.total_amount)}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline">{r.status}</Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </TabsContent>

              <TabsContent value="grns">
                <StatusFilterBar tab="grns" items={grns} field="status" />
                <div className="rounded-md border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>GRN #</TableHead>
                        <TableHead>PO #</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead className="text-right">Accepted Value</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {fGrns.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell className="font-medium whitespace-nowrap">{r.grn_number}</TableCell>
                          <TableCell className="whitespace-nowrap">
                            {r.purchase_orders?.po_number || "—"}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">{dstr(r.created_at)}</TableCell>
                          <TableCell className="text-right whitespace-nowrap">
                            {inr(r.accepted_value)}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline">{r.status}</Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </TabsContent>

              <TabsContent value="invoices">
                <StatusFilterBar tab="invoices" items={invoices} field="match_status" />
                <div className="rounded-md border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Invoice #</TableHead>
                        <TableHead>PO #</TableHead>
                        <TableHead>Vendor</TableHead>
                        <TableHead className="text-right">Invoice Amt</TableHead>
                        <TableHead>Match Status</TableHead>
                        <TableHead>Payment Ref</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {fInvoices.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell className="font-medium whitespace-nowrap">
                            {r.invoice_number}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            {r.purchase_orders?.po_number || "—"}
                          </TableCell>
                          <TableCell>{r.vendors?.name || "—"}</TableCell>
                          <TableCell className="text-right whitespace-nowrap">
                            {inr(r.invoice_amount)}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline">{r.match_status}</Badge>
                          </TableCell>
                          <TableCell className="whitespace-nowrap">{r.payment_ref}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </TabsContent>

              <TabsContent value="emergency">
                <StatusFilterBar tab="emergency" items={emergency} field="evp_approval_status" />
                <div className="rounded-md border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>EP #</TableHead>
                        <TableHead>Department</TableHead>
                        <TableHead>FY</TableHead>
                        <TableHead className="text-right">Est. Cost</TableHead>
                        <TableHead>EVP Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {fEmergency.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell className="font-medium whitespace-nowrap">
                            {r.emergency_number || "—"}
                          </TableCell>
                          <TableCell>{r.departments?.name || "—"}</TableCell>
                          <TableCell className="whitespace-nowrap">{r.financial_year}</TableCell>
                          <TableCell className="text-right whitespace-nowrap">
                            {inr(r.estimated_cost)}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline">{r.evp_approval_status}</Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </TabsContent>

              <TabsContent value="vendors">
                <StatusFilterBar tab="vendors" items={vendors} field="status" />
                <div className="rounded-md border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Vendor Name</TableHead>
                        <TableHead>GST</TableHead>
                        <TableHead>PAN</TableHead>
                        <TableHead>Valid Till</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {fVendors.map((v) => (
                        <TableRow key={v.id}>
                          <TableCell className="font-medium">{v.name}</TableCell>
                          <TableCell className="whitespace-nowrap">{v.gst_number || "—"}</TableCell>
                          <TableCell className="whitespace-nowrap">{v.pan_number || "—"}</TableCell>
                          <TableCell className="whitespace-nowrap">
                            {dstr(v.empanelment_expiry)}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline">{v.status}</Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}
