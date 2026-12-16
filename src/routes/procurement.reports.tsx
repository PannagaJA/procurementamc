import { createFileRoute } from "@tanstack/react-router";
import Page from "@/pages/procurement/ProcurementReports";

export const Route = createFileRoute("/procurement/reports")({
  ssr: false,
  component: Page,
});
