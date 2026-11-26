/** Next free code of the form ACX-YYYY-NNN for the given year. */
export function nextProjectCode(existing: Iterable<string>, year: number): string {
  const re = new RegExp(`^ACX-${year}-(\\d{3,})$`, "i");
  let max = 0;
  for (const code of existing) {
    const m = re.exec(code.trim());
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `ACX-${year}-${String(max + 1).padStart(3, "0")}`;
}
