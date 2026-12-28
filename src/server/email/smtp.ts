import nodemailer from "nodemailer";

// Create reusable transporter object using Gmail / custom SMTP
export function getMailTransporter() {
  const host = process.env.SMTP_HOST || "smtp.gmail.com";
  const port = Number(process.env.SMTP_PORT) || 465;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!user || !pass) return null;
  const secure = process.env.SMTP_SECURE === "true" || port === 465;

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: {
      user,
      pass,
    },
  });
}

export const DEFAULT_FROM =
  process.env.SMTP_FROM || `"AMC Procurement Cell" <${process.env.SMTP_USER ?? ""}>`;

export interface SendMailOptions {
  to: string | string[];
  cc?: string | string[];
  subject: string;
  html: string;
  text?: string;
  attachments?: Array<{
    filename: string;
    content?: any;
    path?: string;
    encoding?: string;
    contentType?: string;
  }>;
}

/** Base mail sender */
export async function sendMail(opts: SendMailOptions) {
  try {
    const { checkEmailRateLimits } = await import("@/server/security/rateLimit");
    const toList = Array.isArray(opts.to) ? opts.to : [opts.to];
    const ccList = opts.cc ? (Array.isArray(opts.cc) ? opts.cc : [opts.cc]) : [];
    const rl = checkEmailRateLimits([...toList, ...ccList]);
    if (!rl.ok) {
      console.warn(`[SMTP] Rate limit exceeded: ${rl.error}`);
      return { ok: false, error: rl.error };
    }

    const transporter = getMailTransporter();
    if (!transporter) {
      return {
        ok: false,
        error: "Email isn't configured: set SMTP_USER and SMTP_PASS on the server.",
      };
    }
    const info = await transporter.sendMail({
      from: DEFAULT_FROM,
      to: opts.to,
      cc: opts.cc,
      subject: opts.subject,
      text: opts.text,
      html: opts.html,
      attachments: opts.attachments,
    });
    console.log(`[SMTP] Email sent successfully to ${opts.to}. MessageId: ${info.messageId}`);
    return { ok: true, messageId: info.messageId };
  } catch (error: any) {
    const isBadCreds =
      error?.message?.includes("535") || error?.message?.includes("BadCredentials");
    if (isBadCreds) {
      console.warn(
        "[SMTP] Notice: Email not dispatched because SMTP credentials in .env are not accepted by provider. (Continuing without email notification).",
      );
    } else {
      console.error("[SMTP] Error sending email:", error?.message || error);
    }
    return { ok: false, error: error?.message || "Failed to send email" };
  }
}

/** Standard AMC email frame */
function wrapTemplate(title: string, bodyContent: string, footerNote?: string): string {
  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 620px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05);">
      <div style="background: #1e3a8a; color: #ffffff; padding: 24px; text-align: center;">
        <h2 style="margin: 0; font-size: 20px; font-weight: 700; letter-spacing: 0.5px;">AMC ENGINEERING COLLEGE</h2>
        <p style="margin: 6px 0 0; font-size: 13px; opacity: 0.9;">Central Procurement & Store Management System</p>
      </div>
      <div style="padding: 28px 24px; color: #1e293b; line-height: 1.6;">
        <h3 style="margin-top: 0; color: #1e3a8a; font-size: 17px; border-bottom: 2px solid #e2e8f0; padding-bottom: 8px;">${title}</h3>
        ${bodyContent}
      </div>
      <div style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 18px 24px; text-align: center; font-size: 12px; color: #64748b;">
        <p style="margin: 0;">AMC Engineering College, 18th K.M. Bannerghatta Main Road, Bengaluru – 560083</p>
        <p style="margin: 4px 0 0;">${footerNote || "This is an automated system dispatch. Please do not reply directly to this mailbox."}</p>
      </div>
    </div>
  `;
}

function vendorTermsFooter() {
  const base = (process.env.VITE_PUBLIC_APP_URL || "https://procurementamc.vercel.app").replace(
    /\/$/,
    "",
  );
  const termsUrl = `${base}/vendor-terms`;
  return `
    <div style="margin-top: 24px; padding: 14px 16px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; font-size: 13px; line-height: 1.5; color: #475569;">
      <p style="margin: 0 0 6px; font-weight: 600; color: #0f172a;">
        Terms, Conditions &amp; Mandatory Vendor Documents
      </p>
      <p style="margin: 0 0 8px;">
        By participating in empanelment or RFQ bidding, you agree to AMC Institutions' P2P SOP terms and mandatory documentation requirements (GST, PAN, Bank/Cancelled Cheque, Delivery &amp; 3-Way Match).
      </p>
      <p style="margin: 0;">
        <a href="${termsUrl}" target="_blank" style="color: #2563eb; font-weight: 600; text-decoration: underline;">
          View Vendor Terms &amp; Required Documents
        </a>
      </p>
    </div>
  `;
}

// -----------------------------------------------------------------------------
// 1. RFQ INVITATION WITH SECURE PORTAL LINK
// -----------------------------------------------------------------------------
export async function sendRfqInvitationEmail(params: {
  vendorEmail: string;
  vendorName: string;
  rfqNumber: string;
  category: string;
  description: string;
  deadline: string;
  quotationUrl: string;
}) {
  const content = `
    <p>Dear <strong>${params.vendorName}</strong>,</p>
    <p>You have been formally solicited to participate in competitive bidding for institutional procurement requirement <strong>${params.rfqNumber}</strong>.</p>
    
    <div style="background: #f1f5f9; border-left: 4px solid #2563eb; padding: 16px; margin: 20px 0; border-radius: 4px;">
      <p style="margin: 0 0 8px;"><strong>Category:</strong> ${params.category}</p>
      <p style="margin: 0 0 8px;"><strong>Submission Deadline:</strong> <span style="color: #b91c1c; font-weight: 600;">${params.deadline}</span></p>
      <p style="margin: 0;"><strong>Scope of Requirement:</strong> ${params.description}</p>
    </div>

    <p>Please enter your itemized prices, GST component, warranty, and delivery commitment via your designated vendor portal link below:</p>

    <div style="text-align: center; margin: 30px 0;">
      <a href="${params.quotationUrl}" target="_blank" style="background: #2563eb; color: #ffffff; padding: 14px 28px; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 15px; display: inline-block;">
        Submit Quotation Response
      </a>
    </div>

    <p style="font-size: 12px; color: #ef4444; margin-top: 20px;">
      * Security Notice: This link contains your secure, vendor-isolated verification token. Do not forward or share this link.
    </p>
    ${vendorTermsFooter()}
  `;

  return sendMail({
    to: params.vendorEmail,
    subject: `[RFQ Invitation] ${params.rfqNumber} — AMC Engineering College`,
    html: wrapTemplate("Request for Quotation (RFQ) Invitation", content),
  });
}

// -----------------------------------------------------------------------------
// 2. PURCHASE ORDER (PO) DISPATCH (WITH ATTACHED PDF)
// -----------------------------------------------------------------------------
export async function sendPoIssuedEmail(params: {
  vendorEmail: string;
  vendorName: string;
  poNumber: string;
  totalValue: number;
  deliveryTimeline?: string | null;
  pdfBase64?: string;
  internalCopies?: string[];
  /** The vendor got the PO another way (WhatsApp): send only the internal copies. */
  copiesOnly?: boolean;
}) {
  const formattedTotal = Number(params.totalValue || 0).toLocaleString("en-IN");
  const content = `
    <p>Dear <strong>${params.vendorName}</strong>,</p>
    <p>We are pleased to place institutional Purchase Order <strong>${params.poNumber}</strong> with your firm.</p>
    
    <div style="background: #f1f5f9; border-left: 4px solid #16a34a; padding: 16px; margin: 20px 0; border-radius: 4px;">
      <p style="margin: 0 0 8px;"><strong>PO Number:</strong> ${params.poNumber}</p>
      <p style="margin: 0 0 8px;"><strong>Total Committed Value:</strong> ₹${formattedTotal}</p>
      ${params.deliveryTimeline ? `<p style="margin: 0 0 8px;"><strong>Delivery Timeline:</strong> ${params.deliveryTimeline}</p>` : ""}
      <p style="margin: 0;"><strong>Delivery Location:</strong> Central Stores, AMC Engineering College Campus, Bannerghatta Main Road, Bengaluru – 560083</p>
    </div>

    <p>Please find the official digitally approved Purchase Order PDF attached to this email. Kindly acknowledge receipt and ensure delivery challans and tax invoices reference this PO number.</p>
  `;

  const attachments = params.pdfBase64
    ? [
        {
          filename: `${params.poNumber}.pdf`,
          content: Buffer.from(params.pdfBase64, "base64"),
          contentType: "application/pdf",
        },
      ]
    : undefined;

  const copies =
    params.internalCopies && params.internalCopies.length > 0 ? params.internalCopies : undefined;
  if (params.copiesOnly && !copies) return { ok: true as const };

  // Send to vendor (or, when the vendor was sent the PO on WhatsApp, only the internal copies)
  const vendorResult = await sendMail({
    to: params.copiesOnly ? copies! : params.vendorEmail,
    cc: params.copiesOnly ? undefined : copies,
    subject: `${params.copiesOnly ? "[Copy] " : ""}[Purchase Order] ${params.poNumber} — AMC Engineering College`,
    html: wrapTemplate("Official Purchase Order Notification", content),
    attachments,
  });

  return vendorResult;
}

// -----------------------------------------------------------------------------
// 3. APPROVAL PENDING & ESCALATION NOTIFICATIONS (PR / CS / PO)
// -----------------------------------------------------------------------------
export async function sendApprovalNotificationEmail(params: {
  approverEmail: string;
  approverRole: string;
  docType: "Requisition (PR)" | "Comparative Statement (CS)" | "Purchase Order (PO)";
  docNumber: string;
  amount?: number;
  department?: string;
  portalUrl?: string;
}) {
  const content = `
    <p>Dear Authority / Approver (<strong>${params.approverRole.toUpperCase()}</strong>),</p>
    <p>A procurement transaction has been submitted and is currently awaiting your review and approval pursuant to the institutional SOP Authority Matrix.</p>
    
    <div style="background: #f1f5f9; border-left: 4px solid #d97706; padding: 16px; margin: 20px 0; border-radius: 4px;">
      <p style="margin: 0 0 8px;"><strong>Document:</strong> ${params.docType}</p>
      <p style="margin: 0 0 8px;"><strong>Reference Number:</strong> ${params.docNumber}</p>
      ${params.amount ? `<p style="margin: 0 0 8px;"><strong>Total / Estimated Value:</strong> ₹${Number(params.amount).toLocaleString("en-IN")}</p>` : ""}
      ${params.department ? `<p style="margin: 0;"><strong>Indenting Department:</strong> ${params.department}</p>` : ""}
    </div>

    <p>Please log in to your institutional procurement dashboard to review item specifications, vendor ratings, budget allocations, and record your approval decision.</p>

    ${
      params.portalUrl
        ? `<div style="text-align: center; margin: 25px 0;">
            <a href="${params.portalUrl}" style="background: #1e3a8a; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 14px; display: inline-block;">
              Review & Authorize in Dashboard
            </a>
          </div>`
        : ""
    }
  `;

  return sendMail({
    to: params.approverEmail,
    subject: `[Action Required] Approval Pending for ${params.docType} ${params.docNumber}`,
    html: wrapTemplate("Procurement Authorization Required", content),
  });
}

// -----------------------------------------------------------------------------
// 4. REJECTION / CLARIFICATION NOTICE (PR / CS / PO)
// -----------------------------------------------------------------------------
export async function sendDecisionNoticeEmail(params: {
  recipientEmail: string;
  docType: "PR" | "CS" | "PO";
  docNumber: string;
  decision: "approved" | "rejected" | "returned_for_clarification";
  remarks?: string;
}) {
  const isApproved = params.decision === "approved";
  const badgeColor = isApproved ? "#16a34a" : "#dc2626";
  const statusLabel = isApproved
    ? "APPROVED"
    : params.decision === "returned_for_clarification"
      ? "RETURNED FOR CLARIFICATION"
      : "REJECTED";

  const content = `
    <p>Dear Requester / Stakeholder,</p>
    <p>Your procurement submission <strong>${params.docType} ${params.docNumber}</strong> has been updated with the following decision:</p>
    
    <div style="background: #f1f5f9; border-left: 4px solid ${badgeColor}; padding: 16px; margin: 20px 0; border-radius: 4px;">
      <p style="margin: 0 0 8px;"><strong>Status:</strong> <span style="color: ${badgeColor}; font-weight: 700;">${statusLabel}</span></p>
      ${params.remarks ? `<p style="margin: 0;"><strong>Approver Remarks / Rationale:</strong> ${params.remarks}</p>` : ""}
    </div>

    ${
      !isApproved
        ? `<p>Please review the remarks above and take corrective action or resubmit clarifications through the procurement portal.</p>`
        : `<p>The procurement workflow will now proceed to the subsequent operational stage.</p>`
    }
  `;

  return sendMail({
    to: params.recipientEmail,
    subject: `[Decision Update] ${params.docType} ${params.docNumber} is ${statusLabel}`,
    html: wrapTemplate(`Procurement Decision Notification`, content),
  });
}

// -----------------------------------------------------------------------------
// 5. VENDOR EMPANELMENT & DEBARMENT NOTICES
// -----------------------------------------------------------------------------
const escHtml = (v?: string | null) =>
  String(v ?? "—")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export async function sendVendorEmpanelmentEmail(params: {
  vendorEmail: string;
  vendorName: string;
  status: "empanelled" | "debarred";
  validUntil?: string;
  remarks?: string;
  registrationDetails?: {
    contactPerson?: string;
    phone?: string;
    registeredAddress?: string;
    gstNumber?: string;
    panNumber?: string;
    bankName?: string;
    accountNumber?: string;
    ifscCode?: string;
  };
}) {
  const isEmpanelled = params.status === "empanelled";
  const reg = params.registrationDetails;

  const detailRow = (
    label: string,
    value: string | undefined,
    opts?: { mono?: boolean; shaded?: boolean },
  ) => `
          <tr style="background: ${opts?.shaded ? "#f8fafc" : "#ffffff"};">
            <td style="padding: 10px 12px; border: 1px solid #cbd5e1; font-weight: 600; font-size: 13px; color: #334155; width: 42%; vertical-align: top;">${label}</td>
            <td style="padding: 10px 12px; border: 1px solid #cbd5e1; font-size: 14px; color: #0f172a; width: 58%; vertical-align: top; word-break: break-word; overflow-wrap: anywhere;${opts?.mono ? " font-family: 'Courier New', Courier, monospace; font-weight: 600;" : ""}">${escHtml(value)}</td>
          </tr>`;

  const registrationTable =
    isEmpanelled && reg
      ? `
      <div style="margin: 20px 0 18px; border: 1px solid #cbd5e1; border-radius: 6px; overflow: hidden;">
        <div style="background: #0B1437; color: #ffffff; padding: 12px 14px; text-align: center;">
          <div style="font-size: 12px; letter-spacing: 0.6px; text-transform: uppercase; color: #cbd5e1;">AMC Engineering College &middot; Procurement Cell</div>
          <div style="font-size: 15px; font-weight: 700; margin-top: 2px;">Vendor Empanelment Confirmation Sheet</div>
        </div>

        <table role="presentation" style="width: 100%; border-collapse: collapse; table-layout: fixed;">
          <tbody>
            <tr>
              <td colspan="2" style="padding: 9px 12px; background: #e2e8f0; border: 1px solid #cbd5e1; font-size: 13px; font-weight: 700; color: #0f172a; text-align: center; text-transform: uppercase; letter-spacing: 0.4px;">
                Vendor &amp; Statutory Details
              </td>
            </tr>
            ${detailRow("Vendor Legal Name", params.vendorName, { shaded: true })}
            ${detailRow("Contact Person", reg.contactPerson)}
            ${detailRow("Official Email", params.vendorEmail, { shaded: true })}
            ${detailRow("WhatsApp / Mobile", reg.phone)}
            ${detailRow("Registered Address", reg.registeredAddress, { shaded: true })}
            ${detailRow("GSTIN Number", reg.gstNumber, { mono: true })}
            ${detailRow("PAN Number", reg.panNumber, { mono: true, shaded: true })}
            <tr>
              <td colspan="2" style="padding: 9px 12px; background: #e2e8f0; border: 1px solid #cbd5e1; font-size: 13px; font-weight: 700; color: #0f172a; text-align: center; text-transform: uppercase; letter-spacing: 0.4px;">
                Bank Remittance Details
              </td>
            </tr>
            ${detailRow("Bank Name", reg.bankName, { shaded: true })}
            ${detailRow("Account Number", reg.accountNumber, { mono: true })}
            ${detailRow("IFSC Code", reg.ifscCode, { mono: true, shaded: true })}
          </tbody>
        </table>

        <div style="padding: 10px 12px; background: #fff7ed; border-top: 1px solid #fed7aa; font-size: 13px; line-height: 1.45; color: #9a3412;">
          <strong>Kindly verify the above details:</strong> Please reply to this email immediately if any statutory or bank remittance details require correction.
        </div>
      </div>
    `
      : "";

  const content = isEmpanelled
    ? `
      <p>Dear <strong>${escHtml(params.vendorName)}</strong>,</p>
      <p>We are pleased to inform you that your vendor empanelment application with AMC Engineering College has been <strong>approved</strong> by the Executive Authority.</p>
      
      <div style="background: #f1f5f9; border-left: 4px solid #16a34a; padding: 16px; margin: 20px 0; border-radius: 4px;">
        <p style="margin: 0 0 8px;"><strong>Status:</strong> Empanelled & Active</p>
        ${params.validUntil ? `<p style="margin: 0 0 8px;"><strong>Validity:</strong> Until ${escHtml(params.validUntil)} (1 Year)</p>` : ""}
        <p style="margin: 0;">Your firm is now authorized to receive official Requests for Quotation (RFQs) and supply institutional requirements.</p>
      </div>
      ${registrationTable}
    `
    : `
      <p>Dear <strong>${escHtml(params.vendorName)}</strong>,</p>
      <p>This is formal communication that following the annual performance evaluation and statutory compliance review (Annexure 4), your firm has been placed on <strong>Debarment / Suspension</strong> status.</p>
      
      <div style="background: #f1f5f9; border-left: 4px solid #b91c1c; padding: 16px; margin: 20px 0; border-radius: 4px;">
        <p style="margin: 0 0 8px;"><strong>Status:</strong> DEBARRED / BLACKLISTED</p>
        ${params.remarks ? `<p style="margin: 0;"><strong>Reason / Finding:</strong> ${escHtml(params.remarks)}</p>` : ""}
      </div>
      <p>Pursuant to institutional rules, your firm is barred from participating in upcoming RFQs or receiving fresh Purchase Orders.</p>
    `;

  const htmlContent = `${content}${vendorTermsFooter()}`;

  return sendMail({
    to: params.vendorEmail,
    subject: isEmpanelled
      ? `[Empanelment Approved] Welcome to AMC Engineering College Approved Vendor List`
      : `[Debarment Notice] Performance Review Determination — AMC Engineering College`,
    html: wrapTemplate(
      isEmpanelled ? "Vendor Empanelment Confirmation" : "Vendor Debarment Notification",
      htmlContent,
    ),
  });
}

// -----------------------------------------------------------------------------
// 6. MATERIAL DISCREPANCY / GRN REJECTION NOTICE
// -----------------------------------------------------------------------------
export async function sendMaterialDiscrepancyEmail(params: {
  vendorEmail: string;
  vendorName: string;
  poNumber: string;
  grnNumber: string;
  rejectionReason: string;
  rejectedQty?: number;
}) {
  const content = `
    <p>Dear <strong>${params.vendorName}</strong>,</p>
    <p>This is an automated notification from Central Stores regarding goods received against Purchase Order <strong>${params.poNumber}</strong>.</p>
    
    <div style="background: #fef2f2; border-left: 4px solid #dc2626; padding: 16px; margin: 20px 0; border-radius: 4px;">
      <p style="margin: 0 0 8px;"><strong>GRN Reference:</strong> ${params.grnNumber}</p>
      <p style="margin: 0 0 8px;"><strong>Purchase Order:</strong> ${params.poNumber}</p>
      ${params.rejectedQty ? `<p style="margin: 0 0 8px;"><strong>Rejected / Damaged Quantity:</strong> ${params.rejectedQty}</p>` : ""}
      <p style="margin: 0;"><strong>Defect / Discrepancy Reason:</strong> ${params.rejectionReason}</p>
    </div>

    <p>Please arrange for immediate replacement or rectification of the defective consignment in coordination with Central Stores.</p>
  `;

  return sendMail({
    to: params.vendorEmail,
    subject: `[Material Discrepancy Alert] Quality Inspection Defect on PO ${params.poNumber}`,
    html: wrapTemplate("Stores Quality Inspection Discrepancy Notice", content),
  });
}
