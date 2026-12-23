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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { PaginationControls } from "@/components/PaginationControls";
import { usePagedList } from "@/hooks/use-paged-list";
import {
  getSystemAuditLogs,
  type AuditLogEntry,
} from "@/lib/procurement/auditLogs.functions";
import { FileSpreadsheet, Search, ShieldCheck } from "lucide-react";

const MODULES = ["all", "PR", "RFQ", "CS", "PO", "GRN", "Invoice", "Payment", "Emergency", "Vendor", "System"];

function actionBadge(action: string) {
  const a = action.toLowerCase();
  if (a.includes("approved") || a.includes("paid") || a.includes("accepted")) {
    return (
      <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950 dark:text-emerald-300">
        {action}
      </Badge>
    );
  }
  if (a.includes("reject") || a.includes("debar") || a.includes("hold")) {
    return (
      <Badge className="bg-red-100 text-red-800 hover:bg-red-100 dark:bg-red-950 dark:text-red-300">
        {action}
      </Badge>
    );
  }
  return <Badge variant="secondary">{action}</Badge>;
}

function fmtDateTime(iso: string) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function AuditLogs() {
  const { toast } = useToast();
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [moduleFilter, setModuleFilter] = useState("all");
  const [actionFilter, setActionFilter] = useState("all");
  const [search, setSearch] = useState("");

  const loadLogs = async (fromVal: string, toVal: string) => {
    setLoading(true);
    try {
      const res = await (getSystemAuditLogs as any)({
        data: { fromDate: fromVal || null, toDate: toVal || null },
      });
      if (!res?.ok) {
        toast({
          title: "Access / Load Error",
          description: res?.error || "Failed to load audit logs.",
          variant: "destructive",
        });
        setLogs([]);
      } else {
        setLogs(res.logs || []);
      }
    } catch (e: any) {
      toast({
        title: "Error",
        description: e?.message || "Failed to load audit logs.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs(fromDate, toDate);
  }, [fromDate, toDate]);

  const actionOptions = useMemo(
    () => Array.from(new Set(logs.map((l) => l.action))).sort(),
    [logs],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (moduleFilter !== "all" && l.module !== moduleFilter) return false;
      if (actionFilter !== "all" && l.action !== actionFilter) return false;
      if (!q) return true;
      return (
        l.documentNumber.toLowerCase().includes(q) ||
        l.actorName.toLowerCase().includes(q) ||
        l.actorEmail.toLowerCase().includes(q) ||
        l.actorRole.toLowerCase().includes(q) ||
        l.details.toLowerCase().includes(q)
      );
    });
  }, [logs, moduleFilter, actionFilter, search]);

  const paged = usePagedList(filtered);

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filtered.map((l) => ({
          Timestamp: fmtDateTime(l.timestamp),
          ISO_Date: l.timestamp,
          Module: l.module,
          Action: l.action,
          Document_Or_Entity: l.documentNumber,
          Actor_Name: l.actorName,
          Actor_Email: l.actorEmail,
          Actor_Role: l.actorRole,
          Details: l.details,
        })),
      ),
      "System Audit Logs",
    );
    const suffix = fromDate || toDate ? `${fromDate || "start"}_to_${toDate || "now"}` : "All";
    XLSX.writeFile(wb, `AMC_System_Audit_Logs_${suffix}.xlsx`);
    toast({
      title: "Excel Exported",
      description: `Downloaded ${filtered.length} audit log entries.`,
    });
  };

  return (
    <Layout>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ShieldCheck className="h-6 w-6 text-indigo-600" />
              System Audit Logs
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Complete chronological audit trail of approvals, rejections, issuances, receipts, payments, and vendor actions.
            </p>
          </div>
          <Button
            onClick={handleExportExcel}
            disabled={loading || filtered.length === 0}
            className="gap-2 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-semibold self-start sm:self-auto"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Export Excel (.xlsx)
          </Button>
        </div>

        {/* Filters */}
        <Card>
          <CardContent className="pt-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
              <div className="space-y-1.5 sm:col-span-2 lg:col-span-2">
                <Label>Search</Label>
                <div className="relative">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                  <Input
                    placeholder="Doc #, user, email, role, details..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="pl-8"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Module</Label>
                <Select value={moduleFilter} onValueChange={setModuleFilter}>
                  <SelectTrigger>
                    <SelectValue placeholder="All Modules" />
                  </SelectTrigger>
                  <SelectContent>
                    {MODULES.map((m) => (
                      <SelectItem key={m} value={m}>
                        {m === "all" ? "All Modules" : m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Action</Label>
                <Select value={actionFilter} onValueChange={setActionFilter}>
                  <SelectTrigger>
                    <SelectValue placeholder="All Actions" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Actions</SelectItem>
                    {actionOptions.map((a) => (
                      <SelectItem key={a} value={a}>
                        {a}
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
                        description: "From date cannot be after To date.",
                      });
                      return;
                    }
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
                        description: "To date cannot be before From date.",
                      });
                      return;
                    }
                    setToDate(val);
                  }}
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Logs Table / Cards */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Audit Trail ({filtered.length} events)</CardTitle>
            <CardDescription>
              Ordered newest first. Use date, module, or action filters before exporting to Excel.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {loading ? (
              <div className="py-12 text-center text-sm text-slate-500">
                Loading system audit logs...
              </div>
            ) : filtered.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500">
                No audit events match the selected filters.
              </div>
            ) : (
              <>
                {/* Mobile Card View */}
                <div className="space-y-3 md:hidden">
                  {paged.pageItems.map((l) => (
                    <div
                      key={l.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2 bg-white dark:bg-slate-950 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {l.documentNumber}
                        </span>
                        {actionBadge(l.action)}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-slate-500">
                        <Badge variant="outline" className="text-[10px]">
                          {l.module}
                        </Badge>
                        <span>• {fmtDateTime(l.timestamp)}</span>
                      </div>
                      <div className="text-slate-700 dark:text-slate-300">
                        <span className="font-medium">{l.actorName}</span>{" "}
                        <span className="text-slate-500">({l.actorRole})</span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-400">{l.details}</p>
                    </div>
                  ))}
                </div>

                {/* Desktop Table View */}
                <div className="hidden md:block rounded-md border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="whitespace-nowrap">Date &amp; Time</TableHead>
                        <TableHead className="whitespace-nowrap">Module</TableHead>
                        <TableHead className="whitespace-nowrap">Action</TableHead>
                        <TableHead className="whitespace-nowrap">Document</TableHead>
                        <TableHead>Actor</TableHead>
                        <TableHead className="whitespace-nowrap">Role</TableHead>
                        <TableHead>Details / Remarks</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {paged.pageItems.map((l) => (
                        <TableRow key={l.id}>
                          <TableCell className="whitespace-nowrap text-xs text-slate-600 dark:text-slate-300">
                            {fmtDateTime(l.timestamp)}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            <Badge variant="outline" className="text-xs">
                              {l.module}
                            </Badge>
                          </TableCell>
                          <TableCell className="whitespace-nowrap">{actionBadge(l.action)}</TableCell>
                          <TableCell className="font-mono font-medium whitespace-nowrap text-xs">
                            {l.documentNumber}
                          </TableCell>
                          <TableCell>
                            <div className="font-medium text-xs text-slate-900 dark:text-slate-100">
                              {l.actorName}
                            </div>
                            {l.actorEmail && (
                              <div className="text-[11px] text-slate-500">{l.actorEmail}</div>
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs text-slate-600 dark:text-slate-300">
                            {l.actorRole}
                          </TableCell>
                          <TableCell className="text-xs text-slate-600 dark:text-slate-300 max-w-md">
                            {l.details}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                <PaginationControls {...paged.controls} />
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}
