import { createFileRoute } from "@tanstack/react-router";
import Page from "@/pages/procurement/AuditLogs";

export const Route = createFileRoute("/procurement/audit-logs")({
  ssr: false,
  component: Page,
});
