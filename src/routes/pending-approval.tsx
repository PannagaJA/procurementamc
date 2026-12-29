import { createFileRoute } from "@tanstack/react-router";
import Page from "@/pages/PendingApproval";

export const Route = createFileRoute("/pending-approval")({
  ssr: false,
  component: Page,
});
