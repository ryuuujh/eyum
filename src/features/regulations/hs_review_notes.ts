export type HsReviewNote = { code: string; name?: string; memo?: string };

export function select_hs_candidate(notes: HsReviewNote[], code: string, checked: boolean, name?: string) {
  if (!checked) return notes.filter(item => item.code !== code);
  if (notes.some(item => item.code === code)) return notes;
  return [...notes, { code, ...(name && { name }) }];
}

export function read_hs_notes(value: unknown, hs6?: string | null): HsReviewNote[] {
  const notes: HsReviewNote[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(value) ? value : []) {
    if (!item || typeof item.code !== "string" || !/^\d{8}$/.test(item.code) ||
      (hs6 !== undefined && (!hs6 || !item.code.startsWith(hs6))) ||
      seen.has(item.code)) continue;
    seen.add(item.code);
    notes.push({ code: item.code, ...(typeof item.name === "string" && item.name && { name: item.name }),
      ...(typeof item.memo === "string" && { memo: item.memo }) });
  }
  return notes;
}

export function draft_hs_candidates(value: unknown, hs6: string | null) {
  return read_hs_notes(value, hs6).map(({ code, name }) => name ? { code, name } : { code });
}
