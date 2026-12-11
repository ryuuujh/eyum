export type HsReviewNote = { code: string; memo: string };

export function update_hs_notes(notes: HsReviewNote[], code: string, memo: string | null) {
  if (memo === null) return notes.filter(item => item.code !== code);
  if (notes.some(item => item.code === code)) return notes.map(item => item.code === code ? { code, memo } : item);
  return [...notes, { code, memo }];
}

export function read_hs_notes(value: unknown, hs6?: string | null): HsReviewNote[] {
  const notes: HsReviewNote[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(value) ? value : []) {
    if (!item || typeof item.code !== "string" || !/^\d{8}$/.test(item.code) ||
      (hs6 !== undefined && (!hs6 || !item.code.startsWith(hs6))) ||
      typeof item.memo !== "string" || seen.has(item.code)) continue;
    seen.add(item.code);
    notes.push({ code: item.code, memo: item.memo });
  }
  return notes;
}
