import { eu_cn_2026 } from "./eu_cn_2026";
import { with_fr_cn_translation } from "./fr_cn_ko";

export type FrCnRow = { code: string; description: string; detail: string; ko?: string; detail_ko?: string; short_name?: string };

export async function lookup_fr_cn(hs6: string, read: (heading: string) => Promise<unknown>): Promise<FrCnRow[]> {
  if (!/^\d{6}$/.test(hs6)) throw new Error("invalid_hs6");
  const heading = hs6.slice(0, 4);
  const expected = eu_cn_2026[heading]?.split(" ").map(suffix => heading + suffix);
  if (!expected?.some(code => code.startsWith(hs6))) return [];
  const rows = await read(heading);
  if (!Array.isArray(rows) || rows.length !== expected.length) throw new Error("cn_catalog_unavailable");
  for (const [index, row] of rows.entries()) {
    if (row?.code !== expected[index] || typeof row.description !== "string" || !row.description.trim()
      || typeof row.detail !== "string" || !row.detail.trim()) throw new Error("cn_catalog_invalid");
  }
  return rows.filter(row => row.code.startsWith(hs6)).map(with_fr_cn_translation);
}
