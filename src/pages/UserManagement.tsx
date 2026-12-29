import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import Layout from "@/components/Layout";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Check, Users, Trash2, Plus, UserPlus, Clock, Search, X } from "lucide-react";
import { UserRoleDepartmentFilter } from "@/components/UserRoleDepartmentFilter";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useToast } from "@/hooks/use-toast";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { createAdminUser } from "@/lib/admin/users.functions";
import type { AppRole } from "@/lib/admin/users.functions";
import { getPendingRegistrationsCount } from "@/lib/admin/registrations.functions";
import { ALL_ROLE_OPTIONS } from "@/lib/admin/roleOptions";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { usePagination } from "@/hooks/use-pagination";
import { PaginationControls } from "@/components/PaginationControls";
import { createPaginatedQuery } from "@/lib/utils";

interface UserProfile {
  id: string;
  email: string | null;
  full_name: string | null;
  created_at: string;
  user_roles: { role: string; department_id?: string | null }[];
}

const UserManagement = () => {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [userToDelete, setUserToDelete] = useState<UserProfile | null>(null);
  const [totalUsersCount, setTotalUsersCount] = useState(0);
  const [adminCount, setAdminCount] = useState(0);
  const [principleCount, setPrincipleCount] = useState(0);
  const [librarianCount, setLibrarianCount] = useState(0);
  const [hodCount, setHodCount] = useState(0);
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);
  const [departments, setDepartments] = useState<any[]>([]);
  const [selectedDepartments, setSelectedDepartments] = useState<Record<string, string>>({});
  const { toast } = useToast();
  const { isReadOnly } = useAuth();

  // Debounced search & filters
  const [searchInput, setSearchInput] = useState("");
  const debouncedSearch = useDebouncedValue(searchInput.trim(), 350);
  const [roleFilter, setRoleFilter] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("");

  // Add User Dialog State
  const [showAddUserModal, setShowAddUserModal] = useState(false);
  const [creatingUser, setCreatingUser] = useState(false);
  const [newUserForm, setNewUserForm] = useState<{
    fullName: string;
    email: string;
    role: AppRole;
    departmentId: string;
  }>({
    fullName: "",
    email: "",
    role: "viewer",
    departmentId: "",
  });

  const { pagination, setPage, setPageSize, setTotal } = usePagination(10, 1);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, roleFilter, departmentFilter, setPage]);

  useEffect(() => {
    fetchUsers();
  }, [pagination.page, pagination.pageSize, debouncedSearch, roleFilter, departmentFilter]);

  useEffect(() => {
    fetchDepartments();
    getPendingRegistrationsCount()
      .then((res) => {
        if (res.ok) setPendingApprovalsCount(res.count);
      })
      .catch(() => {});
  }, []);

  const fetchDepartments = async () => {
    try {
      const { data, error } = await supabase.from("departments").select("*").order("name");
      if (error) throw error;
      setDepartments(data || []);
    } catch (e) {
      console.error("Failed to load departments:", e);
    }
  };

  const fetchUsers = async () => {
    setLoading(true);
    try {
      let matchingUserIds: string[] | null = null;
      let excludedUserIds: string[] | null = null;

      if (roleFilter === "pending") {
        const selectedDept = departments.find((d) => d.id === departmentFilter);
        const isMgmtDept = selectedDept?.name?.toLowerCase() === "management";
        if (departmentFilter && !isMgmtDept) {
          matchingUserIds = [];
        } else {
          const { data: assignedRoles, error: assignedError } = await supabase
            .from("user_roles")
            .select("user_id");
          if (assignedError) throw assignedError;
          excludedUserIds = Array.from(
            new Set((assignedRoles || []).map((r) => r.user_id).filter(Boolean)),
          );
        }
      } else if (roleFilter || departmentFilter) {
        let roleQuery = supabase.from("user_roles").select("user_id");
        if (roleFilter) {
          if (roleFilter === "principal") {
            roleQuery = roleQuery.in("role", ["principal", "principle"]);
          } else {
            roleQuery = roleQuery.eq("role", roleFilter as any);
          }
        }
        if (departmentFilter) {
          const selectedDept = departments.find((d) => d.id === departmentFilter);
          if (selectedDept?.name?.toLowerCase() === "management") {
            roleQuery = roleQuery.or(`department_id.eq.${departmentFilter},department_id.is.null`);
          } else {
            roleQuery = roleQuery.eq("department_id", departmentFilter);
          }
        }

        const { data: filteredRoles, error: filterError } = await roleQuery;
        if (filterError) throw filterError;
        matchingUserIds = Array.from(
          new Set((filteredRoles || []).map((r) => r.user_id).filter(Boolean)),
        );
      }

      if (matchingUserIds !== null && matchingUserIds.length === 0) {
        setUsers([]);
        setTotal(0);
      } else {
        let profilesQuery = supabase
          .from("profiles")
          .select("*", { count: "exact" })
          .order("created_at", { ascending: false });

        if (matchingUserIds !== null) {
          profilesQuery = profilesQuery.in("id", matchingUserIds);
        }
        if (excludedUserIds !== null && excludedUserIds.length > 0) {
          profilesQuery = profilesQuery.not("id", "in", `(${excludedUserIds.join(",")})`);
        }
        if (debouncedSearch) {
          const safe = debouncedSearch.replace(/[,()]/g, " ").trim();
          if (safe) {
            profilesQuery = profilesQuery.or(`full_name.ilike.%${safe}%,email.ilike.%${safe}%`);
          }
        }

        const {
          data: profiles,
          error: profilesError,
          count,
        } = await profilesQuery.range(
          (pagination.page - 1) * pagination.pageSize,
          pagination.page * pagination.pageSize - 1,
        );

        if (profilesError) throw profilesError;

        // Get user roles for fetched profiles
        const profileIds = (profiles || []).map((p) => p.id);
        let roles: any[] = [];
        if (profileIds.length > 0) {
          const { data: fetchedRoles, error: rolesError } = await supabase
            .from("user_roles")
            .select("*")
            .in("user_id", profileIds);
          if (rolesError) throw rolesError;
          roles = fetchedRoles || [];
        }

        // Combine profiles with roles
        const usersWithRoles =
          profiles?.map((profile) => ({
            ...profile,
            user_roles: roles.filter((role) => role.user_id === profile.id) || [],
          })) || [];

        setUsers(usersWithRoles);
        setTotal(count || 0);
      }

      // Fetch total users count in database (unfiltered)
      const { count: totalUsersResult } = await supabase
        .from("profiles")
        .select("*", { count: "exact", head: true });

      setTotalUsersCount(totalUsersResult || 0);

      // Fetch admin count separately
      const { count: adminCountResult } = await supabase
        .from("user_roles")
        .select("*", { count: "exact", head: true })
        .eq("role", "admin");

      setAdminCount(adminCountResult || 0);

      // Fetch principle count separately
      const { count: principleCountResult } = await supabase
        .from("user_roles")
        .select("*", { count: "exact", head: true })
        .eq("role", "principle");

      setPrincipleCount(principleCountResult || 0);

      // Fetch librarian count separately
      const { count: librarianCountResult } = await supabase
        .from("user_roles")
        .select("*", { count: "exact", head: true })
        .eq("role", "librarian");

      setLibrarianCount(librarianCountResult || 0);

      // Fetch HOD count separately
      const { count: hodCountResult } = await supabase
        .from("user_roles")
        .select("*", { count: "exact", head: true })
        .eq("role", "hod");

      setHodCount(hodCountResult || 0);
    } catch (error) {
      console.error("Error fetching users:", error);
    } finally {
      setLoading(false);
    }
  };

  const promoteToAdmin = async (userId: string, email?: string | null) => {
    try {
      // Ensure roles are exclusive: remove principle/viewer/librarian then add admin
      const { error: deleteError } = await supabase
        .from("user_roles")
        .delete()
        .eq("user_id", userId)
        .in("role", ["principle", "viewer", "librarian", "hod"]);

      if (deleteError) throw deleteError;

      const { error: insertError } = await supabase
        .from("user_roles")
        .insert({ user_id: userId, role: "admin" });

      if (insertError) throw insertError;

      // Update local state to only admin
      setUsers((prev) =>
        prev.map((user) => {
          if (user.id === userId) {
            return {
              ...user,
              user_roles: [{ role: "admin" }],
            };
          }
          return user;
        }),
      );

      toast({
        title: "User promoted",
        description: `${email} has been promoted to admin.`,
      });
    } catch (error: any) {
      console.error("Error promoting user:", error);
      toast({
        variant: "destructive",
        title: "Promotion failed",
        description: error.message || "Failed to promote user to admin.",
      });
    }
  };

  const setUserRole = async (
    userId: string,
    email: string | null | undefined,
    newRole: string,
    departmentId?: string,
  ) => {
    try {
      // Find management department if needed for non-academic roles
      const mgmtDept = departments.find(
        (d) => d.name.toLowerCase() === "management" || d.name.toLowerCase().includes("management"),
      );

      // Determine the department_id to store
      let finalDeptId: string | null = null;
      if (newRole === "hod" || newRole === "faculty") {
        finalDeptId = departmentId || null;
      } else {
        finalDeptId = departmentId || mgmtDept?.id || null;
      }

      // Delete existing roles for this user
      const { error: deleteError } = await supabase
        .from("user_roles")
        .delete()
        .eq("user_id", userId);

      if (deleteError) throw deleteError;

      // Insert new role
      const insertPayload: any = {
        user_id: userId,
        role: newRole,
      };
      if (finalDeptId) {
        insertPayload.department_id = finalDeptId;
      }

      const { error: insertError } = await supabase.from("user_roles").insert(insertPayload);

      if (insertError) throw insertError;

      // Update local state
      setUsers((prev) =>
        prev.map((u) => {
          if (u.id === userId) {
            return {
              ...u,
              user_roles: [
                {
                  role: newRole,
                  department_id: finalDeptId,
                },
              ],
            };
          }
          return u;
        }),
      );

      toast({
        title: "User Role Updated",
        description: `${email} has been updated to ${newRole}.`,
      });
    } catch (error: any) {
      console.error("Error changing user role:", error);
      toast({
        variant: "destructive",
        title: "Role change failed",
        description: error.message || "Failed to change user role.",
      });
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUserForm.email || !newUserForm.fullName) {
      toast({
        variant: "destructive",
        title: "Validation Error",
        description: "Name and email are required.",
      });
      return;
    }

    try {
      setCreatingUser(true);
      // Auto-assign management department for non-academic roles if no department selected
      const mgmtDept = departments.find(
        (d) => d.name.toLowerCase() === "management" || d.name.toLowerCase().includes("management"),
      );
      let chosenDeptId: string | null = null;
      if (newUserForm.role === "hod" || newUserForm.role === "faculty") {
        chosenDeptId = newUserForm.departmentId || null;
      } else {
        chosenDeptId = newUserForm.departmentId || mgmtDept?.id || null;
      }

      const res = await createAdminUser({
        data: {
          email: newUserForm.email,
          full_name: newUserForm.fullName,
          password: "Password@123",
          role: newUserForm.role,
          department_id: chosenDeptId,
        },
      });

      if (!res.ok) {
        toast({
          variant: "destructive",
          title: "User Creation Failed",
          description: res.error,
        });
        return;
      }

      toast({
        title: "User Created Successfully",
        description: `${newUserForm.fullName} (${newUserForm.email}) added with default password Password@123.`,
      });

      setShowAddUserModal(false);
      setNewUserForm({
        fullName: "",
        email: "",
        role: "viewer",
        departmentId: "",
      });

      // Refresh users list
      await fetchUsers();
    } catch (err: any) {
      console.error("Failed to create user:", err);
      toast({
        variant: "destructive",
        title: "Error",
        description: err.message || "An unexpected error occurred.",
      });
    } finally {
      setCreatingUser(false);
    }
  };

  const deleteUser = async (userId: string, email?: string | null) => {
    try {
      // Delete from user_roles first
      const { error: rolesError } = await supabase
        .from("user_roles")
        .delete()
        .eq("user_id", userId);

      if (rolesError) throw rolesError;

      // Delete from profiles
      const { error: profileError } = await supabase.from("profiles").delete().eq("id", userId);

      if (profileError) throw profileError;

      // Update local state
      setUsers((prev) => prev.filter((u) => u.id !== userId));

      toast({
        title: "User deleted",
        description: `${email} has been deleted successfully.`,
      });

      setUserToDelete(null);
    } catch (error: any) {
      console.error("Error deleting user:", error);
      toast({
        variant: "destructive",
        title: "Deletion failed",
        description: error.message || "Failed to delete user.",
      });
    }
  };

  const getUserRole = (userRoles: { role: string }[]) => {
    if (!userRoles || userRoles.length === 0) return "Pending";
    const primary = userRoles[0]?.role;
    if (!primary) return "Pending";
    // Format role into readable label
    switch (primary) {
      case "admin":
        return "Admin";
      case "principal":
      case "principle":
        return "Principal";
      case "hod":
        return "HOD";
      case "librarian":
        return "Librarian";
      case "viewer":
        return "Viewer";
      case "faculty":
        return "Faculty";
      case "requester":
        return "Requester";
      case "stores":
        return "Stores";
      case "security":
        return "Security";
      case "finance":
        return "Finance";
      case "procurement_officer":
        return "Procurement Officer";
      case "procurement_executive":
        return "Procurement Executive";
      case "purchase_committee":
        return "Purchase Committee";
      case "evp":
        return "EVP";
      case "chairman":
        return "Chairman";
      case "vice_chairman":
        return "Vice Chairman";
      case "auditor":
        return "Auditor (read-only)";
      case "corporate_office":
        return "Corporate Office (read-only)";
      case "director_admin_finance":
        return "Director Admin & Finance";
      default:
        return primary.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    }
  };

  const getRoleBadge = (user: UserProfile) => {
    const role = getUserRole(user.user_roles);
    const variants: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
      Admin: "default",
      Principal: "secondary",
      HOD: "secondary",
      Librarian: "secondary",
      Viewer: "outline",
      Pending: "outline",
    };

    return <Badge variant={variants[role] || "secondary"}>{role}</Badge>;
  };

  const userFilterRoleOptions = [
    ...ALL_ROLE_OPTIONS,
    { value: "pending", label: "Pending (No Role)" },
  ];

  return (
    <Layout>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-3xl font-bold tracking-tight">User Management</h2>
            <p className="text-muted-foreground">Manage user roles and permissions</p>
          </div>
          {!isReadOnly && (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                asChild
                variant="outline"
                className="relative gap-2 border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100 hover:text-indigo-900 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-900/60 shadow-sm"
              >
                <Link to="/users/pending-approvals">
                  <Clock className="w-4 h-4" />
                  Pending Approvals
                  {pendingApprovalsCount > 0 && (
                    <span className="absolute -top-2 -right-2 inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold bg-rose-600 text-white shadow-sm ring-2 ring-background">
                      {pendingApprovalsCount > 99 ? "99+" : pendingApprovalsCount}
                    </span>
                  )}
                </Link>
              </Button>
              <Button
                onClick={() => setShowAddUserModal(true)}
                className="gap-2 bg-[#0B1437] hover:bg-[#111f54] text-white shadow-sm"
              >
                <UserPlus className="w-4 h-4" />
                Add User
              </Button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-5 gap-6">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Total Users</CardTitle>
              <Users className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{totalUsersCount}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Admin Users</CardTitle>
              <Check className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{adminCount}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Principle Users</CardTitle>
              <Check className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{principleCount}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Librarian Users</CardTitle>
              <Check className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{librarianCount}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">HOD Users</CardTitle>
              <Check className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{hodCount}</div>
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative w-full sm:w-80">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by name or email..."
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
            roleOptions={userFilterRoleOptions}
            departments={departments}
          />
        </div>

        <div className="overflow-x-auto rounded-xl border border-border/60 bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Department</TableHead>
                <TableHead>Registration Date</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                [...Array(5)].map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={6}>
                      <Skeleton className="h-10 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : users.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                    {debouncedSearch || roleFilter || departmentFilter
                      ? "No users match your search or filter criteria."
                      : "No users found."}
                  </TableCell>
                </TableRow>
              ) : (
                users.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell className="font-medium">{user.full_name || "N/A"}</TableCell>
                    <TableCell>{user.email}</TableCell>
                    <TableCell>{getRoleBadge(user)}</TableCell>
                    <TableCell>
                      {(() => {
                        const userRole = user.user_roles?.[0]?.role;
                        const deptId = user.user_roles?.[0]?.department_id;
                        const isAcademicRole = userRole === "hod" || userRole === "faculty";

                        // Show department Select dropdown for HOD and Faculty
                        if (
                          !isReadOnly &&
                          (isAcademicRole || selectedDepartments[user.id] !== undefined)
                        ) {
                          return (
                            <Select
                              value={selectedDepartments[user.id] ?? deptId ?? ""}
                              onValueChange={(newDeptId) => {
                                setSelectedDepartments((p) => ({ ...p, [user.id]: newDeptId }));
                                const currentRole = userRole || "faculty";
                                setUserRole(user.id, user.email, currentRole, newDeptId);
                              }}
                            >
                              <SelectTrigger className="w-48">
                                <SelectValue placeholder="Select dept" />
                              </SelectTrigger>
                              <SelectContent>
                                {departments.map((d) => (
                                  <SelectItem key={d.id} value={d.id}>
                                    {d.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          );
                        }

                        // For non-HOD and non-Faculty, display their department name or default to "Management"
                        const dept = departments.find((d) => d.id === deptId);
                        if (dept) return dept.name;
                        return "Management";
                      })()}
                    </TableCell>
                    <TableCell>{new Date(user.created_at).toLocaleDateString()}</TableCell>
                    <TableCell className="text-right">
                      <div
                        className={isReadOnly ? "hidden" : "flex items-center justify-end gap-2"}
                      >
                        {getUserRole(user.user_roles) === "Pending" && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => promoteToAdmin(user.id, user.email)}
                          >
                            Set to Admin
                          </Button>
                        )}
                        {getUserRole(user.user_roles) !== "Pending" && (
                          <Select
                            value={user.user_roles?.[0]?.role || "viewer"}
                            onValueChange={(value) => {
                              const currentDept = user.user_roles?.[0]?.department_id;
                              if (value === "hod" || value === "faculty") {
                                setUserRole(user.id, user.email, value, currentDept || undefined);
                                setSelectedDepartments((p) => ({
                                  ...p,
                                  [user.id]: p[user.id] || currentDept || "",
                                }));
                              } else {
                                setSelectedDepartments((p) => {
                                  const copy = { ...p };
                                  delete copy[user.id];
                                  return copy;
                                });
                                setUserRole(user.id, user.email, value);
                              }
                            }}
                          >
                            <SelectTrigger className="w-36">
                              <SelectValue placeholder="Select an option" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="admin">Admin</SelectItem>
                              <SelectItem value="principal">Principal</SelectItem>
                              <SelectItem value="hod">HOD</SelectItem>
                              <SelectItem value="faculty">Faculty</SelectItem>
                              <SelectItem value="librarian">Librarian</SelectItem>
                              <SelectItem value="procurement_officer">
                                Procurement Officer
                              </SelectItem>
                              <SelectItem value="procurement_executive">
                                Procurement Executive
                              </SelectItem>
                              <SelectItem value="purchase_committee">Purchase Committee</SelectItem>
                              <SelectItem value="stores">Stores</SelectItem>
                              <SelectItem value="security">Security</SelectItem>
                              <SelectItem value="service">Service</SelectItem>
                              <SelectItem value="finance">Finance</SelectItem>
                              <SelectItem value="evp">EVP</SelectItem>
                              <SelectItem value="chairman">Chairman</SelectItem>
                              <SelectItem value="vice_chairman">Vice Chairman</SelectItem>
                              <SelectItem value="auditor">Auditor (read-only)</SelectItem>
                              <SelectItem value="corporate_office">
                                Corporate Office (read-only)
                              </SelectItem>
                              <SelectItem value="director_admin_finance">
                                Director (Admin & Fin)
                              </SelectItem>
                              <SelectItem value="requester">Requester</SelectItem>
                              <SelectItem value="user">User</SelectItem>
                              <SelectItem value="viewer">Viewer</SelectItem>
                            </SelectContent>
                          </Select>
                        )}
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button
                              variant="destructive"
                              size="sm"
                              onClick={() => setUserToDelete(user)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Delete User</AlertDialogTitle>
                              <AlertDialogDescription>
                                Are you sure you want to delete {userToDelete?.email}? This action
                                cannot be undone.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel onClick={() => setUserToDelete(null)}>
                                Cancel
                              </AlertDialogCancel>
                              <AlertDialogAction
                                onClick={() =>
                                  userToDelete && deleteUser(userToDelete.id, userToDelete.email)
                                }
                                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                              >
                                Delete
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        <PaginationControls
          currentPage={pagination.page}
          totalPages={Math.ceil(pagination.total / pagination.pageSize)}
          pageSize={pagination.pageSize}
          totalItems={pagination.total}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />

        {/* Add User Modal */}
        <Dialog open={showAddUserModal} onOpenChange={setShowAddUserModal}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-xl font-bold">
                <UserPlus className="w-5 h-5 text-indigo-600" />
                Add New User
              </DialogTitle>
              <DialogDescription>
                Create a new user account in Supabase and configure their institutional role and
                department.
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleCreateUser} className="space-y-4 pt-2">
              <div className="space-y-1.5">
                <Label htmlFor="new-fullname">Full Name *</Label>
                <Input
                  id="new-fullname"
                  required
                  placeholder="e.g. Dr. Ramesh Kumar"
                  value={newUserForm.fullName}
                  onChange={(e) =>
                    setNewUserForm((prev) => ({ ...prev, fullName: e.target.value }))
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="new-email">Email Address *</Label>
                <Input
                  id="new-email"
                  type="email"
                  required
                  placeholder="e.g. ramesh.kumar@institution.edu"
                  value={newUserForm.email}
                  onChange={(e) => setNewUserForm((prev) => ({ ...prev, email: e.target.value }))}
                />
              </div>

              <div className="p-3 bg-muted/40 rounded-lg border border-border/50 text-xs text-muted-foreground flex flex-col gap-1">
                <span className="font-semibold text-foreground">Default Credentials:</span>
                <span>
                  The initial password for this account will be automatically set to{" "}
                  <strong className="text-foreground font-mono">Password@123</strong>.
                </span>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="new-role">Assign Role *</Label>
                <Select
                  value={newUserForm.role}
                  onValueChange={(val) => {
                    const role = val as AppRole;
                    const mgmtDept = departments.find(
                      (d) =>
                        d.name.toLowerCase() === "management" ||
                        d.name.toLowerCase().includes("management"),
                    );
                    setNewUserForm((prev) => ({
                      ...prev,
                      role,
                      departmentId:
                        role === "hod" || role === "faculty" || role === "service"
                          ? prev.departmentId
                          : prev.departmentId || mgmtDept?.id || "",
                    }));
                  }}
                >
                  <SelectTrigger id="new-role">
                    <SelectValue placeholder="Select role" />
                  </SelectTrigger>
                  <SelectContent>
                    {ALL_ROLE_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="new-department">
                  Department{" "}
                  {newUserForm.role === "hod" || newUserForm.role === "faculty"
                    ? "*"
                    : newUserForm.role === "service"
                      ? "(e.g. Plumbing, Painting, Electrical)"
                      : "(Defaults to Management)"}
                </Label>
                <Select
                  value={newUserForm.departmentId}
                  onValueChange={(val) =>
                    setNewUserForm((prev) => ({ ...prev, departmentId: val }))
                  }
                >
                  <SelectTrigger id="new-department">
                    <SelectValue placeholder="Choose department" />
                  </SelectTrigger>
                  <SelectContent>
                    {departments.map((dept) => (
                      <SelectItem key={dept.id} value={dept.id}>
                        {dept.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-[11px] text-muted-foreground">
                  {newUserForm.role === "hod" || newUserForm.role === "faculty"
                    ? "Select the academic/engineering department for this faculty or HOD."
                    : "Non-academic users default to the Management department."}
                </p>
              </div>

              <DialogFooter className="pt-3 gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowAddUserModal(false)}
                  disabled={creatingUser}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={creatingUser}
                  className="bg-[#0B1437] hover:bg-[#111f54] text-white gap-1.5"
                >
                  {creatingUser ? "Creating User..." : "Save & Create User"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    </Layout>
  );
};

export default UserManagement;
