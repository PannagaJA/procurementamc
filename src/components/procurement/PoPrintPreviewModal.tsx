import { useState, useRef } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Printer, Download, X, Building2, CheckCircle2, ShieldCheck, FileText } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { numberToWordsInr } from "@/lib/numberToWords";
import { buildPoPdf, poLineRows } from "@/lib/procurement/poPdf";

const inr = (n: number | null) => (n === null ? "—" : `₹${n.toLocaleString("en-IN")}`);

interface PoPrintPreviewModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  po: any | null;
}

export function PoPrintPreviewModal({ open, onOpenChange, po }: PoPrintPreviewModalProps) {
  const { toast } = useToast();
  const [downloading, setDownloading] = useState(false);
  const printRef = useRef<HTMLDivElement>(null);

  if (!po) return null;

  const pr = po.purchase_requisitions;
  const vendor = po.vendors;
  const bankDetails = vendor?.bank_details_json || {};

  const basePrice = Number(po.price || 0);
  const taxes = Number(po.taxes || 0);
  const totalValue = Number(po.total_value || basePrice + taxes);
  const amountWords = numberToWordsInr(totalValue);

  const poDateFormatted = po.created_at
    ? new Date(po.created_at).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : new Date().toLocaleDateString("en-IN");

  const approvedDateFormatted = po.approved_at
    ? new Date(po.approved_at).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : null;

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPdf = async () => {
    setDownloading(true);
    try {
      const doc = await buildPoPdf(po);

      // Save
      const filename = `${po.po_number || "Purchase_Order"}.pdf`;
      doc.save(filename);
      toast({
        title: "PDF Generated Successfully",
        description: `Downloaded official institutional order ${filename}`,
      });
    } catch (e: any) {
      console.error("PDF generation error:", e);
      toast({
        title: "PDF Generation Failed",
        description: e.message || "Failed to render PDF document.",
        variant: "destructive",
      });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <>
      {/* Scoped CSS for browser printing */}
      <style>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          #po-print-sheet, #po-print-sheet * {
            visibility: visible !important;
          }
          #po-print-sheet {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            margin: 0 !important;
            padding: 16px !important;
            box-shadow: none !important;
            border: none !important;
            background: white !important;
            color: black !important;
          }
          .no-print {
            display: none !important;
          }
        }
      `}</style>

      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-4xl max-h-[92vh] flex flex-col p-0 overflow-hidden bg-slate-900/90 backdrop-blur border-slate-700">
          {/* Header Action Bar */}
          <DialogHeader className="p-4 bg-slate-950 border-b border-slate-800 flex flex-row items-center justify-between no-print">
            <div className="space-y-0.5">
              <DialogTitle className="text-base font-bold text-white flex items-center gap-2">
                <FileText className="w-4 h-4 text-indigo-400" />
                Purchase Order Document Preview
              </DialogTitle>
              <p className="text-xs text-slate-400">
                Official Institutional Order copy for {po.po_number} with statutory header &
                signature blocks.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={handlePrint}
                className="gap-1.5 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white border-slate-700 transition-colors"
              >
                <Printer className="w-3.5 h-3.5" /> Print
              </Button>
              <Button
                size="sm"
                onClick={handleDownloadPdf}
                disabled={downloading}
                className="gap-1.5 text-xs bg-[#0B1437] hover:bg-[#111f54] text-white hover:text-white shadow-xs rounded-full font-semibold transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                {downloading ? "Generating..." : "Download Formal PDF"}
              </Button>
            </div>
          </DialogHeader>

          {/* Document Sheet Preview Body */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-800/50">
            <div
              id="po-print-sheet"
              ref={printRef}
              className="bg-white text-slate-900 p-6 sm:p-8 rounded-lg shadow-xl border border-slate-200 max-w-3xl mx-auto space-y-6 text-xs leading-relaxed font-sans"
            >
              {/* Formal Institutional Header */}
              <div className="pb-2">
                <div className="flex items-center gap-5">
                  <img
                    src="/pologo.png"
                    alt="Paramahamsa Foundation Trust (Regd.) Logo"
                    className="w-32 h-24 sm:w-36 sm:h-28 object-contain shrink-0"
                  />
                  <div className="flex-1 space-y-0.5 text-center sm:text-left">
                    <h1
                      className="text-2xl sm:text-[26px] font-bold italic tracking-tight text-slate-900"
                      style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
                    >
                      Paramahamsa Foundation Trust (Regd.)
                    </h1>
                    <p
                      className="text-[11px] text-slate-800 font-medium"
                      style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
                    >
                      No. 157, AMC Building, 30<sup className="text-[8px]">th</sup> Cross, 6
                      <sup className="text-[8px]">th</sup> Main, 4<sup className="text-[8px]">th</sup>{" "}
                      Block, Jayanagar, Bengaluru – 560011
                    </p>
                  </div>
                </div>
              </div>

              {/* Centered Title */}
              <div className="text-center pt-1">
                <h2
                  className="text-base font-bold tracking-wider text-slate-950 uppercase"
                  style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
                >
                  PURCHASE ORDER
                </h2>
              </div>

              {/* PO No & Date + 2-Column Bordered Vendor / Ship To Table */}
              <div className="space-y-1">
                <div
                  className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-900"
                  style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
                >
                  <span>PONo. {po.po_number || "DRAFT"}</span>
                  <span>Date: {poDateFormatted}</span>
                </div>

                <table
                  className="w-full border-collapse border border-slate-900 text-xs text-slate-900"
                  style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
                >
                  <thead>
                    <tr>
                      <th className="w-1/2 border border-slate-900 py-1 px-3 text-center font-normal">
                        Vendor Information
                      </th>
                      <th className="w-1/2 border border-slate-900 py-1 px-3 text-center font-normal">
                        Ship To
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="border border-slate-900 p-3 text-center align-top space-y-1.5">
                        <div className="font-bold text-slate-950">{vendor?.name || "N/A"}</div>
                        <div className="text-[11px] leading-snug text-slate-800 whitespace-pre-line">
                          {vendor?.registered_address || "Registered Address on file"}
                        </div>
                        {(bankDetails.phone || bankDetails.email) && (
                          <div className="text-[10.5px] text-slate-700">
                            {[bankDetails.contact_person, bankDetails.phone, bankDetails.email]
                              .filter(Boolean)
                              .join(" • ")}
                          </div>
                        )}
                      </td>
                      <td className="border border-slate-900 p-3 text-center align-top space-y-1">
                        <div className="font-bold text-slate-950">AMC Institutions</div>
                        <div className="font-bold text-slate-950 pt-1">
                          Paramahamsa Foundation Trust
                        </div>
                        <div className="text-[11px] leading-snug text-slate-800">
                          30<sup className="text-[8px]">th</sup> Cross, No 157 4
                          <sup className="text-[8px]">th</sup> Block Jaya Nagar
                          <br />
                          Bangalore - 560011
                        </div>
                      </td>
                    </tr>
                    <tr>
                      <td className="border border-slate-900 py-1.5 px-3 text-center font-bold">
                        GSTIN: {vendor?.gst_number || "N/A"}
                      </td>
                      <td className="border border-slate-900 py-1.5 px-3 text-center font-bold">
                        GSTIN: 29AAATP1503F1ZW
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Reference Sentence */}
              <p
                className="text-xs font-bold text-slate-900 leading-relaxed"
                style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
              >
                We refer to your Quotation
                {po.comparative_statements?.rfqs?.rfq_number
                  ? `, Ref. No. ${po.comparative_statements.rfqs.rfq_number}`
                  : pr?.pr_number
                    ? `, Ref. No. ${pr.pr_number}`
                    : ""}{" "}
                {po.rate_contracts?.contract_number
                  ? `and Rate Contract No. ${po.rate_contracts.contract_number} `
                  : ""}
                and are pleased to place an order as follows:
              </p>

              {/* 5-Column Items Table */}
              {(() => {
                const rows = poLineRows(po);
                const venue = pr?.departments?.name || "AMC Institutions";
                return (
                  <table
                    className="w-full border-collapse border border-slate-900 text-xs text-slate-900"
                    style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
                  >
                    <thead>
                      <tr>
                        <th className="border border-slate-900 py-1.5 px-2 text-center font-normal w-14">
                          Sl. No
                        </th>
                        <th className="border border-slate-900 py-1.5 px-2 text-center font-normal">
                          Description
                        </th>
                        <th className="border border-slate-900 py-1.5 px-2 text-center font-normal w-32">
                          Venue
                        </th>
                        <th className="border border-slate-900 py-1.5 px-2 text-center font-normal w-24">
                          BOQ
                        </th>
                        <th className="border border-slate-900 py-1.5 px-2 text-center font-normal w-36">
                          GST Inclusive Amount
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row, idx) => {
                        const rowDisplayAmount =
                          rows.length === 1
                            ? `Rs.${totalValue.toLocaleString("en-IN")}/-`
                            : row.amount !== null
                              ? `Rs.${(row.amount + (row.tax ?? 0)).toLocaleString("en-IN")}/-`
                              : "Annexure";
                        return (
                          <tr key={idx}>
                            <td className="border border-slate-900 py-1.5 px-2 text-center">
                              {idx + 1}
                            </td>
                            <td className="border border-slate-900 py-1.5 px-2 text-center">
                              {row.description}
                            </td>
                            <td className="border border-slate-900 py-1.5 px-2 text-center">
                              {venue}
                            </td>
                            <td className="border border-slate-900 py-1.5 px-2 text-center">
                              {row.qty} {row.unit}
                            </td>
                            <td className="border border-slate-900 py-1.5 px-2 text-center font-bold">
                              {rows.length === 1 ? (
                                <span className="inline-block bg-[#b8ccb8] px-2 py-0.5 font-bold text-slate-950">
                                  {rowDisplayAmount}
                                </span>
                              ) : (
                                rowDisplayAmount
                              )}
                            </td>
                          </tr>
                        );
                      })}
                      {rows.length > 1 && (
                        <tr>
                          <td
                            colSpan={4}
                            className="border border-slate-900 py-1.5 px-2 text-right font-bold"
                          >
                            Grand Total (GST Inclusive)
                          </td>
                          <td className="border border-slate-900 py-1.5 px-2 text-center font-bold">
                            <span className="inline-block bg-[#b8ccb8] px-2 py-0.5 font-bold text-slate-950">
                              Rs.{totalValue.toLocaleString("en-IN")}/-
                            </span>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                );
              })()}

              {/* GRAND TOTAL IN WORDS */}
              <div
                className="text-xs text-slate-950 pt-1"
                style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
              >
                <span className="font-bold">GRAND TOTAL IN WORDS: </span>
                <span className="font-semibold">{amountWords}</span>
              </div>

              {/* Terms & Conditions + Approved By */}
              <div
                className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-8 items-end text-xs text-slate-900"
                style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
              >
                <div className="space-y-1">
                  <div className="font-bold">Terms &amp; Conditions:</div>
                  <ul className="space-y-0.5 pl-1">
                    <li>
                      ➢{" "}
                      {po.delivery_timeline
                        ? `Delivery: ${po.delivery_timeline}`
                        : "Deliver at the earliest possible date."}
                    </li>
                    <li>➢ Price includes GST and transportation costs.</li>
                    <li>
                      ➢{" "}
                      {po.payment_terms ||
                        "Full payment to be made as per institutional terms."}
                    </li>
                  </ul>
                </div>

                <div className="text-right space-y-6">
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold text-slate-800">
                      {approvedDateFormatted
                        ? `${(po.current_approver_role || "Competent Authority").toUpperCase()} (${approvedDateFormatted})`
                        : `Status: ${(po.status || "DRAFT").toUpperCase()}`}
                    </div>
                    <div className="text-xs">Approved by</div>
                  </div>
                  <div className="font-bold text-slate-950">AMC Institution</div>
                </div>
              </div>
            </div>
          </div>

          <DialogFooter className="p-3 bg-slate-950 border-t border-slate-800 flex justify-end no-print">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
              className="text-slate-400 hover:text-white hover:bg-slate-800 text-xs"
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
