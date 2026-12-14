// CI/PL Final Destination·Port of Discharge 후보 (Claude, 12/08)
// GET ?country=<국가 코드>&kind=pod|dest → { available, items: [코드 5글자, 영문 이름, 종류] }
//   pod = 그 나라 항구·공항, dest = 그 나라 지명 전체. 종류: "p" 항구, "a" 공항, "pa" 둘 다, "" 그 밖(도시 등)
// 목록은 UN/LOCODE(UNECE)를 scripts/build_unlocode_places.mjs로 변환한 private_data/unlocode_places.json (Git에 올리지 않음).
// 파일이 없으면 available: false, 빈 목록 → 화면은 직접 입력만 된다. 공개 지명 자료라 로그인 확인 없이 읽기만 한다.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { is_country_code } from "@/features/export_documents/countries";

export const dynamic = "force-dynamic";

type Row = [string, string, string, string];   // 코드 3글자, 이름, 지역 코드, 종류
let cache: { at: number; countries: Record<string, Row[]> | null } | null = null;

async function load() {
  // 스크립트를 다시 돌리면 서버를 끄지 않아도 1분 안에 새 목록을 읽는다
  if (cache && Date.now() - cache.at < 60_000) return cache.countries;
  try {
    const raw = JSON.parse(await readFile(join(process.cwd(), "private_data", "unlocode_places.json"), "utf8")) as { countries?: Record<string, Row[]> };
    cache = { at: Date.now(), countries: raw.countries ?? null };
  } catch {
    cache = { at: Date.now(), countries: null };
  }
  return cache.countries;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const country = url.searchParams.get("country");
  const kind = url.searchParams.get("kind");
  if (!is_country_code(country) || (kind !== "pod" && kind !== "dest")) {
    return Response.json({ error: "invalid_input" }, { status: 400 });
  }
  const countries = await load();
  const rows = countries?.[country] ?? [];
  const items = rows.filter((r) => kind === "dest" || r[3]).map((r) => [`${country.toUpperCase()}${r[0]}`, r[1], r[3]]);
  // 브라우저 캐시는 쓰지 않는다 (목록 파일이 없던 때의 빈 응답이 남지 않게). 화면이 받은 목록을 기억한다 (places.ts)
  return Response.json({ available: !!countries, items }, { headers: { "Cache-Control": "no-store" } });
}
