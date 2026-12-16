import { createFileRoute } from "@tanstack/react-router";
import Page from "@/pages/procurement/UserPerformance";

export const Route = createFileRoute("/procurement/performance")({
  ssr: false,
  component: Page,
});
