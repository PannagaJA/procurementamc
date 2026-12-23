import { createFileRoute } from "@tanstack/react-router";
import Page from "@/pages/VendorTerms";

export const Route = createFileRoute("/vendor-terms")({
  ssr: false,
  component: Page,
});
