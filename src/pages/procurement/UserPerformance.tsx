import { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import Layout from "@/components/Layout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import {
  getUserPerformanceMatrix,
  type UserPerformanceRow,
} from "@/lib/procurement/performance.functions";
import { roleLabel } from "@/lib/procurement/labels";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Search,
  Users,
} from "lucide-react";

const ROLE_OPTIONS = [
  { value: "all", label: "All Roles" },
  { value: "hod", label: "HOD" },
  { value: "principal", label: "Principal" },
  { value: "procurement_officer", label: "Procurement Officer" },
  { value: "purchase_committee", label: "Purchase Committee" },
  { value: "director_admin_finance", label: "Director (Admin & Finance)" },
  { value: "evp", label: "EVP" },
  { value: "finance", label: "Finance Officer" },
  { value: "stores", label: "Central Stores" },
  { value: "faculty", label: "Faculty" },
  { value: "admin", label: "Admin" },
];

function performanceBadge(onTimeRate: number | null, totalActions: number) {
  if (totalActions === 0 || onTimeRate === null) {
    return (
      <Badge variant="outline" className="text-xs text-slate-500">
        No Activity
      </Badge>
    );
  }
  if (onTimeRate >= 90) {
    return (
      <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950 dark:text-emerald-300">
        Excellent ({onTimeRate}%)
      </Badge>
    );
  }
  if (onTimeRate >= 70) {
    return (
      <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 dark:bg-amber-950 dark:text-amber-300">
        Good ({onTimeRate}%)
      </Badge>
    );
  }
  return (
    <Badge className="bg-red-100 text-red-800 hover:bg-red-100 dark:bg-red-950 dark:text-red-300">
      Needs Attention ({onTimeRate}%)
    </Badge>
  );
}

export default function UserPerformance() {
  const { toast } = useToast();
  const [rows, setRows] = useState<UserPerformanceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [roleFilter, setRoleFilter] = useState("all");
  const [search, setSearch] = useState("");

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await (getUserPerformanceMatrix as any)();
      if (!res?.ok) {
        toast({
          title: "Access / Load Error",
          description: res?.error || "Failed to load user performance matrix.",
          variant: "destructive",
        });
        setRows([]);
      } else {
        setRows(res.rows || []);
      }
    } catch (e: any) {
      toast({
        title: "Error",
        description: e?.message || "Failed to load user performance matrix.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      const matchesRole = roleFilter === "all" || r.roles.includes(roleFilter);
      const matchesQuery =
        !q ||
        r.fullName.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        (r.departmentName ?? "").toLowerCase().includes(q);
      return matchesRole && matchesQuery;
    });
  }, [rows, roleFilter, search]);

  const summary = useMemo(() => {
    const totalUsers = filtered.length;
    const totalActions = filtered.reduce((s, r) => s + r.totalActions, 0);
    const activeTurnaround = filtered.filter((r) => r.avgTurnaroundDays !== null);
    const avgDays =
      activeTurnaround.length > 0
        ? (
            activeTurnaround.reduce((s, r) => s + (r.avgTurnaroundDays ?? 0), 0) /
            activeTurnaround.length
          ).toFixed(1)
        : "—";
    const activeSla = filtered.filter((r) => r.onTimeRate !== null);
    const avgSla =
      activeSla.length > 0
        ? Math.round(activeSla.reduce((s, r) => s + (r.onTimeRate ?? 0), 0) / activeSla.length)
        : null;
    const totalOverdue = filtered.reduce((s, r) => s + r.overdueCount, 0);
    return { totalUsers, totalActions, avgDays, avgSla, totalOverdue };
  }, [filtered]);

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        filtered.map((r) => ({
          Name: r.fullName,
          Email: r.email,
          Roles: r.roles.map(roleLabel).join(", "),
          Department: r.departmentName || "—",
          PR_Approved: r.prApproved,
          PO_Approved: r.poApproved,
          CS_Approved: r.csApproved,
          Rejected: r.rejectedCount,
          Total_Actions: r.totalActions,
          Avg_Working_Days: r.avgTurnaroundDays ?? "—",
          Pending: r.pendingCount,
          Overdue: r.overdueCount,
          On_Time_SLA_Pct: r.onTimeRate !== null ? `${r.onTimeRate}%` : "No Activity",
        })),
      ),
      "User Performance",
    );
    XLSX.writeFile(wb, `AMC_User_Performance_${roleFilter}.xlsx`);
    toast({ title: "Excel Exported", description: "Downloaded user performance matrix." });
  };

  return (
    <Layout>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              User Performance &amp; SLA Matrix
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Track approval volume, working-day turnaround, and overdue queues across roles.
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

        {/* Summary KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-slate-500">Tracked Users</CardTitle>
              <Users className="h-4 w-4 text-indigo-600" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{summary.totalUsers}</div>
              <p className="text-xs text-slate-500 mt-1">Matching current role filter</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-slate-500">
                Total Approval Actions
              </CardTitle>
              <Activity className="h-4 w-4 text-emerald-600" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{summary.totalActions}</div>
              <p className="text-xs text-slate-500 mt-1">PR, PO &amp; CS decisions logged</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-slate-500">
                Avg Turnaround / SLA
              </CardTitle>
              <Clock className="h-4 w-4 text-blue-600" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {summary.avgDays === "—" ? "—" : `${summary.avgDays}d`}
                {summary.avgSla !== null && (
                  <span className="text-sm font-semibold text-emerald-600 ml-2">
                    ({summary.avgSla}% on-time)
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-1">SOP target: PR 2d, PO 1d, CS 2d</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-slate-500">
                Overdue Open Items
              </CardTitle>
              {summary.totalOverdue > 0 ? (
                <AlertTriangle className="h-4 w-4 text-red-600" />
              ) : (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              )}
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{summary.totalOverdue}</div>
              <p className="text-xs text-slate-500 mt-1">Waiting past SOP working-day target</p>
            </CardContent>
          </Card>
        </div>

        {/* Filters & Matrix Table */}
        <Card>
          <CardHeader className="pb-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base">Approver Performance Matrix</CardTitle>
                <CardDescription>
                  Filter by role (e.g. HOD, Principal, EVP) or search by name/department.
                </CardDescription>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5 w-full md:w-auto">
                <div className="relative flex-1 sm:w-64">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                  <Input
                    placeholder="Search user, email, dept..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="pl-8"
                  />
                </div>
                <Select value={roleFilter} onValueChange={setRoleFilter}>
                  <SelectTrigger className="w-full sm:w-52">
                    <SelectValue placeholder="Filter by role" />
                  </SelectTrigger>
                  <SelectContent>
                    {ROLE_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="py-12 text-center text-sm text-slate-500">
                Loading performance matrix...
              </div>
            ) : filtered.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500">
                No users match the selected role or search filter.
              </div>
            ) : (
              <>
                {/* Mobile Card View */}
                <div className="space-y-3 md:hidden">
                  {filtered.map((r) => (
                    <div
                      key={r.userId}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-white dark:bg-slate-950"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                            {r.fullName}
                          </div>
                          <div className="text-xs text-slate-500 truncate">{r.email}</div>
                        </div>
                        <div className="shrink-0">
                          {performanceBadge(r.onTimeRate, r.totalActions + r.overdueCount)}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {r.roles.map((role) => (
                          <Badge key={role} variant="secondary" className="text-[11px]">
                            {roleLabel(role)}
                          </Badge>
                        ))}
                        {r.departmentName && (
                          <span className="text-xs text-slate-500">• {r.departmentName}</span>
                        )}
                      </div>

                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                        <div>
                          <span className="text-slate-400 block">PR / PO / CS</span>
                          <span className="font-semibold">
                            {r.prApproved} / {r.poApproved} / {r.csApproved}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Avg Days</span>
                          <span className="font-semibold">
                            {r.avgTurnaroundDays !== null ? `${r.avgTurnaroundDays}d` : "—"}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Pending</span>
                          <span className="font-semibold">
                            {r.pendingCount}
                            {r.overdueCount > 0 && (
                              <span className="text-red-600 ml-1">({r.overdueCount} late)</span>
                            )}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Table View */}
                <div className="hidden md:block rounded-md border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>User</TableHead>
                        <TableHead>Role(s)</TableHead>
                        <TableHead>Department</TableHead>
                        <TableHead className="text-right whitespace-nowrap">PR</TableHead>
                        <TableHead className="text-right whitespace-nowrap">PO</TableHead>
                        <TableHead className="text-right whitespace-nowrap">CS</TableHead>
                        <TableHead className="text-right whitespace-nowrap">Rejected</TableHead>
                        <TableHead className="text-right whitespace-nowrap">Avg Days</TableHead>
                        <TableHead className="text-right whitespace-nowrap">
                          Pending / Overdue
                        </TableHead>
                        <TableHead className="whitespace-nowrap">SLA Rating</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filtered.map((r) => (
                        <TableRow key={r.userId}>
                          <TableCell className="min-w-[180px]">
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              {r.fullName}
                            </div>
                            <div className="text-xs text-slate-500">{r.email}</div>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1">
                              {r.roles.map((role) => (
                                <Badge
                                  key={role}
                                  variant="secondary"
                                  className="text-[11px] whitespace-nowrap"
                                >
                                  {roleLabel(role)}
                                </Badge>
                              ))}
                            </div>
                          </TableCell>
                          <TableCell className="text-sm text-slate-600 dark:text-slate-300">
                            {r.departmentName || "—"}
                          </TableCell>
                          <TableCell className="text-right font-medium whitespace-nowrap">
                            {r.prApproved}
                          </TableCell>
                          <TableCell className="text-right font-medium whitespace-nowrap">
                            {r.poApproved}
                          </TableCell>
                          <TableCell className="text-right font-medium whitespace-nowrap">
                            {r.csApproved}
                          </TableCell>
                          <TableCell className="text-right text-slate-500 whitespace-nowrap">
                            {r.rejectedCount}
                          </TableCell>
                          <TableCell className="text-right whitespace-nowrap">
                            {r.avgTurnaroundDays !== null ? `${r.avgTurnaroundDays}d` : "—"}
                          </TableCell>
                          <TableCell className="text-right whitespace-nowrap">
                            <span className="font-medium">{r.pendingCount}</span>
                            {r.overdueCount > 0 && (
                              <span className="ml-1.5 text-xs font-semibold text-red-600">
                                ({r.overdueCount} overdue)
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            {performanceBadge(r.onTimeRate, r.totalActions + r.overdueCount)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}
