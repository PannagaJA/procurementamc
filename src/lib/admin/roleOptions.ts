import type { AppRole } from "./users.functions";

export interface RoleOption {
  value: AppRole;
  label: string;
}

export const ALL_ROLE_OPTIONS: RoleOption[] = [
  { value: "admin", label: "Admin" },
  { value: "principal", label: "Principal" },
  { value: "hod", label: "HOD (Head of Department)" },
  { value: "faculty", label: "Faculty" },
  { value: "librarian", label: "Librarian" },
  { value: "procurement_officer", label: "Procurement Officer" },
  { value: "procurement_executive", label: "Procurement Executive" },
  { value: "purchase_committee", label: "Purchase Committee" },
  { value: "stores", label: "Stores / Receiving" },
  { value: "security", label: "Security (Gate Inward)" },
  { value: "finance", label: "Finance Officer" },
  { value: "service", label: "Service" },
  { value: "evp", label: "Executive Vice President (EVP)" },
  { value: "chairman", label: "Chairman (EVP authority)" },
  { value: "vice_chairman", label: "Vice Chairman (EVP authority)" },
  { value: "auditor", label: "Auditor (read-only admin view)" },
  { value: "corporate_office", label: "Corporate Office (read-only admin view)" },
  { value: "director_admin_finance", label: "Director (Admin & Finance)" },
  { value: "requester", label: "Requester" },
  { value: "user", label: "User" },
  { value: "viewer", label: "Viewer" },
];

export const PUBLIC_ROLE_OPTIONS: RoleOption[] = ALL_ROLE_OPTIONS.filter(
  (option) => option.value !== "admin",
);

export function formatRoleLabel(role: string | null | undefined): string {
  if (!role) return "Pending";
  switch (role) {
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
      return role.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  }
}
