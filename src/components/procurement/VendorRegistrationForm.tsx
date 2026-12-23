import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import {
  Building2,
  Search,
  CheckCircle2,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Loader2,
  Landmark,
  UserCheck,
  FileText,
} from "lucide-react";
import { applyEmpanelment, fetchGstinDetails } from "@/lib/procurement/vendors.functions";

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

type VendorRegistrationFormProps = {
  existingVendors: any[];
  onSuccess: () => Promise<void> | void;
};

export function VendorRegistrationForm({
  existingVendors,
  onSuccess,
}: VendorRegistrationFormProps) {
  const { toast } = useToast();

  // Step 1: GSTIN lookup | Step 2: Full details (auto-filled or manual)
  const [step, setStep] = useState<1 | 2>(1);
  const [isFetchingGstin, setIsFetchingGstin] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [gstVerified, setGstVerified] = useState(false);
  const [fetchWarning, setFetchWarning] = useState<string | null>(null);

  // GSTIN / Statutory & Business Profile
  const [gstNumber, setGstNumber] = useState("");
  const [panNumber, setPanNumber] = useState("");
  const [name, setName] = useState("");
  const [tradeName, setTradeName] = useState("");
  const [taxpayerType, setTaxpayerType] = useState("");
  const [registrationDate, setRegistrationDate] = useState("");
  const [address, setAddress] = useState("");

  // Contact Details (manual)
  const [contactPerson, setContactPerson] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");

  // Bank Remittance Details (manual)
  const [bankName, setBankName] = useState("");
  const [accountNo, setAccountNo] = useState("");
  const [ifsc, setIfsc] = useState("");

  const resetAll = () => {
    setStep(1);
    setGstVerified(false);
    setFetchWarning(null);
    setGstNumber("");
    setPanNumber("");
    setName("");
    setTradeName("");
    setTaxpayerType("");
    setRegistrationDate("");
    setAddress("");
    setContactPerson("");
    setEmail("");
    setPhone("");
    setBankName("");
    setAccountNo("");
    setIfsc("");
  };

  const handleFetchGstin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanGst = gstNumber.trim().toUpperCase();

    if (!GSTIN_REGEX.test(cleanGst)) {
      toast({
        title: "Invalid GSTIN Format",
        description: "Please enter a valid 15-character GSTIN (e.g. 29ABCDE1234F1Z5).",
        variant: "destructive",
      });
      return;
    }

    setGstNumber(cleanGst);
    setFetchWarning(null);

    try {
      setIsFetchingGstin(true);
      const res = await fetchGstinDetails({ data: { gstin: cleanGst } });

      if (res.ok && res.details) {
        setName(res.details.legal_name || "");
        setTradeName(res.details.trade_name || "");
        setTaxpayerType(res.details.taxpayer_type || "");
        setRegistrationDate(res.details.registration_date || "");
        setAddress(res.details.address || "");
        setPanNumber(res.details.pan_number || cleanGst.slice(2, 12));
        setGstVerified(true);
        setFetchWarning(null);
        setStep(2);
        toast({
          title: "GSTIN Details Fetched",
          description: `Loaded registered details for ${res.details.legal_name || cleanGst}.`,
        });
      } else {
        setGstVerified(false);
        setPanNumber((prev) => prev || cleanGst.slice(2, 12));
        setFetchWarning(
          (res as any).error ||
            "Could not fetch GSTIN details automatically. Please enter the details manually.",
        );
        setStep(2);
        toast({
          title: "Manual Entry Required",
          description: "Automatic GSTIN lookup failed. You can fill in the details manually.",
        });
      }
    } catch (err: any) {
      setGstVerified(false);
      setPanNumber((prev) => prev || cleanGst.slice(2, 12));
      setFetchWarning(
        `${err?.message || "GSTIN lookup failed."} Please enter the vendor details manually.`,
      );
      setStep(2);
    } finally {
      setIsFetchingGstin(false);
    }
  };

  const handleContinueManual = () => {
    const cleanGst = gstNumber.trim().toUpperCase();
    if (cleanGst) {
      setGstNumber(cleanGst);
      if (GSTIN_REGEX.test(cleanGst) && !panNumber) {
        setPanNumber(cleanGst.slice(2, 12));
      }
    }
    setGstVerified(false);
    setFetchWarning(
      "Manual entry mode: Fill in the vendor's statutory, contact, and bank details below.",
    );
    setStep(2);
  };

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast({
        title: "Validation Error",
        description: "Vendor Legal Name is required.",
        variant: "destructive",
      });
      return;
    }
    if (!contactPerson.trim()) {
      toast({
        title: "Validation Error",
        description: "Contact Person Name is required.",
        variant: "destructive",
      });
      return;
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      toast({
        title: "Validation Error",
        description: "A valid Email Address is required (e.g. contact@vendor.com).",
        variant: "destructive",
      });
      return;
    }
    const cleanPhone = phone.trim().replace(/[\s-]/g, "");
    if (!cleanPhone || !/^\+?[0-9]{10,15}$/.test(cleanPhone)) {
      toast({
        title: "Validation Error",
        description: "A valid 10-digit Phone/Mobile number is required.",
        variant: "destructive",
      });
      return;
    }
    if (!address.trim()) {
      toast({
        title: "Validation Error",
        description: "Registered Address is required.",
        variant: "destructive",
      });
      return;
    }
    const cleanGst = gstNumber.trim().toUpperCase();
    if (!GSTIN_REGEX.test(cleanGst)) {
      toast({
        title: "Validation Error",
        description: "A valid 15-character GSTIN is required (e.g. 29ABCDE1234F1Z5).",
        variant: "destructive",
      });
      return;
    }
    const cleanPan = panNumber.trim().toUpperCase();
    if (!PAN_REGEX.test(cleanPan)) {
      toast({
        title: "Validation Error",
        description: "A valid 10-character PAN number is required (e.g. ABCDE1234F).",
        variant: "destructive",
      });
      return;
    }
    const duplicatePan = existingVendors.find(
      (v) => String(v.pan_number || "").trim().toUpperCase() === cleanPan,
    );
    if (duplicatePan) {
      toast({
        title: "Duplicate PAN Number",
        description: `Vendor with this PAN (${cleanPan}) already exists (${duplicatePan.name}).`,
        variant: "destructive",
      });
      return;
    }
    if (!bankName.trim()) {
      toast({
        title: "Validation Error",
        description: "Bank Name is required.",
        variant: "destructive",
      });
      return;
    }
    if (!/^[0-9]{6,20}$/.test(accountNo.trim())) {
      toast({
        title: "Validation Error",
        description: "A valid Bank Account Number (6–20 digits) is required.",
        variant: "destructive",
      });
      return;
    }
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc.trim().toUpperCase())) {
      toast({
        title: "Validation Error",
        description: "A valid 11-character Bank IFSC code is required (e.g. HDFC0001234).",
        variant: "destructive",
      });
      return;
    }

    try {
      setIsSubmitting(true);
      const res = await applyEmpanelment({
        data: {
          name: name.trim(),
          contact_person: contactPerson.trim(),
          email: email.trim().toLowerCase(),
          phone: cleanPhone,
          registered_address: address.trim(),
          gst_number: cleanGst,
          pan_number: cleanPan,
          bank_details: {
            account_no: accountNo.trim(),
            ifsc: ifsc.trim().toUpperCase(),
            bank_name: bankName.trim(),
            contact_person: contactPerson.trim(),
            email: email.trim().toLowerCase(),
            phone: cleanPhone,
            trade_name: tradeName.trim() || null,
            taxpayer_type: taxpayerType.trim() || null,
            registration_date: registrationDate.trim() || null,
            gst_verified: gstVerified,
          },
        },
      });

      if (!res.ok) {
        toast({
          title: "Application Failed",
          description: (res as any).error || "Server rejected application",
          variant: "destructive",
        });
        return;
      }

      toast({
        title: "Vendor Application Submitted!",
        description: `Vendor "${res.vendor.name}" registered in 'applied' status. Proceed to Evaluation.`,
      });

      resetAll();
      await onSuccess();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Card className="shadow-sm border-slate-200 dark:border-slate-800">
      <CardHeader className="border-b border-slate-100 dark:border-slate-800/80 pb-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <CardTitle className="text-lg flex items-center gap-2">
              <Building2 className="w-5 h-5 text-blue-600" /> Vendor Empanelment &amp; Registration
            </CardTitle>
            <CardDescription className="mt-1">
              {step === 1
                ? "Enter the vendor's 15-character GSTIN to automatically fetch statutory details, or proceed manually."
                : "Review fetched GSTIN details, complete contact & bank remittance information, and submit."}
            </CardDescription>
          </div>

          {/* Stepper indicator */}
          <div className="flex items-center gap-2 text-xs font-semibold shrink-0">
            <span
              className={`px-2.5 py-1 rounded-full border ${
                step === 1
                  ? "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800"
                  : "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
              }`}
            >
              1. GSTIN Lookup
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
            <span
              className={`px-2.5 py-1 rounded-full border ${
                step === 2
                  ? "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800"
                  : "bg-slate-50 text-slate-400 border-slate-200 dark:bg-slate-900 dark:text-slate-500 dark:border-slate-800"
              }`}
            >
              2. Vendor &amp; Bank Details
            </span>
          </div>
        </div>
      </CardHeader>

      <CardContent className="pt-6">
        {step === 1 ? (
          <form onSubmit={handleFetchGstin} className="max-w-xl mx-auto py-6 space-y-5">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-6 space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="lookup-gstin" className="text-sm font-semibold">
                    GSTIN Number <span className="text-destructive">*</span>
                  </Label>
                  <span className="text-xs text-slate-500 font-mono">
                    {gstNumber.trim().length}/15 characters
                  </span>
                </div>
                <Input
                  id="lookup-gstin"
                  placeholder="e.g. 29ABCDE1234F1Z5"
                  value={gstNumber}
                  onChange={(e) => setGstNumber(e.target.value.toUpperCase())}
                  maxLength={15}
                  className="h-11 font-mono tracking-wider text-base bg-white dark:bg-slate-950"
                  autoFocus
                />
                <p className="text-xs text-slate-500">
                  We will fetch Legal Name, Trade Name, Taxpayer Type, Registration Date, and
                  Registered Address automatically.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 pt-1">
                <Button
                  type="submit"
                  size="lg"
                  disabled={isFetchingGstin}
                  className="flex-1 font-semibold shadow-sm"
                >
                  {isFetchingGstin ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Fetching Details...
                    </>
                  ) : (
                    <>
                      <Search className="w-4 h-4 mr-2" />
                      Fetch Details
                    </>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  disabled={isFetchingGstin}
                  onClick={handleContinueManual}
                >
                  Enter Manually
                </Button>
              </div>
            </div>
          </form>
        ) : (
          <form onSubmit={handleApply} className="space-y-6">
            {/* Status Banner + Back Action */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2">
              <div className="flex items-center gap-2.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setStep(1)}
                  className="gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Change GSTIN
                </Button>

                {gstVerified ? (
                  <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800 gap-1.5 py-1 px-2.5">
                    <CheckCircle2 className="w-3.5 h-3.5" /> GSTIN Verified &amp; Auto-filled
                  </Badge>
                ) : (
                  <Badge className="bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-50 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800 gap-1.5 py-1 px-2.5">
                    <AlertTriangle className="w-3.5 h-3.5" /> Manual Entry Mode
                  </Badge>
                )}
              </div>
            </div>

            {fetchWarning && (
              <div className="rounded-lg border border-amber-200 bg-amber-50/80 dark:border-amber-800/70 dark:bg-amber-950/30 px-4 py-3 text-sm text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-600" />
                <span>{fetchWarning}</span>
              </div>
            )}

            {/* Section 1: GSTIN & Business Profile */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                <FileText className="w-4 h-4 text-blue-600" />
                <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  Statutory &amp; Business Profile
                </h4>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="vgst">
                    GSTIN Number <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="vgst"
                    placeholder="29AAAAA0000A1Z5 (15 characters)"
                    value={gstNumber}
                    onChange={(e) => setGstNumber(e.target.value.toUpperCase())}
                    maxLength={15}
                    className="font-mono"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="vpan">
                    PAN Number <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="vpan"
                    placeholder="AAAAA0000A (10 characters)"
                    value={panNumber}
                    onChange={(e) => setPanNumber(e.target.value.toUpperCase())}
                    maxLength={10}
                    className="font-mono"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="vname">
                    Legal Name <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="vname"
                    placeholder="e.g. GSTINAPI TEST PRIVATE LIMITED"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="vtrade">Trade Name</Label>
                  <Input
                    id="vtrade"
                    placeholder="e.g. GSTINAPI SANDBOX"
                    value={tradeName}
                    onChange={(e) => setTradeName(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="vtaxtype">Taxpayer Type</Label>
                  <Input
                    id="vtaxtype"
                    placeholder="e.g. Regular"
                    value={taxpayerType}
                    onChange={(e) => setTaxpayerType(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="vregdate">Registration Date</Label>
                  <Input
                    id="vregdate"
                    placeholder="e.g. 2020-01-01"
                    value={registrationDate}
                    onChange={(e) => setRegistrationDate(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5 md:col-span-2">
                  <Label htmlFor="vaddress">
                    Registered Office Address <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="vaddress"
                    placeholder="1, Test Building, Test Street, Test Locality — 395010"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    required
                  />
                </div>
              </div>
            </div>

            {/* Section 2: Contact Details (Manual) */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                <UserCheck className="w-4 h-4 text-indigo-600" />
                <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  Contact &amp; Communication Details
                </h4>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="vcontact">
                    Contact Person Name <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="vcontact"
                    placeholder="e.g. Rajesh Kumar"
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="vemail">
                    Official Email Address <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="vemail"
                    type="email"
                    placeholder="e.g. sales@vendor.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="vphone">
                    Phone / WhatsApp Number <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="vphone"
                    type="tel"
                    placeholder="e.g. +91 9876543210"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    required
                  />
                </div>
              </div>
            </div>

            {/* Section 3: Bank Remittance Details (Manual) */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                <Landmark className="w-4 h-4 text-emerald-600" />
                <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  Bank Remittance Details
                </h4>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="vbank">
                    Bank Name <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="vbank"
                    placeholder="e.g. State Bank of India"
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="vacc">
                    Account Number <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="vacc"
                    placeholder="e.g. 987654321012"
                    value={accountNo}
                    onChange={(e) => setAccountNo(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="vifsc">
                    IFSC Code <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="vifsc"
                    placeholder="SBIN0001234 (11 characters)"
                    value={ifsc}
                    onChange={(e) => setIfsc(e.target.value.toUpperCase())}
                    maxLength={11}
                    className="font-mono"
                    required
                  />
                </div>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <Button
                type="submit"
                size="lg"
                disabled={isSubmitting}
                className="font-semibold shadow-md"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Submitting Application...
                  </>
                ) : (
                  "Submit Vendor Application"
                )}
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
