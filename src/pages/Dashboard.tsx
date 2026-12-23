import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { useAuth, getRoleDefaultPath } from "@/lib/auth";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from "recharts";
import Layout from "@/components/Layout";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import QRScanner from "@/components/QRScanner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScanLine, Ticket, PlusCircle, ArrowUpRight, LifeBuoy, PlusSquare } from "lucide-react";

interface DashboardStats {
  totalItems: number;
  totalValue: number;
  categoriesCount: number;
  locationsCount: number;
  recentItems: any[];
  allItems: any[];
  categoryBreakdown: { category: string; count: number; value: number }[];
  locationBreakdown: { location: string; count: number; value: number; building: string }[];
  ticketStats: {
    total: number;
    pending: number;
    inProgress: number;
    resolved: number;
  };
  recentTickets: any[];
}

// High-contrast custom tooltips for charts
const LocationBarTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    const data = payload[0];
    const locationName = label || data.payload?.location || "Location";
    const count = data.value;

    return (
      <div className="bg-popover text-popover-foreground px-3 py-2 rounded-lg border border-border shadow-xl text-xs">
        <p className="font-semibold text-popover-foreground text-sm">{locationName}</p>
        <div className="flex items-center gap-2 mt-1">
          <span className="w-2.5 h-2.5 rounded-full bg-primary inline-block shrink-0" />
          <span className="text-muted-foreground font-medium">Items:</span>
          <span className="font-bold text-foreground">{count} items</span>
        </div>
      </div>
    );
  }
  return null;
};

const LocationPieTooltip = ({ active, payload }: any) => {
  if (active && payload && payload.length) {
    const data = payload[0];
    const locationName = data.name || data.payload?.location || "Location";
    const count = data.value;
    const sliceColor = data.payload?.fill || data.color || "hsl(var(--primary))";

    return (
      <div className="bg-popover text-popover-foreground px-3 py-2 rounded-lg border border-border shadow-xl text-xs">
        <p className="font-semibold text-popover-foreground text-sm">{locationName}</p>
        <div className="flex items-center gap-2 mt-1">
          <span
            className="w-2.5 h-2.5 rounded-full inline-block shrink-0"
            style={{ backgroundColor: sliceColor }}
          />
          <span className="text-muted-foreground font-medium">Count:</span>
          <span className="font-bold text-foreground">{count} items</span>
        </div>
      </div>
    );
  }
  return null;
};

const Dashboard = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);

  const [showQRScanner, setShowQRScanner] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [filteredItems, setFilteredItems] = useState<any[]>([]);

  // Check user role and redirect accordingly
  const { primaryRole, loading: authLoading, isReadOnly } = useAuth();

  useEffect(() => {
    // If auth hasn't loaded yet, don't redirect
    if (authLoading) return;
    if (!primaryRole) return;

    // Redirect to role-specific dashboard if not staff/faculty/admin
    const target = getRoleDefaultPath(primaryRole);
    if (target !== "/" && window.location.pathname === "/") {
      navigate({ to: target });
      return;
    }
  }, [primaryRole, authLoading, navigate]);

  useEffect(() => {
    if (authLoading) return;
    if (primaryRole && getRoleDefaultPath(primaryRole) !== "/") return;
    fetchDashboardData();
  }, [authLoading, primaryRole]);

  const fetchDashboardData = async () => {
    try {
      const [inventoryResult, categoriesResult, locationsResult, ticketsResult, allTicketsRes] =
        await Promise.all([
          supabase
            .from("inventory")
            .select(
              "quantity_available, total_cost, status, categories(name), locations(name, prefix)",
            ),
          supabase.from("categories").select("id"),
          supabase.from("locations").select("id"),
          supabase
            .from("tickets")
            .select(
              "id, ticket_number, name, department, issue_category, priority, status, created_at",
            )
            .order("created_at", { ascending: false })
            .limit(5),
          supabase.from("tickets").select("status"),
        ]);

      const totalItems =
        inventoryResult.data?.reduce((sum, item) => sum + (item.quantity_available || 0), 0) || 0;

      const totalValue =
        inventoryResult.data?.reduce(
          (sum, item) => sum + parseFloat(String(item.total_cost || 0)),
          0,
        ) || 0;

      // Category breakdown
      const categoryMap = new Map<string, { count: number; value: number }>();
      inventoryResult.data?.forEach((item) => {
        const category = (item.categories as any)?.name || "Unassigned";
        const existing = categoryMap.get(category) || { count: 0, value: 0 };
        categoryMap.set(category, {
          count: existing.count + (item.quantity_available || 0),
          value: existing.value + parseFloat(String(item.total_cost || 0)),
        });
      });
      const categoryBreakdown = Array.from(categoryMap.entries()).map(([category, data]) => ({
        category,
        count: data.count,
        value: data.value,
      }));

      // Location breakdown
      const locationMap = new Map<string, { count: number; value: number; building: string }>();
      inventoryResult.data?.forEach((item) => {
        const locName = (item.locations as any)?.name || "Unassigned";
        const locPrefix = (item.locations as any)?.prefix
          ? ` (${(item.locations as any).prefix})`
          : "";
        const location = `${locName}${locPrefix}`;
        // Access building safely, defaulting to Unknown if not available
        const building =
          item.locations && typeof item.locations === "object" && "building" in item.locations
            ? (item.locations as any).building || "Unknown"
            : "Unknown";
        const existing = locationMap.get(location) || { count: 0, value: 0, building: "Unknown" };
        locationMap.set(location, {
          count: existing.count + (item.quantity_available || 0),
          value: existing.value + parseFloat(String(item.total_cost || 0)),
          building,
        });
      });
      const locationBreakdown = Array.from(locationMap.entries()).map(([location, data]) => ({
        location,
        count: data.count,
        value: data.value,
        building: data.building,
      }));

      // Ticket metrics
      const allTickets = allTicketsRes.data || [];
      const ticketStats = {
        total: allTickets.length,
        pending: allTickets.filter(
          (t) => t.status === "pending" || t.status === "pending_principal",
        ).length,
        inProgress: allTickets.filter(
          (t) => t.status === "in-progress" || t.status.startsWith("procure"),
        ).length,
        resolved: allTickets.filter(
          (t) =>
            t.status === "resolved" || t.status === "completed" || t.status === "procure-completed",
        ).length,
      };

      setStats({
        totalItems,
        totalValue,
        categoriesCount: categoriesResult.data?.length || 0,
        locationsCount: locationsResult.data?.length || 0,
        recentItems: [],
        allItems: [],
        categoryBreakdown,
        locationBreakdown,
        ticketStats,
        recentTickets: ticketsResult.data || [],
      });
    } catch (error) {
      console.error("Error fetching dashboard data:", error);
    } finally {
      setLoading(false);
    }
  };

  const filterItems = () => {
    if (!stats?.allItems) return;

    if (!searchTerm.trim()) {
      setFilteredItems([]);
      return;
    }

    const term = searchTerm.toLowerCase();
    const filtered = stats.allItems.filter(
      (item) =>
        item.item_code?.toLowerCase().includes(term) ||
        item.item_name?.toLowerCase().includes(term) ||
        item.department?.toLowerCase().includes(term) ||
        item.categories?.name?.toLowerCase().includes(term) ||
        (item.locations?.name || "").toLowerCase().includes(term) ||
        (item.locations?.prefix || "").toLowerCase().includes(term),
    );

    setFilteredItems(filtered);
  };

  const clearSearch = () => {
    setSearchTerm("");
    setFilteredItems([]);
  };

  const handleQRScan = (result: string) => {
    setShowQRScanner(false);

    // Handle both direct item codes and URLs containing item codes
    let itemCode = result;

    // If it's a URL, extract the item code from the path
    if (result.includes("/inventory/")) {
      const urlParts = result.split("/inventory/");
      if (urlParts.length > 1) {
        itemCode = urlParts[1].split("/")[0]; // Get the ID part
        // If it's an ID, we need to find the item by ID instead
        const foundItem = stats?.allItems.find((item) => item.id === itemCode);
        if (foundItem) {
          navigate({ to: `/inventory/${foundItem.id}` });
          return;
        }
      }
    }

    // Search for the item with the scanned QR code (item_code)
    const foundItem = stats?.allItems.find((item) => item.item_code === itemCode);
    if (foundItem) {
      navigate({ to: `/inventory/${foundItem.id}` });
    } else {
      // If not found in dashboard items, redirect to inventory page with search
      navigate({ to: `/inventory?search=${encodeURIComponent(itemCode)}` });
    }
  };

  const isRedirecting = !authLoading && primaryRole && getRoleDefaultPath(primaryRole) !== "/";
  if (loading || authLoading || isRedirecting) {
    return (
      <Layout>
        <div className="space-y-8 animate-in fade-in-0 duration-500">
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            {[...Array(4)].map((_, i) => (
              <Card
                key={i}
                className="bg-card backdrop-blur-sm border border-border/60 rounded-xl transition-all duration-300"
              >
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                  <Skeleton className="h-5 w-28" />
                </CardHeader>
                <CardContent>
                  <Skeleton className="h-9 w-24 mb-2" />
                  <Skeleton className="h-4 w-36" />
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="space-y-8 animate-in slide-in-from-bottom duration-700">
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          <Card className="bg-blue-50 border border-emerald-100/80 rounded-2xl transition-all duration-300 hover:scale-[1.02]">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
              <CardTitle className="text-base font-semibold text-emerald-950/90">
                Total Items
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-bold text-emerald-950">{stats?.totalItems || 0}</div>
              <p className="text-sm text-emerald-800/80">Across all locations</p>
            </CardContent>
          </Card>

          <Card className="bg-blue-100 border border-teal-200/80 rounded-2xl transition-all duration-300 hover:scale-[1.02]">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
              <CardTitle className="text-base font-semibold text-teal-950/90">
                Total Value
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-bold text-teal-950">
                ₹{(stats?.totalValue || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })}
              </div>
              <p className="text-sm text-teal-800/80">Total inventory worth</p>
            </CardContent>
          </Card>

          <Card className="bg-rose-50 border border-rose-200/80 rounded-2xl transition-all duration-300 hover:scale-[1.02]">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
              <CardTitle className="text-base font-semibold text-rose-950/90">Categories</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-bold text-rose-950">{stats?.categoriesCount || 0}</div>
              <p className="text-sm text-rose-800/80">Item categories</p>
            </CardContent>
          </Card>

          <Card className="bg-[#E0E7FF] border border-indigo-200/80 rounded-2xl transition-all duration-300 hover:scale-[1.02]">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
              <CardTitle className="text-base font-semibold text-indigo-950/90">
                Locations
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-bold text-indigo-950">{stats?.locationsCount || 0}</div>
              <p className="text-sm text-indigo-800/80">Storage locations</p>
            </CardContent>
          </Card>
        </div>

        {/* Search UI removed per request */}

        {/* QR Scan Section: Above box (smaller) and Below box (larger) with button in middle */}
        <div className="space-y-4 w-full">
          {/* Above box - smaller with aligned text */}
          <Card className="w-full bg-card border border-border/60 rounded-xl transition-all duration-300">
            <CardContent className="py-3 px-6 flex flex-col items-center justify-center text-center">
              <div className="flex items-center justify-center gap-2 text-lg font-bold text-card-foreground">
                <ScanLine className="w-5 h-5 text-[#0B1437] dark:text-slate-200 shrink-0" />
                <span>Scan to Get Info</span>
              </div>
              <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
                Scan QR codes to quickly access item details
              </p>
            </CardContent>
          </Card>

          {/* Below box - larger with button in middle */}
          <Card className="w-full bg-card border border-border/60 rounded-xl transition-all duration-300">
            <CardContent className="py-8 sm:py-10 px-6 flex flex-col items-center justify-center text-center">
              <Button
                onClick={() => setShowQRScanner(true)}
                className="inline-flex items-center justify-center gap-2.5 bg-[#0B1437] hover:bg-[#111f54] text-white px-8 h-12 rounded-full font-semibold transition-all duration-300 hover:scale-105 text-sm sm:text-base mx-auto"
              >
                <ScanLine className="w-5 h-5 shrink-0" />
                <span>Scan QR Code</span>
              </Button>
              <p className="text-xs sm:text-sm text-muted-foreground mt-3 text-center">
                Use your camera to scan QR codes on inventory items
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Campus Tickets & Maintenance Overview */}
        <Card className="bg-card/90 backdrop-blur-sm border border-border/60 rounded-xl transition-all duration-300">
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border/40">
            <div>
              <CardTitle className="text-xl font-bold text-card-foreground flex items-center gap-2">
                <LifeBuoy className="w-5 h-5 text-indigo-500" />
                Tickets & Maintenance Overview
              </CardTitle>
              <p className="text-sm text-muted-foreground mt-1">
                Track and manage campus support, service, and procurement tickets
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <Button
                size="sm"
                onClick={() => navigate({ to: "/procurement/raise-pr" })}
                className={
                  isReadOnly
                    ? "hidden"
                    : "gap-1.5 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full px-4 font-semibold"
                }
              >
                <PlusSquare className="w-4 h-4" />
                Raise PR
              </Button>
              <Button
                size="sm"
                onClick={() => navigate({ to: "/admin/tickets" })}
                className="gap-1.5 bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full px-4 font-semibold"
              >
                <Ticket className="w-4 h-4" />
                Manage All Tickets
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-5 sm:p-6 pt-4 sm:pt-5">
            {/* Quick Stats Badges */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 mb-5">
              <div className="py-3 px-3.5 sm:px-4 rounded-xl bg-blue-50/60 dark:bg-blue-950/20 border border-blue-200/50 dark:border-blue-900/30 flex flex-col justify-between">
                <span className="text-xs font-medium text-muted-foreground">Total Tickets</span>
                <p className="text-2xl font-bold text-blue-700 dark:text-blue-300 mt-1">
                  {stats?.ticketStats?.total ?? 0}
                </p>
              </div>
              <div className="py-3 px-3.5 sm:px-4 rounded-xl bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/50 dark:border-amber-900/30 flex flex-col justify-between">
                <span className="text-xs font-medium text-muted-foreground">Pending / Needs Action</span>
                <p className="text-2xl font-bold text-amber-700 dark:text-amber-300 mt-1">
                  {stats?.ticketStats?.pending ?? 0}
                </p>
              </div>
              <div className="py-3 px-3.5 sm:px-4 rounded-xl bg-purple-50/60 dark:bg-purple-950/20 border border-purple-200/50 dark:border-purple-900/30 flex flex-col justify-between">
                <span className="text-xs font-medium text-muted-foreground">In Progress</span>
                <p className="text-2xl font-bold text-purple-700 dark:text-purple-300 mt-1">
                  {stats?.ticketStats?.inProgress ?? 0}
                </p>
              </div>
              <div className="py-3 px-3.5 sm:px-4 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/50 dark:border-emerald-900/30 flex flex-col justify-between">
                <span className="text-xs font-medium text-muted-foreground">Resolved / Completed</span>
                <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-300 mt-1">
                  {stats?.ticketStats?.resolved ?? 0}
                </p>
              </div>
            </div>

            {/* Recent Tickets Table */}
            <div className="overflow-x-auto rounded-lg border border-border/50">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-xs text-muted-foreground font-semibold">
                  <tr>
                    <th className="px-3 py-2.5 text-left">Ticket #</th>
                    <th className="px-3 py-2.5 text-left">Reporter</th>
                    <th className="px-3 py-2.5 text-left">Department</th>
                    <th className="px-3 py-2.5 text-left">Category</th>
                    <th className="px-3 py-2.5 text-left">Priority</th>
                    <th className="px-3 py-2.5 text-left">Status</th>
                    <th className="px-3 py-2.5 text-left">Created</th>
                    <th className="px-3 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/40">
                  {!stats?.recentTickets || stats.recentTickets.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-6 text-center text-muted-foreground text-xs">
                        No tickets raised yet.
                      </td>
                    </tr>
                  ) : (
                    stats.recentTickets.map((t) => (
                      <tr key={t.id} className="hover:bg-muted/30 transition-colors">
                        <td className="px-3 py-2.5 font-mono font-semibold text-foreground">
                          {t.ticket_number || "—"}
                        </td>
                        <td className="px-3 py-2.5 text-foreground">{t.name || "—"}</td>
                        <td className="px-3 py-2.5 text-muted-foreground">{t.department || "—"}</td>
                        <td className="px-3 py-2.5 text-muted-foreground">
                          {t.issue_category || "—"}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`px-2 py-0.5 rounded text-xs font-medium capitalize ${
                              t.priority === "high"
                                ? "bg-red-100 text-red-800 dark:bg-red-950/40 dark:text-red-400"
                                : t.priority === "medium"
                                  ? "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-400"
                                  : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400"
                            }`}
                          >
                            {t.priority}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`px-2 py-0.5 rounded text-xs font-medium capitalize ${
                              t.status === "completed" || t.status === "resolved"
                                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400"
                                : t.status === "in-progress"
                                  ? "bg-purple-100 text-purple-800 dark:bg-purple-950/40 dark:text-purple-400"
                                  : "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-400"
                            }`}
                          >
                            {t.status}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-xs text-muted-foreground whitespace-nowrap">
                          {new Date(t.created_at).toLocaleDateString()}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-xs h-7 px-2"
                            onClick={() => navigate({ to: "/admin/tickets" })}
                          >
                            View
                          </Button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Charts Section */}
      <div className="grid md:grid-cols-2 gap-8 mt-8 animate-in fade-in-0 duration-1000">
        <Card className="bg-card/90 backdrop-blur-sm shadow-xl border-0 rounded-xl transition-all duration-300 hover:shadow-2xl">
          <CardHeader>
            <CardTitle className="text-xl font-bold text-card-foreground">
              Inventory by Location
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-80">
              {!stats?.locationBreakdown || stats.locationBreakdown.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-center">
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
                      d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
                    />
                  </svg>
                  <p className="text-sm font-semibold text-slate-400">
                    No inventory data available
                  </p>
                  <p className="text-xs text-slate-300 mt-1">
                    Add inventory items to see the chart
                  </p>
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={stats?.locationBreakdown || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis
                      dataKey="location"
                      angle={-45}
                      textAnchor="end"
                      height={80}
                      fontSize={12}
                      stroke="hsl(var(--muted-foreground))"
                    />
                    <YAxis stroke="hsl(var(--muted-foreground))" />
                    <Tooltip cursor={{ fill: "transparent" }} content={<LocationBarTooltip />} />
                    <Bar
                      dataKey="count"
                      fill="hsl(var(--primary))"
                      name="count"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="bg-card/90 backdrop-blur-sm shadow-xl border-0 rounded-xl transition-all duration-300 hover:shadow-2xl">
          <CardHeader>
            <CardTitle className="text-xl font-bold text-card-foreground">
              Location Distribution
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-80">
              {!stats?.locationBreakdown || stats.locationBreakdown.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-center">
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
                      d="M11 3.055A9.001 9.001 0 1020.945 13H11V3.055z"
                    />
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.5}
                      d="M20.488 9H15V3.512A9.025 9.025 0 0120.488 9z"
                    />
                  </svg>
                  <p className="text-sm font-semibold text-slate-400">
                    No distribution data available
                  </p>
                  <p className="text-xs text-slate-300 mt-1">
                    Add inventory items to see distribution
                  </p>
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={stats?.locationBreakdown || []}
                      cx="50%"
                      cy="50%"
                      labelLine={false}
                      label={({ location, count }) => `${location}: ${count}`}
                      outerRadius={80}
                      fill="#8884d8"
                      dataKey="count"
                      nameKey="location"
                    >
                      {stats?.locationBreakdown?.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={`hsl(${index * 45 + 200}, 70%, 50%)`} />
                      ))}
                    </Pie>
                    <Tooltip content={<LocationPieTooltip />} />
                    <Legend
                      formatter={(value) => (
                        <span className="text-card-foreground text-xs font-medium">{value}</span>
                      )}
                    />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <Dialog open={showQRScanner} onOpenChange={setShowQRScanner}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Scan QR Code</DialogTitle>
          </DialogHeader>
          <QRScanner onScan={handleQRScan} onClose={() => setShowQRScanner(false)} />
        </DialogContent>
      </Dialog>
    </Layout>
  );
};

export default Dashboard;
