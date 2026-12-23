import { createFileRoute } from "@tanstack/react-router";
import Page from "@/pages/ServiceTickets";

export const Route = createFileRoute("/service/tickets")({
  ssr: false,
  component: Page,
});
