import { useEffect, useMemo, useState } from "react";
import Layout from "@/components/Layout";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { triggerApprovalRefresh } from "@/hooks/useApprovalNotifications";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { ConfirmActionDialog } from "@/components/ConfirmActionDialog";
import {
  getTicketTimeline,
  listMyAssignedTickets,
  serviceUpdateTicket,
} from "@/lib/tickets/tickets.functions";
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  History,
  Search,
  Upload,
  Wrench,
} from "lucide-react";

const STATUS_BADGE: Record<string, string> = {
  pending: "bg-amber-100 text-amber-800 border-amber-300",
  "in-progress": "bg-blue-100 text-blue-800 border-blue-300",
  "waiting-for-user": "bg-purple-100 text-purple-800 border-purple-300",
  resolved: "bg-emerald-100 text-emerald-800 border-emerald-300",
  completed: "bg-slate-900 text-white border-slate-900",
};

const STATUS_LABEL: Record<string, string> = {
  pending: "Pending",
  "in-progress": "In Progress",
  "waiting-for-user": "Waiting for User",
  resolved: "Work Done (Awaiting Admin)",
  completed: "Verified & Closed",
};

export default function ServiceTickets() {
  const { toast } = useToast();
  const { userId } = useAuth();
  const [tickets, setTickets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  // Update Progress & Proof dialog
  const [updateTicket, setUpdateTicket] = useState<any | null>(null);
  const [newStatus, setNewStatus] = useState<"in-progress" | "waiting-for-user" | "resolved">(
    "in-progress",
  );
  const [notes, setNotes] = useState("");
  const [proofBase64, setProofBase64] = useState<string | null>(null);
  const [proofFileName, setProofFileName] = useState<string>("");
  const [proofMime, setProofMime] = useState<string>("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Timeline dialog
  const [timelineTicket, setTimelineTicket] = useState<any | null>(null);
  const [timelineItems, setTimelineItems] = useState<any[]>([]);
  const [timelineLoading, setTimelineLoading] = useState(false);

  const loadTickets = async () => {
    setLoading(true);
    try {
      const res = await (listMyAssignedTickets as any)();
      if (res?.ok) {
        setTickets(res.tickets || []);
      } else {
        toast({
          variant: "destructive",
          title: "Failed to load tickets",
          description: res?.error || "Unable to fetch assigned tickets.",
        });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTickets();
  }, []);

  useEffect(() => {
    if (!userId) return;
    const channel = supabase
      .channel(`service-tickets-live-${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "tickets" }, () => {
        loadTickets();
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((t) => {
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        String(t.ticket_number || "").toLowerCase().includes(q) ||
        String(t.issue_category || "").toLowerCase().includes(q) ||
        String(t.issue_description || "").toLowerCase().includes(q) ||
        String(t.department || "").toLowerCase().includes(q) ||
        String(t.name || "").toLowerCase().includes(q)
      );
    });
  }, [tickets, search, statusFilter]);

  const counts = useMemo(() => {
    const open = tickets.filter((t) =>
      ["pending", "in-progress", "waiting-for-user"].includes(t.status),
    ).length;
    const resolved = tickets.filter((t) => t.status === "resolved").length;
    const closed = tickets.filter((t) => t.status === "completed").length;
    return { total: tickets.length, open, resolved, closed };
  }, [tickets]);

  const openUpdateModal = (t: any) => {
    setUpdateTicket(t);
    setNewStatus(t.status === "in-progress" ? "resolved" : "in-progress");
    setNotes("");
    setProofBase64(null);
    setProofFileName("");
    setProofMime("");
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
    if (!allowed.includes(file.type)) {
      toast({
        variant: "destructive",
        title: "Unsupported file type",
        description: "Upload a JPG, PNG, WebP image, or PDF document.",
      });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast({
        variant: "destructive",
        title: "File too large",
        description: "Proof of work must be 5 MB or smaller.",
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setProofBase64(String(reader.result || ""));
      setProofFileName(file.name);
      setProofMime(file.type);
    };
    reader.readAsDataURL(file);
  };

  const handleValidateBeforeConfirm = () => {
    if (!notes.trim()) {
      toast({
        variant: "destructive",
        title: "Work notes required",
        description: "Enter progress or resolution details before updating.",
      });
      return;
    }
    if (newStatus === "resolved" && !proofBase64) {
      toast({
        variant: "destructive",
        title: "Proof of work required",
        description: "Upload a photo or PDF proof of work before marking as Work Done (Resolved).",
      });
      return;
    }
    setConfirmOpen(true);
  };

  const handleSubmitUpdate = async () => {
    if (!updateTicket) return;
    setConfirmOpen(false);
    setSubmitting(true);
    try {
      const res = await (serviceUpdateTicket as any)({
        data: {
          ticket_id: updateTicket.id,
          status: newStatus,
          notes: notes.trim(),
          proof_file_base64: proofBase64,
          proof_file_name: proofFileName || null,
          proof_mime_type: proofMime || null,
        },
      });
      if (!res?.ok) {
        toast({
          variant: "destructive",
          title: "Update failed",
          description: res?.error || "Could not update ticket.",
        });
        return;
      }
      toast({
        title: "Ticket Progress Updated",
        description:
          newStatus === "resolved"
            ? `${updateTicket.ticket_number} marked as Work Done with proof uploaded. Admin can now verify and close it.`
            : `${updateTicket.ticket_number} updated to ${STATUS_LABEL[newStatus] || newStatus}.`,
      });
      setUpdateTicket(null);
      triggerApprovalRefresh();
      await loadTickets();
    } finally {
      setSubmitting(false);
    }
  };

  const openTimeline = async (t: any) => {
    setTimelineTicket(t);
    setTimelineLoading(true);
    try {
      const res = await (getTicketTimeline as any)({ data: { ticket_id: t.id } });
      if (res?.ok) {
        setTimelineItems(res.timeline || []);
        setTimelineTicket(res.ticket || t);
      }
    } finally {
      setTimelineLoading(false);
    }
  };

  return (
    <Layout>
      <div className="w-full space-y-6 pb-10">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2.5">
              <Wrench className="w-7 h-7 text-indigo-600" />
              My Assigned Service Tickets
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              View assigned maintenance &amp; service issues, update work progress, and upload proof of work for Admin verification.
            </p>
          </div>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium text-slate-500">Total Assigned</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{counts.total}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium text-slate-500">Active / In Progress</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-blue-600">{counts.open}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium text-slate-500">Work Done (Pending Admin)</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-emerald-600">{counts.resolved}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium text-slate-500">Verified &amp; Closed</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-slate-800 dark:text-slate-200">{counts.closed}</div>
            </CardContent>
          </Card>
        </div>

        {/* Filters */}
        <Card>
          <CardContent className="p-4">
            <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by ticket #, category, department, or description..."
                  className="pl-9 h-10"
                />
              </div>
              <div className="w-full sm:w-56 shrink-0">
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="h-10">
                    <SelectValue placeholder="Filter status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Statuses</SelectItem>
                    <SelectItem value="pending">Pending</SelectItem>
                    <SelectItem value="in-progress">In Progress</SelectItem>
                    <SelectItem value="waiting-for-user">Waiting for User</SelectItem>
                    <SelectItem value="resolved">Work Done (Awaiting Admin)</SelectItem>
                    <SelectItem value="completed">Verified &amp; Closed</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Tickets List */}
        {loading ? (
          <Card className="p-10 text-center text-sm text-slate-500">
            Loading your assigned tickets...
          </Card>
        ) : filtered.length === 0 ? (
          <Card className="p-10 text-center space-y-2">
            <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
            <div className="font-semibold text-slate-800 dark:text-slate-200">
              No assigned tickets found
            </div>
            <p className="text-xs text-slate-500">
              When an administrator assigns a maintenance or service ticket to you, it will appear here.
            </p>
          </Card>
        ) : (
          <div className="space-y-3">
            {filtered.map((t) => (
              <Card key={t.id} className="shadow-xs border-slate-200 dark:border-slate-800">
                <CardHeader className="pb-2">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-base">
                          {t.ticket_number || t.id.slice(0, 8)}
                        </span>
                        <Badge
                          variant="outline"
                          className={STATUS_BADGE[t.status] || "bg-slate-100 text-slate-800"}
                        >
                          {STATUS_LABEL[t.status] || t.status}
                        </Badge>
                        <Badge variant="outline" className="capitalize text-xs">
                          Priority: {t.priority}
                        </Badge>
                        {t.issue_category && (
                          <Badge variant="secondary" className="capitalize text-xs">
                            {t.issue_category}
                          </Badge>
                        )}
                      </div>
                      <CardDescription className="text-xs">
                        Raised by <strong>{t.name || "User"}</strong> ({t.department || "General"})
                        {t.contact_number ? ` · Contact: ${t.contact_number}` : ""}
                        {" · "}
                        {new Date(t.created_at).toLocaleString("en-IN")}
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openTimeline(t)}
                        className="gap-1.5 text-xs"
                      >
                        <History className="w-3.5 h-3.5" /> Timeline
                      </Button>
                      {t.status !== "completed" && (
                        <Button
                          size="sm"
                          onClick={() => openUpdateModal(t)}
                          className="gap-1.5 text-xs bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full"
                        >
                          <Upload className="w-3.5 h-3.5" /> Update / Proof
                        </Button>
                      )}
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="pt-1 text-sm text-slate-700 dark:text-slate-300 space-y-2">
                  <p className="whitespace-pre-line">{t.issue_description || "No description provided."}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {/* Update Progress & Proof Dialog */}
        <Dialog open={!!updateTicket} onOpenChange={(o) => !o && setUpdateTicket(null)}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>
                Update Progress — {updateTicket?.ticket_number || ""}
              </DialogTitle>
              <DialogDescription>
                Update issue status, record work notes, and upload photo/PDF proof of work.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <div className="space-y-1.5">
                <Label>Status *</Label>
                <Select
                  value={newStatus}
                  onValueChange={(v) =>
                    setNewStatus(v as "in-progress" | "waiting-for-user" | "resolved")
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="in-progress">In Progress</SelectItem>
                    <SelectItem value="waiting-for-user">Waiting for User</SelectItem>
                    <SelectItem value="resolved">
                      Work Done — Submit Proof for Admin Closure
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>Work Progress / Resolution Notes *</Label>
                <Textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Describe inspection findings, repairs completed, parts replaced..."
                  rows={3}
                />
              </div>

              <div className="space-y-1.5">
                <Label>
                  Proof of Work (Photo / PDF, max 5MB){" "}
                  {newStatus === "resolved" ? (
                    <span className="text-red-600">*</span>
                  ) : (
                    <span className="text-xs text-slate-400">(Optional for In Progress)</span>
                  )}
                </Label>
                <Input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={handleFileChange}
                />
                {proofFileName && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                    Attached: {proofFileName}
                  </p>
                )}
                {proofBase64 && proofMime.startsWith("image/") && (
                  <img
                    src={proofBase64}
                    alt="Proof preview"
                    className="mt-2 max-h-40 rounded-lg border border-slate-200 object-contain"
                  />
                )}
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setUpdateTicket(null)}>
                Cancel
              </Button>
              <Button
                onClick={handleValidateBeforeConfirm}
                disabled={submitting}
                className="bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full"
              >
                {submitting ? "Saving..." : "Save Progress"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Full Chronological Timeline Dialog */}
        <Dialog open={!!timelineTicket} onOpenChange={(o) => !o && setTimelineTicket(null)}>
          <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Clock className="w-5 h-5 text-indigo-600" />
                Ticket Timeline — {timelineTicket?.ticket_number || ""}
              </DialogTitle>
              <DialogDescription>
                Complete chronological audit trail of assignment, work updates, and proof of work.
              </DialogDescription>
            </DialogHeader>
            {timelineLoading ? (
              <div className="py-8 text-center text-sm text-slate-500">Loading timeline...</div>
            ) : (
              <div className="space-y-4 py-2">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border text-xs space-y-1">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    Ticket Created • {new Date(timelineTicket?.created_at).toLocaleString("en-IN")}
                  </div>
                  <div className="text-slate-600 dark:text-slate-400">
                    Raised by {timelineTicket?.name || "User"} ({timelineTicket?.department || "General"})
                  </div>
                </div>

                {timelineItems.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-4">
                    No status updates recorded yet.
                  </p>
                ) : (
                  <div className="relative pl-5 border-l-2 border-slate-200 dark:border-slate-700 space-y-4">
                    {timelineItems.map((item) => (
                      <div key={item.id} className="relative space-y-1">
                        <span className="absolute -left-[25px] top-1 w-3 h-3 rounded-full bg-indigo-600 ring-4 ring-white dark:ring-slate-950" />
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {item.actor_name}{" "}
                            <span className="text-slate-400 font-normal uppercase">
                              ({item.actor_role})
                            </span>
                          </span>
                          <span className="text-slate-500">
                            {new Date(item.created_at).toLocaleString("en-IN")}
                          </span>
                        </div>
                        {item.status_to && (
                          <div className="text-xs">
                            <Badge variant="outline" className="text-[11px]">
                              {item.status_from ? `${item.status_from} → ` : ""}
                              {STATUS_LABEL[item.status_to] || item.status_to}
                            </Badge>
                          </div>
                        )}
                        {item.notes && (
                          <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-line">
                            {item.notes}
                          </p>
                        )}
                        {item.proof_url && (
                          <div className="pt-1 space-y-1.5">
                            <a
                              href={item.proof_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
                            >
                              View Proof of Work <ExternalLink className="w-3 h-3" />
                            </a>
                            {!item.proof_url.toLowerCase().endsWith(".pdf") && (
                              <img
                                src={item.proof_url}
                                alt="Proof of work"
                                className="max-h-44 rounded-lg border border-slate-200 object-contain"
                              />
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </DialogContent>
        </Dialog>

        <ConfirmActionDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title="Confirm Ticket Progress Update"
          description={`Update ${updateTicket?.ticket_number || "this ticket"} to "${STATUS_LABEL[newStatus] || newStatus}"?`}
          confirmLabel="Confirm Update"
          onConfirm={handleSubmitUpdate}
          loading={submitting}
        />
      </div>
    </Layout>
  );
}
