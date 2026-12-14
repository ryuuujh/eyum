import "server-only";
import { z } from "zod";
import type { Country } from "@/lib/workspace_navigation";
import type { TabNotice } from "@/features/products/notice_passage";
import { get_regulation_reference, regulation_reference_configured } from "./reference_store";

const text = z.string().trim().min(1);
const change_schema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9_]*$/),
  status: z.literal("confirmed"),
  topic: z.enum(["import_requirement", "required_document"]),
  title: text, before: text, after: text,
  confirmed_on: z.iso.date(), effective_on: z.iso.date(),
  source_name: text, source_url: z.url({protocol: /^https$/}),
});
export type RegulationChange = z.infer<typeof change_schema>;

function official_source(country: Country["code"], raw: string) {
  const url = new URL(raw);
  const roots = country === "fr" ? ["gouv.fr", "europa.eu"] : ["gov.sg"];
  return !url.username && !url.password && !url.port &&
    roots.some(root => url.hostname === root || url.hostname.endsWith("." + root));
}

export async function load_regulation_changes(country: Country["code"], now = new Date()) {
  if (!regulation_reference_configured()) return [];
  const data = await get_regulation_reference(country, "confirmed_changes");
  if (data === null) return [];
  if (!Array.isArray(data)) throw new Error("invalid_regulation_change_list");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(now);
  const result: RegulationChange[] = [];
  const ids = new Set<string>();
  for (const item of data) {
    const parsed = change_schema.safeParse(item);
    if (!parsed.success) continue;
    const change = parsed.data;
    if (change.confirmed_on > today || change.before === change.after || !official_source(country, change.source_url)) continue;
    if (ids.has(change.id)) throw new Error("duplicate_regulation_change");
    ids.add(change.id);
    result.push(change);
  }
  return result;
}

export function regulation_change_notice(country: Country, change: RegulationChange): TabNotice & { category: string } {
  const topic = change.topic === "required_document" ? "제출 서류" : "수입 요건";
  return {
    id: `regulation_change:${country.code}:${change.id}`,
    source_tab: "식품 규제", kind: "regulation_change", state: "unread",
    category: `${country.name} 규정 변경 · ${change.title}`,
    title: change.title, message: `${country.name} ${topic} 변경 · 시행일 ${change.effective_on}. ${change.after}`,
    detected_at: new Date(`${change.confirmed_on}T00:00:00+09:00`).toISOString(),
    link: `/regulations?country=${country.code}&change=${change.id}`,
  };
}
