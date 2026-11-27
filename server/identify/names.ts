/** "Dana Cohen Levi" → { firstName: "Dana", lastName: "Cohen Levi" }. */
export function splitName(fullName: string): { firstName: string; lastName?: string } {
  const parts = fullName.trim().split(/\s+/);
  return { firstName: parts[0] ?? '', lastName: parts.length > 1 ? parts.slice(1).join(' ') : undefined };
}
