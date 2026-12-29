import { createFileRoute } from "@tanstack/react-router";
import Page from "@/pages/Register";

export const Route = createFileRoute("/register")({
  ssr: false,
  component: Page,
});
