import { createFileRoute } from "@tanstack/react-router";
import Page from "@/pages/PendingUserApprovals";

export const Route = createFileRoute("/users_/pending-approvals")({
  ssr: false,
  component: Page,
});
