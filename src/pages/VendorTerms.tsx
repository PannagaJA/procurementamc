import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Award,
  CheckCircle2,
  Download,
  FileCheck,
  FileText,
  Receipt,
  ShieldAlert,
  Truck,
} from "lucide-react";

export default function VendorTerms() {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Public Header */}
      <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/amc.jpeg"
              alt="AMC Institutions"
              className="h-11 w-14 rounded-lg object-contain bg-white p-1 border border-slate-200"
            />
            <div>
              <p className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-tight">
                AMC Institutions · Procurement Cell
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Vendor Terms, Conditions &amp; P2P SOP Guidelines
              </p>
            </div>
          </div>

          <a
            href="/draft-p2p-sop-v2.pdf"
            download="Draft P2P SOP-V2.pdf"
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold bg-[#0B1437] hover:bg-[#111f54] text-white shadow-sm transition-colors"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>Download P2P SOP (PDF)</span>
          </a>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 space-y-6">
        {/* Hero Banner */}
        <div className="rounded-2xl bg-gradient-to-br from-indigo-900 via-slate-900 to-blue-950 text-white p-6 sm:p-8 shadow-lg space-y-3">
          <Badge className="bg-blue-500/20 text-blue-200 border border-blue-400/30 hover:bg-blue-500/20">
            Reference: Draft P2P SOP-V2
          </Badge>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            Vendor Terms, Conditions &amp; Mandatory Documentation
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 max-w-3xl leading-relaxed">
            All empanelled and participating vendors supplying goods, software, or services to AMC
            Engineering College / AMC Institutions are governed by the Procure-to-Pay (P2P)
            Standard Operating Procedure (SOP-V2) summarized below.
          </p>
        </div>

        {/* Section 1: Empanelment & Required Documents */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <FileCheck className="w-5 h-5 text-indigo-600 shrink-0" />
              1. Vendor Empanelment &amp; Mandatory Documents (SOP §8.2)
            </CardTitle>
            <CardDescription>
              Vendors must submit verified statutory and banking records prior to EVP empanelment
              approval (valid for 1 year).
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm text-slate-700 dark:text-slate-300">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
              <span>
                <strong>Statutory Registrations:</strong> Valid 15-character GSTIN certificate and
                PAN card copy.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
              <span>
                <strong>Banking Details:</strong> Bank name, account number, IFSC code, and
                cancelled cheque / mandate form for NEFT/RTGS.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
              <span>
                <strong>Official Contact:</strong> Authorized contact person, official email ID,
                and active 10-digit WhatsApp/mobile number for RFQ &amp; PO dispatch.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
              <span>
                <strong>Registered Address &amp; Scope:</strong> Complete registered business
                address and product/service categories supplied.
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Section 2: RFQ & Quotation Rules */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <FileText className="w-5 h-5 text-blue-600 shrink-0" />
              2. Request for Quotation (RFQ) &amp; Bidding Terms (SOP §8.4)
            </CardTitle>
            <CardDescription>
              Competitive bidding rules governing all institutional RFQ invitations.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
            <p>
              • <strong>Strict Submission Deadline:</strong> Quotations must be submitted through
              your unique vendor portal link before the stated RFQ deadline. Late submissions are
              automatically blocked by the system.
            </p>
            <p>
              • <strong>Itemized &amp; Transparent Pricing:</strong> Vendors must quote unit prices,
              applicable GST/tax amounts, delivery timeline (in days), and warranty/support terms.
            </p>
            <p>
              • <strong>Quotation Validity:</strong> Submitted quotations must remain valid for a
              minimum of <strong>30 days</strong> past the RFQ response deadline.
            </p>
            <p>
              • <strong>Confidentiality:</strong> Vendor portal links contain an isolated security
              token and must not be forwarded or shared.
            </p>
          </CardContent>
        </Card>

        {/* Section 3: PO, Delivery & GRN */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <Truck className="w-5 h-5 text-amber-600 shrink-0" />
              3. Purchase Orders, Delivery &amp; GRN Inspection (SOP §8.5–§8.6)
            </CardTitle>
            <CardDescription>
              Rules for order fulfillment, gate entry, and technical acceptance.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
            <p>
              • <strong>Authorized PO Only:</strong> No supplies or services should be delivered
              without an official, approved Purchase Order (PO) issued by the Procurement Cell.
            </p>
            <p>
              • <strong>Delivery Challan (DC) &amp; GRN:</strong> All physical deliveries must
              report to Central Stores with a valid Delivery Challan referencing the PO number.
              Quantities exceeding the PO ordered quantity will be rejected.
            </p>
            <p>
              • <strong>Technical Verification:</strong> Goods are subject to quality and technical
              inspection by the concerned HOD/Department before GRN acceptance. For Services/AMC, a
              signed Completion Certificate is required.
            </p>
          </CardContent>
        </Card>

        {/* Section 4: Invoicing & 3-Way Match */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <Receipt className="w-5 h-5 text-emerald-600 shrink-0" />
              4. Invoicing, Three-Way Match &amp; Payment Terms (SOP §8.7)
            </CardTitle>
            <CardDescription>
              Financial settlement is strictly governed by automated Three-Way Matching.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
            <p>
              • <strong>Three-Way Match Gate:</strong> Invoices are released for payment only when
              the <strong>Purchase Order (PO)</strong>, <strong>Accepted GRN</strong> (or Service
              Completion Certificate), and <strong>Vendor Tax Invoice</strong> match.
            </p>
            <p>
              • <strong>Short Delivery / Discrepancies:</strong> Any over-billing beyond accepted
              GRN quantities or PO rates places the invoice on hold; only verified payable amounts
              (less documented deductions) will be disbursed via NEFT/RTGS.
            </p>
          </CardContent>
        </Card>

        {/* Section 5: Performance & Debarment */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <Award className="w-5 h-5 text-purple-600 shrink-0" />
              5. Vendor Performance Rating &amp; Debarment Policy (Annexure 4)
            </CardTitle>
            <CardDescription>
              Ongoing vendor compliance and grounds for suspension or blacklisting.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
            <p>
              • <strong>6-Pillar Annual Scorecard:</strong> Vendors are evaluated across Quality,
              Delivery Timeliness, Price Competitiveness, After-Sales Service, Safety, and
              Commercial Compliance.
            </p>
            <div className="flex items-start gap-2 text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg p-3">
              <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" />
              <span>
                <strong>Debarment Clause:</strong> Scoring below <strong>40%</strong>, supplying
                substandard/counterfeit goods, repeated delivery defaults, or failing to respond to
                solicited RFQs may result in formal debarment/blacklisting by Executive Authority.
              </span>
            </div>
          </CardContent>
        </Card>

        <div className="text-center text-xs text-slate-500 pt-2 pb-6">
          <Button variant="link" asChild className="text-xs text-indigo-600">
            <a href="/draft-p2p-sop-v2.pdf" download="Draft P2P SOP-V2.pdf">
              Download Complete Draft P2P SOP-V2 Document (PDF)
            </a>
          </Button>
        </div>
      </main>
    </div>
  );
}
