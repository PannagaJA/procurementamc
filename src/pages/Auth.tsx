import { useState, useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { z } from "zod";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FileText, PackageCheck, ShieldCheck } from "lucide-react";
import { computePrimaryRole, getRoleDefaultPath, type RoleEntry } from "@/lib/auth";

const authSchema = z.object({
  email: z
    .string()
    .email("Invalid email address")
    .max(255, "Email must be less than 255 characters"),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters")
    .max(100, "Password must be less than 100 characters"),
  fullName: z
    .string()
    .min(2, "Name must be at least 2 characters")
    .max(100, "Name must be less than 100 characters")
    .optional(),
});

const Auth = () => {
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [loading, setLoading] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotStep, setForgotStep] = useState<"enterEmail" | "enterOtp" | "setPassword">(
    "enterEmail",
  );

  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotOtp, setForgotOtp] = useState("");
  const [forgotNewPassword, setForgotNewPassword] = useState("");
  const [forgotLoading, setForgotLoading] = useState(false);
  const navigate = useNavigate();
  const { toast } = useToast();

  // Safe edge-function caller: try supabase.functions.invoke, fall back to direct fetch
  const callEdgeFunction = async (name: string, body: any) => {
    try {
      if ((supabase as any).functions && typeof (supabase as any).functions.invoke === "function") {
        const res = await (supabase as any).functions.invoke(name, { body });
        return res;
      }
    } catch (err) {
      // swallow and try fetch fallback
      console.warn("supabase.functions.invoke failed, falling back to fetch", err);
    }

    // Fallback to direct fetch to Supabase Functions endpoint
    try {
      const base = String(import.meta.env.VITE_SUPABASE_URL || "");
      const apiKey = String(
        import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
          import.meta.env.VITE_SUPABASE_ANON_KEY ||
          "",
      );
      if (!base) throw new Error("Supabase URL not configured");
      const url = `${base.replace(/\/$/, "")}/functions/v1/${name}`;
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: apiKey,
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
      });
      const text = await res.text();
      let parsed: any = { data: null };
      try {
        parsed = JSON.parse(text);
      } catch (e) {
        parsed = { text };
      }
      if (!res.ok) {
        return {
          error: new Error(parsed?.message || `Function ${name} returned ${res.status}`),
          data: parsed,
        };
      }
      return { data: parsed };
    } catch (err) {
      return { error: err };
    }
  };

  const redirectUser = async (userId: string) => {
    try {
      const cachedUserId = localStorage.getItem("amc_user_id");
      const cached = localStorage.getItem("amc_roles");
      if (cached && cachedUserId === userId) {
        const roles: RoleEntry[] = JSON.parse(cached);
        const role = computePrimaryRole(roles);
        if (role) {
          navigate({ to: getRoleDefaultPath(role) });
          return;
        }
      }
      const { data } = await supabase
        .from("user_roles")
        .select("role,department_id")
        .eq("user_id", userId);
      const roles = (data as RoleEntry[]) || [];
      try {
        localStorage.setItem("amc_roles", JSON.stringify(roles));
        localStorage.setItem("amc_user_id", userId);
      } catch (e) {}
      const role = computePrimaryRole(roles);
      navigate({ to: getRoleDefaultPath(role) });
    } catch {
      navigate({ to: "/" });
    }
  };

  useEffect(() => {
    // Check if user is already logged in
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        redirectUser(session.user.id);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (session?.user && (event === "SIGNED_IN" || event === "INITIAL_SESSION")) {
        redirectUser(session.user.id);
      }
    });

    return () => subscription.unsubscribe();
  }, [navigate]);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      // Validate input
      const validation = authSchema.safeParse({
        email,
        password,
        fullName: isLogin ? undefined : fullName,
      });

      if (!validation.success) {
        toast({
          variant: "destructive",
          title: "Validation Error",
          description: validation.error.errors[0].message,
        });
        setLoading(false);
        return;
      }

      if (isLogin) {
        const { data: authData, error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });

        if (error) {
          if (error.message.includes("Invalid login credentials")) {
            toast({
              variant: "destructive",
              title: "Login Failed",
              description: "Invalid email or password. Please try again.",
            });
          } else {
            toast({
              variant: "destructive",
              title: "Login Failed",
              description: error.message,
            });
          }
        } else {
          toast({
            title: "Welcome back!",
            description: "Successfully logged in.",
          });
          if (authData?.user) {
            redirectUser(authData.user.id);
          }
        }
      } else {
        const redirectUrl = `${window.location.origin}/`;
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: redirectUrl,
            data: {
              full_name: fullName,
            },
          },
        });

        if (error) {
          if (error.message.includes("already registered")) {
            toast({
              variant: "destructive",
              title: "Signup Failed",
              description: "This email is already registered. Please login instead.",
            });
          } else {
            toast({
              variant: "destructive",
              title: "Signup Failed",
              description: error.message,
            });
          }
        } else {
          // Try to create a default 'viewer' role for the newly created user.
          try {
            const userId = data?.user?.id;
            let idToUse = userId;

            // If signUp didn't return a user id, try to fetch the current user.
            if (!idToUse) {
              const { data: userData } = await supabase.auth.getUser();
              idToUse = userData?.user?.id;
            }

            if (idToUse) {
              const { error: roleError } = await supabase
                .from("user_roles")
                .insert({ user_id: idToUse, role: "viewer" });

              if (roleError) console.error("Failed to set default role:", roleError);
            }
          } catch (err) {
            console.error("Error setting default role:", err);
          }

          toast({
            title: "Account Created!",
            description: "Your account has been created successfully.",
          });
        }
      }
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "An unexpected error occurred.",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="relative min-h-screen w-full flex items-center justify-center bg-cover bg-center bg-no-repeat p-4 sm:p-6 lg:p-8"
      style={{ backgroundImage: "url('/amc-campus-bg.webp'), url('/amc-campus-bg.jpg')" }}
    >
      {/* Light, airy overlay so the campus background fits cleanly and stays bright */}
      <div className="absolute inset-0 bg-gradient-to-br from-white/45 via-slate-50/35 to-indigo-50/45" />

      <div className="relative z-10 w-full max-w-5xl mx-auto rounded-3xl overflow-hidden shadow-[0_24px_60px_-15px_rgba(15,23,42,0.2)] border border-white/80 backdrop-blur-xl grid grid-cols-1 lg:grid-cols-12">
        {/* Left Panel: Light Frosted Glass Brand & Software Info (hidden on mobile) */}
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

        {/* Right Panel: Light Frosted Glass Login Form */}
        <div className="lg:col-span-6 bg-white/90 backdrop-blur-xl p-7 sm:p-10 lg:p-12 flex flex-col justify-center">
          <div className="w-full max-w-sm mx-auto space-y-6">
            <div className="space-y-1.5">
              <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                {isLogin ? "Welcome back" : "Create an account"}
              </h2>
              <p className="text-sm text-slate-500">
                {isLogin
                  ? "Sign in with your institutional credentials to continue"
                  : "Enter your details to register for the procurement portal"}
              </p>
            </div>

            <form onSubmit={handleAuth} className="space-y-4">
              {!isLogin && (
                <div className="space-y-1.5">
                  <Label htmlFor="fullName" className="text-sm font-medium text-slate-700">
                    Full Name
                  </Label>
                  <Input
                    id="fullName"
                    type="text"
                    placeholder="John Doe"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    required={!isLogin}
                    className="h-11 border-slate-200 bg-slate-50/50 focus-visible:bg-white focus-visible:ring-indigo-600"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="email" className="text-sm font-medium text-slate-700">
                  Email address
                </Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="name@amceducation.in"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="h-11 border-slate-200 bg-slate-50/50 focus-visible:bg-white focus-visible:ring-indigo-600"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password" className="text-sm font-medium text-slate-700">
                    Password
                  </Label>
                  {isLogin && (
                    <button
                      type="button"
                      className="text-xs font-medium text-indigo-600 hover:text-indigo-700 hover:underline"
                      onClick={() => {
                        setForgotOpen(true);
                        setForgotStep("enterEmail");
                        setForgotEmail(email);
                      }}
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <Input
                  id="password"
                  type="password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="h-11 border-slate-200 bg-slate-50/50 focus-visible:bg-white focus-visible:ring-indigo-600"
                />
              </div>

              <Button
                type="submit"
                className="w-full h-11 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg shadow-sm transition-colors mt-2"
                disabled={loading}
              >
                {loading ? "Signing in..." : isLogin ? "Sign In" : "Create Account"}
              </Button>
            </form>

            <div className="pt-4 border-t border-slate-100 text-center text-sm text-slate-600">
              {isLogin ? (
                <>
                  Don&apos;t have an account?{" "}
                  <button
                    type="button"
                    className="font-semibold text-indigo-600 hover:text-indigo-700 hover:underline"
                    onClick={() => setIsLogin(false)}
                  >
                    Sign up
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{" "}
                  <button
                    type="button"
                    className="font-semibold text-indigo-600 hover:text-indigo-700 hover:underline"
                    onClick={() => setIsLogin(true)}
                  >
                    Sign in
                  </button>
                </>
              )}
            </div>

            <div
              className="text-center text-xs text-muted-foreground"
              style={{ opacity: 0.01, userSelect: "text" }}
            >
              <p>
                Developed by{" "}
                <a
                  href="https://riteshn.me"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline"
                  style={{ opacity: 1 }}
                >
                  Ritesh N.
                </a>
              </p>
              <p>USN: 1AM22CI079</p>
            </div>
          </div>
        </div>

        <Dialog open={forgotOpen} onOpenChange={setForgotOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Reset Password</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              {forgotStep === "enterEmail" && (
                <div>
                  <Label>Email</Label>
                  <Input
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    placeholder="your@email.com"
                  />
                  <div className="flex justify-end gap-2 mt-3">
                    <Button variant="outline" onClick={() => setForgotOpen(false)}>
                      Cancel
                    </Button>
                    <Button
                      onClick={async () => {
                        try {
                          setForgotLoading(true);
                          const emailToUse = String((forgotEmail || "").trim());
                          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailToUse)) {
                            toast({
                              variant: "destructive",
                              title: "Invalid email",
                              description: "Please enter a valid email address",
                            });
                            setForgotLoading(false);
                            return;
                          }
                          setForgotEmail(emailToUse);
                          const res = await callEdgeFunction("send-otp", { email: emailToUse });
                          if (res?.error) {
                            // if edge function unavailable, fallback to Supabase email reset
                            const { data, error } = await supabase.auth.resetPasswordForEmail(
                              emailToUse,
                              { redirectTo: window.location.origin + "/auth" },
                            );
                            if (error) throw error;
                            toast({
                              title: "Reset email sent",
                              description: "Check your inbox for a password reset link",
                            });
                            setForgotOpen(false);
                          } else {
                            toast({
                              title: "OTP sent",
                              description: "Check your email for the OTP",
                            });
                            setForgotStep("enterOtp");
                          }
                        } catch (err: any) {
                          console.error("send-otp error", err);
                          toast({
                            variant: "destructive",
                            title: "Error",
                            description: err?.message || "Failed to send OTP/reset email",
                          });
                        } finally {
                          setForgotLoading(false);
                        }
                      }}
                    >
                      {forgotLoading ? "Please wait..." : "Send OTP"}
                    </Button>
                  </div>
                </div>
              )}

              {forgotStep === "enterOtp" && (
                <div>
                  <Label>Enter OTP</Label>
                  <Input
                    value={forgotOtp}
                    onChange={(e) => setForgotOtp(e.target.value)}
                    placeholder="123456"
                  />
                  <div className="flex justify-end gap-2 mt-3">
                    <Button variant="outline" onClick={() => setForgotStep("enterEmail")}>
                      Back
                    </Button>
                    <Button
                      onClick={async () => {
                        try {
                          setForgotLoading(true);
                          const emailToUse = String((forgotEmail || "").trim());
                          const res = await callEdgeFunction("verify-otp", {
                            email: emailToUse,
                            otp: forgotOtp,
                          });
                          if (res?.error) throw res.error;
                          toast({
                            title: "OTP verified",
                            description: "You can now set a new password",
                          });
                          setForgotStep("setPassword");
                        } catch (err: any) {
                          console.error("verify-otp error", err);
                          toast({
                            variant: "destructive",
                            title: "Error",
                            description: err?.message || "OTP verification failed",
                          });
                        } finally {
                          setForgotLoading(false);
                        }
                      }}
                    >
                      {forgotLoading ? "Verifying..." : "Verify OTP"}
                    </Button>
                  </div>
                </div>
              )}

              {forgotStep === "setPassword" && (
                <div>
                  <Label>New Password</Label>
                  <Input
                    type="password"
                    value={forgotNewPassword}
                    onChange={(e) => setForgotNewPassword(e.target.value)}
                    placeholder="New password"
                  />
                  <div className="flex justify-end gap-2 mt-3">
                    <Button variant="outline" onClick={() => setForgotStep("enterOtp")}>
                      Back
                    </Button>
                    <Button
                      onClick={async () => {
                        try {
                          setForgotLoading(true);
                          const emailToUse = String((forgotEmail || "").trim());
                          const res = await callEdgeFunction("reset-password", {
                            email: emailToUse,
                            otp: forgotOtp,
                            newPassword: forgotNewPassword,
                          });
                          if (res?.error) {
                            // fallback: send reset link
                            const { data, error } = await supabase.auth.resetPasswordForEmail(
                              emailToUse,
                              { redirectTo: window.location.origin + "/auth" },
                            );
                            if (error) throw error;
                            toast({
                              title: "Reset email sent",
                              description: "Check your inbox for a password reset link",
                            });
                            setForgotOpen(false);
                          } else {
                            toast({
                              title: "Password changed",
                              description: "You can now login with your new password",
                            });
                            setForgotOpen(false);
                          }
                        } catch (err: any) {
                          console.error("reset-password error", err);
                          toast({
                            variant: "destructive",
                            title: "Error",
                            description: err?.message || "Failed to reset password",
                          });
                        } finally {
                          setForgotLoading(false);
                        }
                      }}
                    >
                      {forgotLoading ? "Please wait..." : "Set Password"}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
};

export default Auth;
