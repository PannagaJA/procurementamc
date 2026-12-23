/** Pure helpers for Special Case (< 3 quotations) RFQs and downstream visibility. */

export const SPECIAL_CASE_PREFIX = "[SPECIAL_CASE]";

export function formatSpecialCaseNotes(
  justification: string,
  existingNotes?: string | null,
): string {
  const cleanJust = justification.trim();
  const cleanExisting = stripSpecialCaseNotes(existingNotes);
  return cleanExisting
    ? `${SPECIAL_CASE_PREFIX} ${cleanJust}\n${cleanExisting}`
    : `${SPECIAL_CASE_PREFIX} ${cleanJust}`;
}

export function stripSpecialCaseNotes(notes?: string | null): string {
  if (!notes) return "";
  return notes
    .split("\n")
    .filter((line) => !line.trim().startsWith(SPECIAL_CASE_PREFIX))
    .join("\n")
    .trim();
}

export function extractSpecialCaseJustification(notes?: string | null): string | null {
  if (!notes) return null;
  const line = notes
    .split("\n")
    .find((l) => l.trim().startsWith(SPECIAL_CASE_PREFIX));
  if (!line) return null;
  return line.trim().slice(SPECIAL_CASE_PREFIX.length).trim() || null;
}

export function isSpecialCaseRfq(rfq?: {
  required_min_quotations?: number | null;
  notes?: string | null;
} | null): boolean {
  if (!rfq) return false;
  if (extractSpecialCaseJustification(rfq.notes)) return true;
  const minQ = Number(rfq.required_min_quotations ?? 3);
  return minQ > 0 && minQ < 3;
}
