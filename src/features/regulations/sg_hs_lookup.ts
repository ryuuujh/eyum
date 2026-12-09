// 싱가포르 HS 8자리 후보 조회 (규제 탭 HS 코드 단계).
// 자료: Git 밖 로컬 파일 private_data/sg_hs/sg_hs_codes.json
//   (GoBusiness ‘HS codes only’ 엑셀을 scripts/build_sg_hs_codes.py로 변환한 것)
// 서버에서만 읽는다. 브라우저 코드는 아래 타입만 가져다 쓴다.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { sg_hs_ko, type SgHsKo } from "./sg_hs_ko";

// ko: 검토한 한국어 참고 번역(sg_hs_ko.ts). 코드와 대조 당시 영문 해시가 모두 같을 때만 붙고, 아니면 없다(영문만 표시).
export type SgHsRow = { code: string; description: string; unit: string; ko?: string };
export type SgHsSource = { source_name: string; source_url: string; file_name: string; checked_on: string };
export type SgHsData = SgHsSource & { sha256: string; row_count: number; rows: SgHsRow[] };

// 파일을 읽지 못한 경우(unavailable)와 읽었지만 후보가 없는 경우(ok + 빈 목록)를 구분한다.
export type SgHsLookup =
  | { status: "unavailable"; reason: "file_missing" | "file_invalid" }
  | ({ status: "ok"; hs6: string; candidates: SgHsRow[] } & SgHsSource);

export const SG_HS_FILE = path.join(process.cwd(), "private_data", "sg_hs", "sg_hs_codes.json");

function is_row(value: unknown): value is SgHsRow {
  const row = value as SgHsRow;
  return !!row && /^\d{8}$/.test(String(row.code)) && typeof row.description === "string" && typeof row.unit === "string";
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

// 번역 붙이기: 코드와 영문 해시가 모두 같을 때만. 코드·영문·단위·순서는 그대로 두고 ko만 더한다.
export function attach_sg_ko(rows: SgHsRow[], table: readonly SgHsKo[] = sg_hs_ko): SgHsRow[] {
  const by_code = new Map(table.map((item) => [item.code, item]));
  return rows.map((row) => {
    const { ko: _old, ...plain } = row; // eslint-disable-line @typescript-eslint/no-unused-vars
    const item = by_code.get(row.code);
    return item && item.en_sha256 === sg_en_sha256(row.description) ? { ...plain, ko: item.ko } : plain;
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
