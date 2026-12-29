import { useCallback, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import Layout from "@/components/Layout";
import { useAuth } from "@/lib/auth";
import { useToast } from "@/hooks/use-toast";
import { usePagination } from "@/hooks/use-pagination";
import { PaginationControls } from "@/components/PaginationControls";
import { ConfirmActionDialog } from "@/components/ConfirmActionDialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Link2,
  Search,
  UserCheck,
  X,
  XCircle,
} from "lucide-react";
import {
  approvePendingRegistration,
  getPendingRegistrations,
  getPublicDepartments,
  rejectPendingRegistration,
  type PendingRegistrationRow,
} from "@/lib/admin/registrations.functions";
import { formatRoleLabel, PUBLIC_ROLE_OPTIONS } from "@/lib/admin/roleOptions";
import { UserRoleDepartmentFilter } from "@/components/UserRoleDepartmentFilter";
import { useDebouncedValue } from "@/hooks/use-debounced-value";

const PendingUserApprovals = () => {
  const { toast } = useToast();
  const { isReadOnly } = useAuth();

  const [rows, setRows] = useState<PendingRegistrationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  // Debounced search & filters
  const [searchInput, setSearchInput] = useState("");
  const debouncedSearch = useDebouncedValue(searchInput.trim(), 350);
  const [roleFilter, setRoleFilter] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("");
  const [departments, setDepartments] = useState<{ id: string; name: string }[]>([]);

  // Approve confirmation dialog
  const [approveTarget, setApproveTarget] = useState<PendingRegistrationRow | null>(null);
  const [approving, setApproving] = useState(false);

  // Reject reason dialog
  const [rejectTarget, setRejectTarget] = useState<PendingRegistrationRow | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rejecting, setRejecting] = useState(false);

  const { pagination, setPage, setPageSize, setTotal } = usePagination(15, 1);

  const publicRegisterUrl =
    typeof window !== "undefined" ? `${window.location.origin}/register` : "/register";

  useEffect(() => {
    getPublicDepartments()
      .then((res) => {
        if (res.ok) setDepartments(res.departments);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, roleFilter, departmentFilter, setPage]);

  const fetchPending = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getPendingRegistrations({
        data: {
          search: debouncedSearch,
          role: roleFilter || undefined,
          departmentId: departmentFilter || undefined,
          page: pagination.page,
          pageSize: pagination.pageSize,
        },
      });
      if (!res.ok) {
        toast({
          variant: "destructive",
          title: "Failed to load",
          description: res.error,
        });
        setRows([]);
        setTotal(0);
        return;
      }
      setRows(res.rows);
      setTotal(res.total);
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Error",
        description: err?.message || "Could not fetch pending registrations.",
      });
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, roleFilter, departmentFilter, pagination.page, pagination.pageSize, setTotal, toast]);

  useEffect(() => {
    fetchPending();
  }, [fetchPending]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(publicRegisterUrl);
      setCopied(true);
      toast({
        title: "Link Copied",
        description: "Public registration link copied to clipboard.",
      });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({
        variant: "destructive",
        title: "Copy failed",
        description: "Could not copy to clipboard. Please copy the URL manually.",
      });
    }
  };

  const handleConfirmApprove = async () => {
    if (!approveTarget) return;
    setApproving(true);
    try {
      const res = await approvePendingRegistration({
        data: { registrationId: approveTarget.id },
      });
      if (!res.ok) {
        toast({
          variant: "destructive",
          title: "Approval Failed",
          description: res.error,
        });
        return;
      }
      toast({
        title: "User Approved",
        description: `${approveTarget.full_name} now has ${formatRoleLabel(approveTarget.requested_role)} access.`,
      });
      setApproveTarget(null);
      await fetchPending();
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Error",
        description: err?.message || "Failed to approve user.",
      });
    } finally {
      setApproving(false);
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    const trimmed = rejectReason.trim();
    if (!trimmed) {
      toast({
        variant: "destructive",
        title: "Reason Required",
        description: "Please enter a reason for rejecting this registration.",
      });
      return;
    }

    setRejecting(true);
    try {
      const res = await rejectPendingRegistration({
        data: { registrationId: rejectTarget.id, reason: trimmed },
      });
      if (!res.ok) {
        toast({
          variant: "destructive",
          title: "Rejection Failed",
          description: res.error,
        });
        return;
      }
      toast({
        title: "Registration Rejected",
        description: `${rejectTarget.full_name}'s registration has been rejected.`,
      });
      setRejectTarget(null);
      setRejectReason("");
      await fetchPending();
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Error",
        description: err?.message || "Failed to reject registration.",
      });
    } finally {
      setRejecting(false);
    }
  };

  return (
    <Layout>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" asChild className="-ml-2 text-muted-foreground">
                <Link to="/users">
                  <ArrowLeft className="w-4 h-4 mr-1" />
                  Back to Users
                </Link>
              </Button>
            </div>
            <h2 className="text-3xl font-bold tracking-tight">Pending Approvals</h2>
            <p className="text-muted-foreground">
              Share the public registration link and approve or reject incoming staff requests
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Badge
              variant="secondary"
              className="px-3 py-1.5 text-sm font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800"
            >
              <Clock className="w-4 h-4 mr-1.5" />
              {pagination.total} Pending
            </Badge>
          </div>
        </div>

        {/* Public Registration Link Card */}
        <Card className="border-indigo-200/70 bg-gradient-to-r from-indigo-50/60 via-white to-slate-50/60 dark:from-indigo-950/20 dark:via-slate-900 dark:to-slate-900 dark:border-indigo-900/50">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold flex items-center gap-2">
              <Link2 className="w-4 h-4 text-indigo-600" />
              Public Staff &amp; User Registration Link
            </CardTitle>
            <CardDescription>
              Share this link with staff and faculty so they can self-register. Admin role is
              disabled on this link, and all submissions appear below for your approval.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <Input
                readOnly
                value={publicRegisterUrl}
                onClick={(e) => (e.target as HTMLInputElement).select()}
                className="font-mono text-sm bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800"
              />
              <Button
                type="button"
                onClick={handleCopyLink}
                className="gap-2 bg-[#0B1437] hover:bg-[#111f54] text-white shrink-0"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copied ? "Copied!" : "Copy Link"}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Pending List Card with Debounced Search */}
        <Card>
          <CardHeader className="pb-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <CardTitle>Registration Queue</CardTitle>
                <CardDescription>
                  Review requested roles and departments before granting portal access
                </CardDescription>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="relative w-full sm:w-80">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                  <Input
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search name, email, role, or dept..."
                    className="pl-9 pr-9"
                  />
                  {searchInput && (
                    <button
                      type="button"
                      onClick={() => setSearchInput("")}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <UserRoleDepartmentFilter
                  role={roleFilter}
                  departmentId={departmentFilter}
                  onRoleChange={setRoleFilter}
                  onDepartmentChange={setDepartmentFilter}
                  onClear={() => {
                    setRoleFilter("");
                    setDepartmentFilter("");
                  }}
                  roleOptions={PUBLIC_ROLE_OPTIONS}
                  departments={departments}
                />
              </div>
            </div>
          </CardHeader>

          <CardContent>
            {loading ? (
              <div className="space-y-3">
                {[...Array(5)].map((_, i) => (
                  <Skeleton key={i} className="h-14 w-full" />
                ))}
              </div>
            ) : rows.length === 0 ? (
              <div className="text-center py-12 space-y-2">
                <UserCheck className="w-10 h-10 mx-auto text-muted-foreground/50" />
                <p className="text-base font-medium text-foreground">
                  {debouncedSearch || roleFilter || departmentFilter
                    ? "No matching pending registrations"
                    : "No pending registrations"}
                </p>
                <p className="text-sm text-muted-foreground">
                  {debouncedSearch || roleFilter || departmentFilter
                    ? "Try adjusting your search query or filters."
                    : "New registrations submitted via the public link will appear here."}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-md border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>User</TableHead>
                        <TableHead>Requested Role</TableHead>
                        <TableHead>Department</TableHead>
                        <TableHead>Submitted</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.map((item) => (
                        <TableRow key={item.id}>
                          <TableCell>
                            <div className="font-medium">{item.full_name}</div>
                            <div className="text-xs text-muted-foreground">{item.email}</div>
                          </TableCell>
                          <TableCell>
                            <Badge variant="secondary">
                              {formatRoleLabel(item.requested_role)}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            {item.department_name ? (
                              <span className="text-sm">{item.department_name}</span>
                            ) : (
                              <span className="text-xs text-muted-foreground">Default / None</span>
                            )}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground whitespace-nowrap">
                            {new Date(item.created_at).toLocaleDateString()}
                          </TableCell>
                          <TableCell className="text-right">
                            {!isReadOnly && (
                              <div className="inline-flex items-center justify-end gap-2">
                                <Button
                                  size="sm"
                                  onClick={() => setApproveTarget(item)}
                                  className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  Approve
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setRejectTarget(item);
                                    setRejectReason("");
                                  }}
                                  className="gap-1.5 border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-800 dark:border-rose-900 dark:text-rose-400 dark:hover:bg-rose-950/40"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  Reject
                                </Button>
                              </div>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                <PaginationControls
                  pagination={pagination}
                  onPageChange={setPage}
                  onPageSizeChange={setPageSize}
                />
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Approve Confirmation Popup */}
      <ConfirmActionDialog
        open={Boolean(approveTarget)}
        onOpenChange={(open) => {
          if (!open && !approving) setApproveTarget(null);
        }}
        title="Confirm User Approval"
        description={
          approveTarget
            ? `Are you sure you want to approve ${approveTarget.full_name} (${approveTarget.email}) with the role "${formatRoleLabel(approveTarget.requested_role)}"${approveTarget.department_name ? ` in "${approveTarget.department_name}"` : ""}? They will immediately receive portal access.`
            : ""
        }
        confirmLabel="Confirm & Approve"
        loading={approving}
        onConfirm={handleConfirmApprove}
      />

      {/* Reject Reason Popup */}
      <Dialog
        open={Boolean(rejectTarget)}
        onOpenChange={(open) => {
          if (!open && !rejecting) {
            setRejectTarget(null);
            setRejectReason("");
          }
        }}
      >
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-700 dark:text-rose-400">
              <XCircle className="w-5 h-5" />
              Reject Registration
            </DialogTitle>
            <DialogDescription>
              {rejectTarget
                ? `Provide a reason for rejecting ${rejectTarget.full_name} (${rejectTarget.email}).`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirmReject} className="space-y-4 pt-1">
            <div className="space-y-1.5">
              <Label htmlFor="reject-reason">Rejection Reason *</Label>
              <Textarea
                id="reject-reason"
                required
                rows={3}
                placeholder="e.g. Incorrect department selected, or duplicate account..."
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
              />
            </div>
            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={rejecting}
                onClick={() => {
                  setRejectTarget(null);
                  setRejectReason("");
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={rejecting}
                className="bg-rose-600 hover:bg-rose-700 text-white"
              >
                {rejecting ? "Rejecting..." : "Confirm Reject"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Layout>
  );
};

export default PendingUserApprovals;
