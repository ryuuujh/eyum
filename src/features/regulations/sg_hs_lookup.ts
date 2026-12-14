// 싱가포르 HS 8자리 후보 조회 (규제 탭 HS 코드 단계).
// 팀 DB에는 자료 판본·출처와 HS 6자리별 행이 있다. Git 밖의 로컬 파일은 가져오기와 독립 시연에 사용한다.
// 서버에서만 읽는다. 브라우저 코드는 아래 타입만 가져다 쓴다.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { sg_hs_ko, type SgHsKo } from "./sg_hs_ko";

// ko: 검토한 한국어 참고 번역(sg_hs_ko.ts). 코드와 대조 당시 영문 해시가 모두 같을 때만 붙고, 아니면 없다(영문만 표시).
export type SgHsRow = { code: string; description: string; unit: string; ko?: string; short_name?: string };
export type SgHsSource = { source_name: string; source_url: string; file_name: string; checked_on: string };
export type SgHsData = SgHsSource & { sha256: string; row_count: number; rows: SgHsRow[] };

// 파일을 읽지 못한 경우(unavailable)와 읽었지만 후보가 없는 경우(ok + 빈 목록)를 구분한다.
export type SgHsLookup =
  | { status: "unavailable"; reason: "file_missing" | "file_invalid" | "database_unavailable" }
  | ({ status: "ok"; hs6: string; candidates: SgHsRow[] } & SgHsSource);

export const SG_HS_FILE = path.join(process.cwd(), "private_data", "sg_hs", "sg_hs_codes.json");

function is_row(value: unknown): value is SgHsRow {
  const row = value as SgHsRow;
  return !!row && typeof row.code === "string" && /^\d{8}$/.test(row.code) && typeof row.description === "string" && typeof row.unit === "string";
}

export function parse_sg_hs_data(value: unknown): SgHsData | null {
  const data = value as SgHsData;
  if (!data || !Array.isArray(data.rows) || !data.rows.every(is_row)) return null;
  if (data.row_count !== data.rows.length) return null;
  if (![data.source_name, data.source_url, data.file_name, data.checked_on].every((item) => typeof item === "string" && item)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.checked_on)) return null;
  return data;
}

export function sg_en_sha256(description: string) {
  return createHash("sha256").update(description, "utf8").digest("hex");
}

export function reviewed_sg_guide({ code, description }: Pick<SgHsRow, "code" | "description">) {
  const entry = sg_hs_ko.find(item => item.code === code);
  return entry?.guide && entry.en_sha256 === sg_en_sha256(description) ? entry.guide : undefined;
}

// 공식 표에서 선택해도 AI 비교와 같은 이름을 저장한다. 번역과 짧은 품명은 원문 해시가 일치할 때만 붙인다.
export function attach_sg_ko(rows: SgHsRow[], table: readonly SgHsKo[] = sg_hs_ko): SgHsRow[] {
  const by_code = new Map(table.map((item) => [item.code, item]));
  return rows.map(({ code, description, unit }) => {
    const plain = { code, description, unit };
    const item = by_code.get(code);
    if (!item || item.en_sha256 !== sg_en_sha256(description)) return plain;
    return { ...plain, ko: item.ko, ...(item.guide && { short_name: item.guide.short_name }) };
  });
}

export function find_sg_candidates(data: SgHsData, hs6: string, table: readonly SgHsKo[] = sg_hs_ko): SgHsLookup {
  const candidates = attach_sg_ko(data.rows.filter((row) => row.code.startsWith(hs6)).sort((a, b) => a.code.localeCompare(b.code)), table);
  return {
    status: "ok", hs6, candidates,
    source_name: data.source_name, source_url: data.source_url, file_name: data.file_name, checked_on: data.checked_on,
  };
}

export async function lookup_sg_hs(hs6: string, file = SG_HS_FILE): Promise<SgHsLookup> {
  let text: string;
  try {
    // 경로가 인자라서 Turbopack이 프로젝트 전체(private_data 포함)를 서버 출력에 추적한다. 실행 시점에만 읽으므로 추적에서 뺀다.
    text = await readFile(/* turbopackIgnore: true */ file, "utf8");
  } catch {
    return { status: "unavailable", reason: "file_missing" };
  }
  let data: SgHsData | null = null;
  try {
    data = parse_sg_hs_data(JSON.parse(text));
  } catch {
    data = null;
  }
  if (!data) return { status: "unavailable", reason: "file_invalid" };
  return find_sg_candidates(data, hs6);
}

export async function lookup_sg_hs_database(hs6: string, read: (key: string) => Promise<unknown>): Promise<SgHsLookup> {
  const meta = await read("hs:metadata") as (SgHsSource & { version: string; row_count: number; prefixes: Record<string, number> }) | null;
  if (!meta || !/^[a-f0-9]{64}$/.test(meta.version) || !meta.prefixes || typeof meta.prefixes !== "object"
    || ![meta.source_name, meta.file_name, meta.source_url, meta.checked_on].every(item => typeof item === "string" && item)
    || !meta.source_url.startsWith("https://") || !/^\d{4}-\d{2}-\d{2}$/.test(meta.checked_on)
    || !Number.isSafeInteger(meta.row_count) || meta.row_count <= 0) throw new Error("invalid_sg_hs_manifest");
  let total = 0;
  for (const [prefix, size] of Object.entries(meta.prefixes)) {
    if (!/^\d{6}$/.test(prefix) || !Number.isInteger(size) || size < 1 || size > 100) throw new Error("invalid_sg_hs_manifest");
    total += size;
  }
  if (total !== meta.row_count) throw new Error("incomplete_sg_hs_manifest");
  const count = meta.prefixes[hs6];
  const rows = count === undefined ? [] : await read(`hs:${meta.version}:${hs6}`);
  if (!Array.isArray(rows) || rows.length !== (count ?? 0) || !rows.every(row => is_row(row) && row.code.startsWith(hs6))
    || new Set(rows.map(row => row.code)).size !== rows.length) throw new Error("invalid_sg_hs_group");
  const { source_name, source_url, file_name, checked_on } = meta;
  return { status: "ok", hs6, source_name, source_url, file_name, checked_on,
    candidates: attach_sg_ko(rows.sort((a, b) => a.code.localeCompare(b.code))) };
}
