import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { CheckCircle2, FileText, PackageCheck, ShieldCheck } from "lucide-react";
import { z } from "zod";
import {
  getPublicDepartments,
  submitPublicRegistration,
} from "@/lib/admin/registrations.functions";
import { PUBLIC_ROLE_OPTIONS } from "@/lib/admin/roleOptions";
import type { AppRole } from "@/lib/admin/users.functions";

const registerSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Full name must be at least 2 characters")
    .max(100, "Full name must be less than 100 characters"),
  email: z
    .string()
    .trim()
    .email("Invalid email address")
    .max(255, "Email must be less than 255 characters"),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters")
    .max(100, "Password must be less than 100 characters"),
  role: z.string().min(1, "Please select a role"),
});

type PublicRole = Exclude<AppRole, "admin">;

const Register = () => {
  const { toast } = useToast();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<PublicRole>("viewer");
  const [departmentId, setDepartmentId] = useState("");
  const [departments, setDepartments] = useState<{ id: string; name: string }[]>([]);
  const [loadingDepts, setLoadingDepts] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await getPublicDepartments();
        if (!active) return;
        if (res.ok) {
          setDepartments(res.departments);
          const mgmt = res.departments.find(
            (d) =>
              d.name.toLowerCase() === "management" ||
              d.name.toLowerCase().includes("management"),
          );
          if (mgmt) {
            setDepartmentId((prev) => prev || mgmt.id);
          }
        }
      } catch (err) {
        console.error("Failed to load departments:", err);
      } finally {
        if (active) setLoadingDepts(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleRoleChange = (val: string) => {
    const nextRole = val as PublicRole;
    setRole(nextRole);
    const mgmtDept = departments.find(
      (d) =>
        d.name.toLowerCase() === "management" ||
        d.name.toLowerCase().includes("management"),
    );
    if (nextRole === "hod" || nextRole === "faculty" || nextRole === "service") {
      if (mgmtDept && departmentId === mgmtDept.id) {
        setDepartmentId("");
      }
    } else if (!departmentId && mgmtDept) {
      setDepartmentId(mgmtDept.id);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const parsed = registerSchema.safeParse({ fullName, email, password, role });
    if (!parsed.success) {
      toast({
        variant: "destructive",
        title: "Validation Error",
        description: parsed.error.errors[0].message,
      });
      return;
    }

    if ((role === "hod" || role === "faculty") && !departmentId) {
      toast({
        variant: "destructive",
        title: "Department Required",
        description: "Please select a department for HOD or Faculty roles.",
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitPublicRegistration({
        data: {
          full_name: fullName.trim(),
          email: email.trim().toLowerCase(),
          password,
          role,
          department_id: departmentId || null,
        },
      });

      if (!res.ok) {
        toast({
          variant: "destructive",
          title: "Registration Failed",
          description: res.error,
        });
        return;
      }

      setSubmitted(true);
      toast({
        title: "Registration Submitted",
        description: "Your registration is pending administrator approval.",
      });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Error",
        description: err?.message || "An unexpected error occurred.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="relative min-h-screen w-full flex items-center justify-center bg-cover bg-center bg-no-repeat p-4 sm:p-6 lg:p-8"
      style={{ backgroundImage: "url('/amc-campus-bg.webp'), url('/amc-campus-bg.jpg')" }}
    >
      <div className="absolute inset-0 bg-gradient-to-br from-white/45 via-slate-50/35 to-indigo-50/45" />

      <div className="relative z-10 w-full max-w-5xl mx-auto rounded-3xl overflow-hidden shadow-[0_24px_60px_-15px_rgba(15,23,42,0.2)] border border-white/80 backdrop-blur-xl grid grid-cols-1 lg:grid-cols-12">
        {/* Left Panel: Brand & Info */}
        <div className="hidden lg:flex lg:col-span-6 flex-col justify-between bg-white/65 backdrop-blur-xl text-slate-900 p-10 border-r border-white/70">
          <div className="space-y-8">
            <div className="flex items-center gap-4">
              <div className="bg-white rounded-xl p-2 shadow-sm border border-slate-200/70 shrink-0">
                <img
                  src="/amc.jpeg"
                  alt="AMC Institutions Logo"
                  className="h-20 w-24 object-contain"
                />
              </div>
              <div className="space-y-1.5">
                <span className="inline-flex items-center px-3 py-0.5 rounded-full text-[11px] font-semibold tracking-wider uppercase bg-indigo-50 text-indigo-700 border border-indigo-200/80">
                  AMC Institutions
                </span>
                <p className="text-xs text-slate-600 font-medium">
                  NAAC A+ &amp; NBA Accredited
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <h1 className="text-3xl xl:text-4xl font-extrabold tracking-tight text-slate-900 leading-tight">
                AMC Procurement <span className="text-indigo-700">Portal</span>
              </h1>
              <p className="text-sm text-slate-700 leading-relaxed">
                Centralized institutional procurement software for managing requisitions,
                vendor quotations, comparative statements, purchase orders, and inventory.
              </p>
            </div>

            <div className="space-y-4 pt-2">
              <div className="flex items-start gap-3.5">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 border border-indigo-200/70 text-indigo-700">
                  <FileText className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">Requisitions &amp; RFQs</p>
                  <p className="text-xs text-slate-600">
                    Raise department requests, collect vendor quotes &amp; build comparative statements
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 border border-indigo-200/70 text-indigo-700">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">Multi-Level Approvals</p>
                  <p className="text-xs text-slate-600">
                    Role-based sign-off workflows for HOD, Principal &amp; Finance teams
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 border border-indigo-200/70 text-indigo-700">
                  <PackageCheck className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">Purchase Orders &amp; Inventory</p>
                  <p className="text-xs text-slate-600">
                    Track POs, goods receipt notes, invoices &amp; department stock in real time
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-8 border-t border-slate-200/70 flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Enterprise Procurement Suite</span>
            <span>AMC Campus</span>
          </div>
        </div>

        {/* Right Panel: Register Form or Success Screen */}
        <div className="lg:col-span-6 bg-white/90 backdrop-blur-xl p-7 sm:p-10 lg:p-12 flex flex-col justify-center">
          <div className="w-full max-w-sm mx-auto space-y-6">
            {submitted ? (
              <div className="space-y-5 text-center py-4">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 border border-emerald-200 text-emerald-600">
                  <CheckCircle2 className="h-8 w-8" />
                </div>
                <div className="space-y-2">
                  <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                    Registration Submitted
                  </h2>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Your registration has been submitted successfully and sent to the{" "}
                    <span className="font-semibold text-slate-800">Pending Approvals</span>{" "}
                    queue. Once an administrator approves your account, you can sign in with your
                    email and password.
                  </p>
                </div>
                <div className="pt-2">
                  <Button
                    asChild
                    className="w-full h-11 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg shadow-sm"
                  >
                    <Link to="/auth">Go to Sign In</Link>
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <h2 className="text-2xl font-bold tracking-tight text-slate-900">Register</h2>
                  <p className="text-sm text-slate-500">
                    Submit your details for administrator approval to access the portal
                  </p>
                </div>

                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="reg-fullname" className="text-sm font-medium text-slate-700">
                      Full Name *
                    </Label>
                    <Input
                      id="reg-fullname"
                      type="text"
                      placeholder="e.g. Dr. Ramesh Kumar"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      required
                      className="h-11 border-slate-200 bg-slate-50/50 focus-visible:bg-white focus-visible:ring-indigo-600"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="reg-email" className="text-sm font-medium text-slate-700">
                      Email address *
                    </Label>
                    <Input
                      id="reg-email"
                      type="email"
                      placeholder="name@amceducation.in"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      className="h-11 border-slate-200 bg-slate-50/50 focus-visible:bg-white focus-visible:ring-indigo-600"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="reg-password" className="text-sm font-medium text-slate-700">
                      Password *
                    </Label>
                    <Input
                      id="reg-password"
                      type="password"
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      minLength={6}
                      className="h-11 border-slate-200 bg-slate-50/50 focus-visible:bg-white focus-visible:ring-indigo-600"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="reg-role" className="text-sm font-medium text-slate-700">
                      Role *
                    </Label>
                    <Select value={role} onValueChange={handleRoleChange}>
                      <SelectTrigger
                        id="reg-role"
                        className="h-11 border-slate-200 bg-slate-50/50 focus:ring-indigo-600"
                      >
                        <SelectValue placeholder="Select role" />
                      </SelectTrigger>
                      <SelectContent>
                        {PUBLIC_ROLE_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="reg-department" className="text-sm font-medium text-slate-700">
                      Department{" "}
                      {role === "hod" || role === "faculty"
                        ? "*"
                        : role === "service"
                          ? "(e.g. Plumbing, Painting, Electrical)"
                          : "(Defaults to Management)"}
                    </Label>
                    <Select
                      value={departmentId}
                      onValueChange={setDepartmentId}
                      disabled={loadingDepts}
                    >
                      <SelectTrigger
                        id="reg-department"
                        className="h-11 border-slate-200 bg-slate-50/50 focus:ring-indigo-600"
                      >
                        <SelectValue
                          placeholder={loadingDepts ? "Loading departments..." : "Choose department"}
                        />
                      </SelectTrigger>
                      <SelectContent>
                        {departments.map((dept) => (
                          <SelectItem key={dept.id} value={dept.id}>
                            {dept.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-[11px] text-slate-500">
                      {role === "hod" || role === "faculty"
                        ? "Select the academic/engineering department for this faculty or HOD."
                        : "Non-academic users default to the Management department."}
                    </p>
                  </div>

                  <Button
                    type="submit"
                    className="w-full h-11 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg shadow-sm transition-colors mt-2"
                    disabled={submitting}
                  >
                    {submitting ? "Submitting..." : "Register"}
                  </Button>
                </form>

                <div className="pt-4 border-t border-slate-100 text-center text-sm text-slate-600">
                  Already approved?{" "}
                  <Link
                    to="/auth"
                    className="font-semibold text-indigo-600 hover:text-indigo-700 hover:underline"
                  >
                    Sign in
                  </Link>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Register;
