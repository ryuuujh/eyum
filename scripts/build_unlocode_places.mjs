// CI/PL Final Destination·Port of Discharge 후보 목록 만들기 (Claude, 12/08 · CI/PL 담당)
// UNECE UN/LOCODE(유엔 무역·운송 지명 코드표) 공식 최신 파일을 받아 국가별 지명 목록을 만든다.
//
// 실행:  node scripts/build_unlocode_places.mjs              (UNECE에서 바로 받음)
//        node scripts/build_unlocode_places.mjs <zip 경로>   (브라우저로 받은 unlocode-latest.zip)
// 결과:  private_data/unlocode_places.json  (Git에 올리지 않음. .gitignore의 /private_data/)
//
// 갱신: UN/LOCODE는 1년에 두 번 나온다. 판마다 받을 필요는 없고, 1년에 한 번쯤이나 "목록에 없는 항구가 있다"는 말이 나오면 다시 실행한다.
// 이용 조건: UNECE 사이트 약관(개인·비상업적 이용, 재배포·가공물 금지)과 하단 문구(UN/CEFACT 표준 CC BY 4.0)가 서로 달라 미정이다.
//   그래서 만든 목록은 저장소에 넣지 않고 각자 컴퓨터에서 이 스크립트로 만든다. 실제 운영 전 팀·회사가 UNECE에 확인한다 (CI/PL 명세 7장).
// 목록이 없으면 CI/PL 화면은 후보 없이 직접 입력으로 동작한다.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";

const SOURCE_URL = "https://unlocode.unece.org/downloads/unlocode-latest.zip";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "private_data", "unlocode_places.json");

/** zip 안의 파일 중 이름이 맞는 것만 꺼낸다 (외부 패키지 없이. 압축 안 함(0)·deflate(8)만) */
function unzip(buf, want) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("zip 파일이 아닙니다 (끝 표시 없음)");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("zip 목록을 읽지 못했습니다");
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20);
    const name_len = buf.readUInt16LE(p + 28), extra_len = buf.readUInt16LE(p + 30), note_len = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + name_len);
    p += 46 + name_len + extra_len + note_len;
    if (!want(name)) continue;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    if (method !== 0 && method !== 8) throw new Error(`지원하지 않는 압축 방식 (${name})`);
    out.push({ name, text: (method === 8 ? inflateRawSync(data) : data).toString("utf8") });
  }
  return out;
}

/** CSV 한 줄씩 (따옴표 안 쉼표·줄바꿈 처리) */
function* csv_rows(text) {
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); yield row; row = []; cell = "";
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); yield row; }
}

const FUNC = /^[-0-9B]{8}$/;   // 기능 표시 8칸: 1번째 1 = 항구, 4번째 4 = 공항 …
const SKIP_STATUS = new Set(["XX", "RR"]);   // 지울 예정·요청 거절

async function main() {
  const arg = process.argv[2];
  let zip;
  if (arg) {
    zip = readFileSync(arg);
    console.log(`파일 읽음: ${arg}`);
  } else {
    console.log(`받는 중: ${SOURCE_URL}`);
    const res = await fetch(SOURCE_URL);
    if (!res.ok) throw new Error(`받지 못했습니다 (HTTP ${res.status}). 브라우저로 받아 경로를 넣어 실행하세요: node scripts/build_unlocode_places.mjs <zip 경로>`);
    zip = Buffer.from(await res.arrayBuffer());
  }
  const parts = unzip(zip, (name) => /CodeListPart\d\.csv$/i.test(name)).sort((a, b) => a.name.localeCompare(b.name));
  if (!parts.length) throw new Error("zip 안에 'CodeListPart*.csv'가 없습니다 (UNECE 파일 구성이 바뀌었는지 확인)");

  /** @type {Record<string, [string, string, string, string][]>} 국가 → [코드 3글자, 영문 이름(대문자·악센트 없음), 지역 코드, 종류 p 항구·a 공항] */
  const countries = {};
  let total = 0;
  for (const part of parts) {
    for (const r of csv_rows(part.text)) {
      if (r.length < 8) continue;
      const [change, country, loc, , name_plain, sub] = r;
      if (!loc || change === "X" || change === "=") continue;   // 국가 이름 줄·삭제·다른 이름(별칭) 줄은 뺀다
      // 공식 CSV는 기능·상태 칸 순서가 문서와 다르게 나온 적이 있어 모양으로 고른다
      const [func, status] = FUNC.test(r[6]) ? [r[6], r[7]] : [r[7], r[6]];
      if (SKIP_STATUS.has(status)) continue;
      const name = name_plain.trim().toUpperCase();
      if (!name || !/^[A-Z]{2}$/.test(country) || !/^[A-Z0-9]{3}$/.test(loc)) continue;
      const kind = (func[0] === "1" ? "p" : "") + (func[3] === "4" ? "a" : "");
      (countries[country.toLowerCase()] ??= []).push([loc, name, sub.trim(), kind]);
      total++;
    }
  }
  for (const list of Object.values(countries)) list.sort((a, b) => a[1].localeCompare(b[1]));
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify({
    source: "UN/LOCODE, UNECE (https://unlocode.unece.org)", source_file: arg ? "local zip" : SOURCE_URL,
    built_at: new Date().toISOString(), files: parts.map((x) => x.name), countries,
  }));
  const ports = Object.values(countries).flat().filter((x) => x[3]).length;
  console.log(`완료: ${Object.keys(countries).length}개 나라, 지명 ${total.toLocaleString()}개 (항구·공항 ${ports.toLocaleString()}개) → ${OUT}`);
}

main().catch((e) => { console.error(`실패: ${e instanceof Error ? e.message : e}`); process.exit(1); });
