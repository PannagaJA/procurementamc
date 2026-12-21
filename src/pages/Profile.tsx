import { useEffect, useState } from "react";
import Layout from "@/components/Layout";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { ConfirmActionDialog } from "@/components/ConfirmActionDialog";
import { Building2, KeyRound, Mail, ShieldCheck, User } from "lucide-react";

export default function Profile() {
  const { toast } = useToast();
  const { user, userId, roles, primaryRole } = useAuth();
  const [fullName, setFullName] = useState("");
  const [deptNames, setDeptNames] = useState<string[]>([]);
  const [savingName, setSavingName] = useState(false);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [confirmPwOpen, setConfirmPwOpen] = useState(false);
  const [savingPw, setSavingPw] = useState(false);

  useEffect(() => {
    if (!userId) return;
    supabase
      .from("profiles")
      .select("full_name")
      .eq("id", userId)
      .maybeSingle()
      .then(({ data }) => {
        setFullName(data?.full_name || user?.user_metadata?.full_name || "");
      });

    const deptIds = Array.from(new Set((roles || []).map((r) => r.department_id).filter(Boolean))) as string[];
    if (deptIds.length > 0) {
      supabase
        .from("departments")
        .select("name")
        .in("id", deptIds)
        .then(({ data }) => {
          setDeptNames((data || []).map((d) => d.name));
        });
    } else {
      setDeptNames([]);
    }
  }, [userId, roles, user]);

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !userId) {
      toast({
        variant: "destructive",
        title: "Full name required",
        description: "Please enter your full name.",
      });
      return;
    }
    setSavingName(true);
    try {
      const clean = fullName.trim();
      const { error: profErr } = await supabase
        .from("profiles")
        .update({ full_name: clean, updated_at: new Date().toISOString() })
        .eq("id", userId);
      if (profErr) throw profErr;
      await supabase.auth.updateUser({ data: { full_name: clean } });
      toast({ title: "Profile Updated", description: "Your display name has been saved." });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Update failed",
        description: err?.message || "Could not update profile.",
      });
    } finally {
      setSavingName(false);
    }
  };

  const handleValidatePassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      toast({
        variant: "destructive",
        title: "Password too short",
        description: "Password must be at least 6 characters.",
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      toast({
        variant: "destructive",
        title: "Passwords do not match",
        description: "Ensure both password fields match.",
      });
      return;
    }
    setConfirmPwOpen(true);
  };

  const handleUpdatePassword = async () => {
    setConfirmPwOpen(false);
    setSavingPw(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setNewPassword("");
      setConfirmPassword("");
      toast({ title: "Password Changed", description: "Your password has been updated." });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Password change failed",
        description: err?.message || "Could not update password.",
      });
    } finally {
      setSavingPw(false);
    }
  };

  return (
    <Layout>
      <div className="w-full max-w-3xl space-y-6 pb-10">
        <div className="border-b border-slate-200 dark:border-slate-800 pb-5">
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2.5">
            <User className="w-7 h-7 text-indigo-600" />
            My Profile
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            View your assigned role, department, and manage your account credentials.
          </p>
        </div>

        {/* Account Summary */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Account Details</CardTitle>
            <CardDescription>Institutional identity and assigned service department.</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div className="space-y-1">
              <div className="text-xs text-muted-foreground flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5" /> Email Address
              </div>
              <div className="font-medium break-all">{user?.email || "—"}</div>
            </div>
            <div className="space-y-1">
              <div className="text-xs text-muted-foreground flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" /> Assigned Role
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Badge className="capitalize">{primaryRole || "Staff"}</Badge>
              </div>
            </div>
            <div className="space-y-1 sm:col-span-2">
              <div className="text-xs text-muted-foreground flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5" /> Department(s)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {deptNames.length > 0 ? (
                  deptNames.map((d) => (
                    <Badge key={d} variant="outline">
                      {d}
                    </Badge>
                  ))
                ) : (
                  <span className="text-muted-foreground text-xs">General / Unassigned</span>
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Edit Name */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Display Name</CardTitle>
            <CardDescription>Update how your name appears on ticket updates and timelines.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveName} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="profile-name">Full Name *</Label>
                <Input
                  id="profile-name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your full name"
                />
              </div>
              <Button
                type="submit"
                disabled={savingName}
                className="bg-[#0B1437] hover:bg-[#111f54] text-white rounded-full"
              >
                {savingName ? "Saving..." : "Save Name"}
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Change Password */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-indigo-600" />
              Change Password
            </CardTitle>
            <CardDescription>Update your account password (minimum 6 characters).</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleValidatePassword} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="new-pw">New Password *</Label>
                  <Input
                    id="new-pw"
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="At least 6 characters"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="confirm-pw">Confirm Password *</Label>
                  <Input
                    id="confirm-pw"
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                  />
                </div>
              </div>
              <Button
                type="submit"
                disabled={savingPw}
                variant="outline"
                className="rounded-full"
              >
                {savingPw ? "Updating..." : "Update Password"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <ConfirmActionDialog
          open={confirmPwOpen}
          onOpenChange={setConfirmPwOpen}
          title="Confirm Password Change"
          description="Are you sure you want to update your account password?"
          confirmLabel="Update Password"
          onConfirm={handleUpdatePassword}
          loading={savingPw}
        />
      </div>
    </Layout>
  );
}
