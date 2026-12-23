import { useNavigate } from "@tanstack/react-router";
import Layout from "@/components/Layout";
import { useAuth } from "@/lib/auth";
import { procurementAccess } from "@/lib/procurementAccess";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ShieldCheck,
  FileSpreadsheet,
  Users,
  ArrowRight,
  CheckCircle2,
  ShieldAlert,
  FileText,
  Scale,
  ShoppingBag,
  UserCheck,
  Truck,
  Receipt,
  Award,
  History,
  Wallet,
} from "lucide-react";

export default function ProcurementHub() {
  const navigate = useNavigate();
  // Only show modules this user can open (same rules as the sidebar).
  const { hasRole } = useAuth();
  const access = procurementAccess(hasRole);

  return (
    <Layout>
      <div className="w-full max-w-full space-y-8 pb-12">
        <div className="border-b border-slate-200 dark:border-slate-800 pb-6">
          <h1 className="text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Procurement Lifecycle & Governance
          </h1>
          <p className="text-slate-600 dark:text-slate-400 mt-1">
            Server-governed approval matrix, multi-vendor solicitations, three-way match payment
            gate, emergency cap ledger, and performance ratings.
          </p>
        </div>

        {/* Quick Access to Unified Approvals */}
        {access.approvals && (
          <Card className="bg-gradient-to-r from-[#0B1437]/5 via-[#0B1437]/5 to-slate-50 border-[#0B1437]/20">
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#0B1437] text-white flex items-center justify-center font-bold">
                  <UserCheck className="w-5 h-5" />
                </div>
                <div>
                  <CardTitle className="text-lg">Unified Approvals Inbox</CardTitle>
                  <CardDescription>
                    Review and authorize PRs, Comparative Statements, POs, Invoices, and Emergency
                    requests based on your matrix roles.
                  </CardDescription>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button
                  onClick={() => navigate({ to: "/procurement/approvals" })}
                  className="bg-[#0B1437] hover:bg-[#111f54] text-white gap-2 rounded-full"
                >
                  Pending Approvals <ArrowRight className="w-4 h-4" />
                </Button>
                <Button
                  onClick={() =>
                    navigate({
                      to: "/procurement/approvals",
                      search: { tab: "history" } as any,
                    })
                  }
                  className="bg-[#0B1437] hover:bg-[#111f54] text-white gap-2 rounded-full font-semibold shadow-xs"
                >
                  <History className="w-4 h-4 text-white" /> Approval History
                </Button>
              </div>
            </CardHeader>
          </Card>
        )}

        {/* Workflow Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5">
          {/* 0. Annual Budget Card */}
          {access.budgets && (
            <Card className="hover:shadow-lg transition-all duration-200 border-2 hover:border-[#0B1437]/30 flex flex-col justify-between">
              <CardHeader className="p-4">
                <div className="w-8 h-8 rounded-lg bg-[#0B1437]/10 flex items-center justify-center text-[#0B1437] mb-1.5">
                  <Wallet className="w-4 h-4" />
                </div>
                <CardTitle className="text-base">Annual Budgets</CardTitle>
                <CardDescription className="text-xs">
                  March estimates, April consolidation, May sanction, & live balance deductions.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-4 pt-0 space-y-3">
                <Button
                  size="sm"
                  onClick={() => navigate({ to: "/procurement/budgets" })}
                  className="w-full gap-1.5 text-xs h-8.5 px-3 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-semibold transition-all duration-200"
                >
                  <span className="truncate">Manage Budgets</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </Button>
              </CardContent>
            </Card>
          )}

          {/* 1. PR Card */}
          {access.pr && (
            <Card className="hover:shadow-lg transition-all duration-200 border-2 hover:border-[#0B1437]/30 flex flex-col justify-between">
              <CardHeader className="p-4">
                <div className="w-8 h-8 rounded-lg bg-[#0B1437]/10 flex items-center justify-center text-[#0B1437] mb-1.5">
                  <FileSpreadsheet className="w-4 h-4" />
                </div>
                <CardTitle className="text-base">1. Requisitions (PR)</CardTitle>
                <CardDescription className="text-xs">
                  Create PR with net quantity check & matrix routing.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-4 pt-0 space-y-3">
                <Button
                  size="sm"
                  onClick={() => navigate({ to: "/procurement/raise-pr" })}
                  className="w-full gap-1.5 text-xs h-8.5 px-3 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-semibold transition-all duration-200"
                >
                  <span className="truncate">Raise PR</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </Button>
              </CardContent>
            </Card>
          )}

          {/* 2. RFQ Card */}
          {access.rfqs && (
            <Card className="hover:shadow-lg transition-all duration-200 border-2 hover:border-[#0B1437]/30 flex flex-col justify-between">
              <CardHeader className="p-4">
                <div className="w-8 h-8 rounded-lg bg-[#0B1437]/10 flex items-center justify-center text-[#0B1437] mb-1.5">
                  <FileText className="w-4 h-4" />
                </div>
                <CardTitle className="text-base">2. Solicitations (RFQ)</CardTitle>
                <CardDescription className="text-xs">
                  Invite empanelled vendors (min count enforced) & quotes.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-4 pt-0 space-y-3">
                <Button
                  size="sm"
                  onClick={() => navigate({ to: "/procurement/rfqs" })}
                  className="w-full gap-1.5 text-xs h-8.5 px-3 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-semibold transition-all duration-200"
                >
                  <span className="truncate">Manage RFQs</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </Button>
              </CardContent>
            </Card>
          )}

          {/* 3. CS Card */}
          {access.cs && (
            <Card className="hover:shadow-lg transition-all duration-200 border-2 hover:border-[#0B1437]/30 flex flex-col justify-between">
              <CardHeader className="p-4">
                <div className="w-8 h-8 rounded-lg bg-[#0B1437]/10 flex items-center justify-center text-[#0B1437] mb-1.5">
                  <Scale className="w-4 h-4" />
                </div>
                <CardTitle className="text-base">3. Statements (CS)</CardTitle>
                <CardDescription className="text-xs">
                  Evaluate bids & enforce non-lowest rationale gate.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-4 pt-0 space-y-3">
                <Button
                  size="sm"
                  onClick={() => navigate({ to: "/procurement/cs" })}
                  className="w-full gap-1.5 text-xs h-8.5 px-3 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-semibold transition-all duration-200"
                >
                  <span className="truncate">Comparative CS</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </Button>
              </CardContent>
            </Card>
          )}

          {/* 4. PO Card */}
          {access.pos && (
            <Card className="hover:shadow-lg transition-all duration-200 border-2 hover:border-[#0B1437]/30 flex flex-col justify-between">
              <CardHeader className="p-4">
                <div className="w-8 h-8 rounded-lg bg-[#0B1437]/10 flex items-center justify-center text-[#0B1437] mb-1.5">
                  <ShoppingBag className="w-4 h-4" />
                </div>
                <CardTitle className="text-base">4. Purchase Orders</CardTitle>
                <CardDescription className="text-xs">
                  Issue POs with PO-splitting & amendment tier checks.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-4 pt-0 space-y-3">
                <Button
                  size="sm"
                  onClick={() => navigate({ to: "/procurement/orders" })}
                  className="w-full gap-1.5 text-xs h-8.5 px-3 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-semibold transition-all duration-200"
                >
                  <span className="truncate">Purchase Orders</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </Button>
              </CardContent>
            </Card>
          )}

          {/* 5. GRN Card */}
          {access.grns && (
            <Card className="hover:shadow-lg transition-all duration-200 border-2 hover:border-[#0B1437]/30 flex flex-col justify-between">
              <CardHeader className="p-4">
                <div className="w-8 h-8 rounded-lg bg-[#0B1437]/10 flex items-center justify-center text-[#0B1437] mb-1.5">
                  <Truck className="w-4 h-4" />
                </div>
                <CardTitle className="text-base">5. Goods Receipt (GRN)</CardTitle>
                <CardDescription className="text-xs">
                  Stores package verification & technical sign-off.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-4 pt-0 space-y-3">
                <Button
                  size="sm"
                  onClick={() => navigate({ to: "/procurement/grns" })}
                  className="w-full gap-1.5 text-xs h-8.5 px-3 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-semibold transition-all duration-200"
                >
                  <span className="truncate">Stores Receipts</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </Button>
              </CardContent>
            </Card>
          )}

          {/* 6. Invoice & 3-Way Match */}
          {access.invoices && (
            <Card className="hover:shadow-lg transition-all duration-200 border-2 hover:border-[#0B1437]/30 flex flex-col justify-between">
              <CardHeader className="p-4">
                <div className="w-8 h-8 rounded-lg bg-[#0B1437]/10 flex items-center justify-center text-[#0B1437] mb-1.5">
                  <Receipt className="w-4 h-4" />
                </div>
                <CardTitle className="text-base">6. 3-Way Match & Pay</CardTitle>
                <CardDescription className="text-xs">
                  PO ↔ GRN ↔ Invoice match gate before payment release.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-4 pt-0 space-y-3">
                <Button
                  size="sm"
                  onClick={() => navigate({ to: "/procurement/invoices" })}
                  className="w-full gap-1.5 text-xs h-8.5 px-3 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-semibold transition-all duration-200"
                >
                  <span className="truncate">Invoices & Match</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </Button>
              </CardContent>
            </Card>
          )}

          {/* 7. Emergency Procurement */}
          {access.emergency && (
            <Card className="hover:shadow-lg transition-all duration-200 border-2 hover:border-[#0B1437]/30 flex flex-col justify-between">
              <CardHeader className="p-4">
                <div className="w-8 h-8 rounded-lg bg-[#0B1437]/10 flex items-center justify-center text-[#0B1437] mb-1.5">
                  <ShieldAlert className="w-4 h-4" />
                </div>
                <CardTitle className="text-base">7. Emergency Procurement</CardTitle>
                <CardDescription className="text-xs">
                  Hard ₹10L annual cap ledger & EVP authorization.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-4 pt-0 space-y-3">
                <Button
                  size="sm"
                  onClick={() => navigate({ to: "/procurement/emergency" })}
                  className="w-full gap-1.5 text-xs h-8.5 px-3 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-semibold transition-all duration-200"
                >
                  <span className="truncate">Emergency Register</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </Button>
              </CardContent>
            </Card>
          )}

          {/* 8. Vendor Ratings */}
          {access.vendorRatings && (
            <Card className="hover:shadow-lg transition-all duration-200 border-2 hover:border-[#0B1437]/30 flex flex-col justify-between">
              <CardHeader className="p-4">
                <div className="w-8 h-8 rounded-lg bg-[#0B1437]/10 flex items-center justify-center text-[#0B1437] mb-1.5">
                  <Award className="w-4 h-4" />
                </div>
                <CardTitle className="text-base">8. Vendor Ratings</CardTitle>
                <CardDescription className="text-xs">
                  Weighted performance scoring and debarment approvals.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-4 pt-0 space-y-3">
                <Button
                  size="sm"
                  onClick={() => navigate({ to: "/procurement/vendor-ratings" })}
                  className="w-full gap-1.5 text-xs h-8.5 px-3 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-semibold transition-all duration-200"
                >
                  <span className="truncate">Performance Ratings</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </Button>
              </CardContent>
            </Card>
          )}
          {access.userPerformance && (
            <Card className="hover:shadow-md transition-shadow flex flex-col justify-between h-full">
              <CardHeader className="p-4 pb-3 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
                    <Award className="w-5 h-5" />
                  </div>
                  <Badge variant="outline" className="text-[11px] font-medium whitespace-nowrap">
                    SLA &amp; Tracking
                  </Badge>
                </div>
                <CardTitle className="text-base font-bold leading-snug">
                  User Performance &amp; SLA
                </CardTitle>
                <CardDescription className="text-xs leading-relaxed">
                  Track approval volume, working-day turnaround, and overdue queues by role.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-4 pt-0 space-y-3">
                <Button
                  size="sm"
                  onClick={() => navigate({ to: "/procurement/performance" })}
                  className="w-full gap-1.5 text-xs h-8.5 px-3 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-semibold transition-all duration-200"
                >
                  <span className="truncate">View Performance Matrix</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </Button>
              </CardContent>
            </Card>
          )}
          {access.reports && (
            <Card className="hover:shadow-md transition-shadow flex flex-col justify-between h-full">
              <CardHeader className="p-4 pb-3 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
                    <FileText className="w-5 h-5" />
                  </div>
                  <Badge variant="outline" className="text-[11px] font-medium whitespace-nowrap">
                    Multi-Sheet .xlsx
                  </Badge>
                </div>
                <CardTitle className="text-base font-bold leading-snug">
                  Reports &amp; Excel Export
                </CardTitle>
                <CardDescription className="text-xs leading-relaxed">
                  Filter PRs, RFQs, CS, POs, GRNs, Invoices &amp; Emergency spend by FY or dates and export to Excel.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-4 pt-0 space-y-3">
                <Button
                  size="sm"
                  onClick={() => navigate({ to: "/procurement/reports" })}
                  className="w-full gap-1.5 text-xs h-8.5 px-3 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-semibold transition-all duration-200"
                >
                  <span className="truncate">Open Reports &amp; Export</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </Button>
              </CardContent>
            </Card>
          )}
          {access.auditLogs && (
            <Card className="hover:shadow-md transition-shadow flex flex-col justify-between h-full">
              <CardHeader className="p-4 pb-3 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                    <FileText className="w-5 h-5" />
                  </div>
                  <Badge variant="outline" className="text-[11px] font-medium whitespace-nowrap">
                    Admin &amp; EVP
                  </Badge>
                </div>
                <CardTitle className="text-base font-bold leading-snug">
                  System Audit Logs
                </CardTitle>
                <CardDescription className="text-xs leading-relaxed">
                  Full chronological trail of who approved, rejected, issued, or paid across all modules.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-4 pt-0 space-y-3">
                <Button
                  size="sm"
                  onClick={() => navigate({ to: "/procurement/audit-logs" })}
                  className="w-full gap-1.5 text-xs h-8.5 px-3 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full font-semibold transition-all duration-200"
                >
                  <span className="truncate">View Audit Logs</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </Layout>
  );
}
