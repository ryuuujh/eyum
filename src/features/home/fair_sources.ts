import "server-only";
import type { FairNotice, FoodFair } from "./food_fairs";
import { world_countries } from "./world_countries";

export const bizinfo = "https://www.bizinfo.go.kr";
export const notice_url = (id: string) => bizinfo + "/sii/siia/selectSIIA200Detail.do?pblancId=" + id;

type SourceRow = Record<string, unknown>;
export function plain(value: unknown) {
  if (typeof value !== "string") return "";
  return value.replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
}

function date_key(year: string, month: string, day: string) {
  const iso = [year, month.padStart(2, "0"), day.padStart(2, "0")].join("-");
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : null;
}

// 구분자가 있는 날짜는 월·일을 한 자리까지 허용한다. 붙여 쓴 숫자는 YYYYMMDD만 읽는다.
const date_pattern = /\b(20\d{2})(?:[./-]\s*(\d{1,2})[./-]\s*(\d{1,2})|(\d{2})(\d{2}))\b/g;

function matched_date([, year, month, day, mm, dd]: RegExpMatchArray) {
  return date_key(year, month ?? mm, day ?? dd);
}

export function dates(text: string) {
  return [...text.matchAll(date_pattern)].map(matched_date);
}

// 접수 기간에서 날짜 바로 뒤에 적힌 시각만 한국 시각으로 읽는다. 시각이 없으면 임의로 채우지 않는다.
const optional_time = /(?:\.?\s*(?:\([월화수목금토일]\)\s*)?(\d{1,2}):(\d{2})(?!\d))?/;
const notice_stamp = new RegExp(date_pattern.source + optional_time.source, "g");
type NoticePeriod = Pick<FairNotice, "start" | "deadline" | "opens_at" | "closes_at">;

export function notice_period(period: string): NoticePeriod | null {
  const parts = [...period.matchAll(notice_stamp)].map((match) => {
    const date = matched_date(match);
    const [hour, minute] = match.slice(-2);
    const at = !date || !hour ? undefined : Date.parse(date + "T" + hour.padStart(2, "0") + ":" + minute + ":00+09:00");
    return { date, at };
  });
  if (parts.some(({ date, at }) => !date || (at !== undefined && !Number.isFinite(at)))) return null;
  const first = parts[0];
  const last = parts.at(-1);
  const ongoing = /상시|소진|별도|추후|공고문|수시|마감\s*시/.test(period);
  if (!first?.date || !last?.date) return ongoing ? { deadline: null } : null;
  const start = { start: first.date, ...(first.at === undefined ? {} : { opens_at: first.at }) };
  const end = { deadline: last.date, ...(last.at === undefined ? {} : { closes_at: last.at }) };
  if (parts.length > 1) {
    if (first.date > last.date || (first.at !== undefined && last.at !== undefined && first.at >= last.at)) return null;
    return { ...start, ...end };
  }

  // 날짜가 하나면 '부터'와 '까지'가 어느 쪽에 붙는지 본다. '예산 소진 시까지'는 종료일이 아니다.
  const text = period.replace(notice_stamp, "날짜").replace(/\s+/g, "").replace("날짜.", "날짜");
  const until = /(?:[~∼～]|마감일?[:：]?)날짜|날짜(?:까지|마감)/.test(text);
  const from = /날짜(?:부터|[~∼～]|접수시작)|시작일?[:：]?날짜/.test(text);
  return !until && (from || ongoing) ? { ...start, deadline: null } : end;
}

export const food = /식품|푸드|농수산물|쌀가공|가공식|떡볶이|스낵|식음료|food|f\s*&\s*b\b|thaifex|anuga|sial\b|fha\b/i;
const exhibition = /박람회|전시회|식품전|전시[·ㆍ 및]*홍보|엑스포|페어|한국관|부스|수출\s*컨소시엄|expo|foodex|thaifex|anuga|sial\b|fha\b/i;
export const specialized = /(?<!농)수산(물|식품|가공)|임산물|건강\s*기능\s*식품|기능성\s*식품|축산물|주류|반려동물|펫푸드|식품기계|농기계|포장기계|seafood|pet\s*food|vitafoods/i;
const overseas = /해외|국제|한국관|글로벌|수출컨소시엄|현지|foodex|thaifex|anuga|sial\b/i;

const locations = new Map(world_countries.filter((item) => item.code !== "KR").map((item) => [item.name, item.code]));
for (const [name, code] of Object.entries({
  "UAE": "AE", "홍콩": "HK", "튀르키예": "TR", "대만": "TW", "터키": "TR", "네덜란드": "NL",
})) locations.set(name, code);

const country_names = [...locations.keys()].sort((a, b) => b.length - a.length);

function country_in(text: string) {
  return country_names.find((name) => text.includes(name));
}

// 지원사업의 신청 기간은 접수 판단에만 쓴다. 상시 접수도 참가 확정으로 표시하지 않는다.
export function parse_notice(row: SourceRow): FairNotice | null {
  const id = plain(row.pblancId);
  const title = plain(row.pblancNm);
  const summary = plain(row.bsnsSumryCn);
  const tags = plain(row.hashtags);
  const region = title.match(/^\[([^\]]+)\]/)?.[1];
  if (!/^PBLN_\d+$/.test(id) || !exhibition.test(title) || specialized.test(title)) return null;
  if (region && !/전국|수원|경기(?!북부)/.test(region)) return null;
  if (/국내\s*(전시|박람|개최)|코엑스|킨텍스|벡스코|서울\s*국제|부산\s*국제/.test(title)) return null;
  const local = title.match(/(?:경기(?:도)?[\s\]]+)([가-힣]{2,4}[시군])\s/)?.[1];
  if (local && local !== "수원시") return null;
  if (/경기\s*북부|교육|설명회|세미나|용역|대행사|운영기관|주관기관|수행기관|취소/.test(title)) return null;
  if (!food.test(title) && !food.test(summary.replace(/한국농수산식품유통공사/g, "").slice(0, 240))) return null;
  if (!overseas.test(title + " " + summary) && !country_in(title) && !/해외전시|해외박람/.test(tags)) return null;
  const period = plain(row.reqstBeginEndDe);
  const range = notice_period(period);
  if (!range) return null;
  return {
    title, category: /비대면\s*홍보|전시[ㆍ· 및]*홍보|홍보물/.test(title) ? "홍보 지원" : "참가 모집",
    agency: plain(row.excInsttNm) || plain(row.jrsdInsttNm) || "기업마당",
    summary: summary.length > 360 ? summary.slice(0, 359) + "…" : summary,
    source: "기업마당", period, ...range, url: notice_url(id),
  };
}

// 행사정보에는 국내 교육과 해외 전시회 설명회도 포함된다. 해외 개최지가 확인되는 행사만 쓴다.
export function parse_event(row: SourceRow): FoodFair | null {
  const name = plain(row.nttNm);
  const id = plain(row.eventInfoId);
  if (!/^EVEN_\d+$/.test(id) || !food.test(name) || !exhibition.test(name) || specialized.test(name)) return null;
  if (!/전시|박람/.test(plain(row.eventInfoTyNm)) || /설명회|교육|세미나|모집|취소|상담회/.test(name)) return null;
  const area = plain(row.areaNm);
  const area_country = country_in(area);
  if (area && !/해외|국외|기타/.test(area) && !area_country) return null;
  const nation = area_country || country_in(name);
  const code = nation && locations.get(nation);
  const city = area_country ? area.split(area_country)[1].replace(/^[\s,·/(-]+|\)+$/g, "").trim() : "";
  const [start, end] = dates(plain(row.eventBeginEndDe));
  if (!code || !start || !end || start > end) return null;
  return {
    name, start, end, code, city, source: "기업마당 행사정보",
    url: bizinfo + "/web/lay1/bbs/S1T122C127/AX/210/view.do?eventInfoId=" + id,
  };
}

export function find_plans(html: string, year: number) {
  const plans = new Map<number, string>();
  for (const [, id, text] of html.matchAll(/pblancId=(PBLN_\d+)[^>]*>([^<]+)<\/a>/gi)) {
    const title = plain(text);
    const target = Number(title.match(/(20\d{2})년/)?.[1]);
    if (!(target === year || target === year + 1) || plans.has(target)) continue;
    if (/국제\s*식품\s*박람회\s*\(종합\)/.test(title) && /참가업체/.test(title) && !specialized.test(title)) {
      plans.set(target, id);
    }
  }
  return plans;
}

export function plan_download(html: string) {
  // 상세 페이지에서 발급한 본문 PDF 주소만 사용한다. 매번 바뀌는 다운로드 토큰은 저장하지 않는다.
  for (const [, path, filename] of html.matchAll(/href="(\/cmm\/fms\/fileDown\.do\?[^"]+)"[^>]*title="([^"]+\.pdf)\s*다운로드"/gi)) {
    if (!/모집|공고/.test(filename) || !/박람회/.test(filename)) continue;
    const url = new URL(path.replaceAll("&amp;", "&"), bizinfo);
    if (url.origin === bizinfo && url.pathname === "/cmm/fms/fileDown.do") return url;
  }
  throw new Error("연간계획 첨부파일 없음");
}

const plan_row = /^\d{1,2}\s+(.+?)\s+(?:유럽|CIS|미주|일본|중동|아세안|중화권|대양주|아프리카|아시아)\s+(.+?)\s+(\d{1,2})\s+(\d{1,2})\s*[~∼-]\s*(?:(\d{1,2})[./])?(\d{1,2})$/;

// aT의 연간 참가 계획 표만 읽는다. 월만 있는 행은 제외하고 참가 여부 미정은 표시한다.
export function parse_plan(pages: string[], year: number, url: string): FoodFair[] {
  const fairs: FoodFair[] = [];
  for (const page of pages) {
    if (!/국제식품박람회/.test(page) || !/참가\s*계획/.test(page) || !/개최기간/.test(page)) continue;
    for (const line of page.split(/\r?\n/)) {
      const match = plain(line).match(plan_row);
      if (!match) continue;
      const [, raw_name, location, month, first, last_month, last] = match;
      const start = date_key(String(year), month, first);
      const end = date_key(String(year), last_month || month, last);
      const place = location.replaceAll("/", " ").trim();
      // PDF 텍스트에서 영문 국가 약어가 도시 뒤로 붙기도 한다(두바이UAE).
      const nation = place.endsWith("UAE") ? "UAE" : place.split(" ")[0];
      const code = locations.get(nation);
      const name = raw_name.replace(/[(（]?미정[)）]?/g, "").trim();
      if (!name || !start || !end || end < start || !code) continue;
      fairs.push({ name, code, city: place.replace(nation, "").trim(), start, end, url,
        source: "aT 참가계획", tentative: raw_name.includes("미정") });
    }
  }
  if (!fairs.length) throw new Error("연간계획 형식 확인 필요");
  return fairs;
}

// 주최사가 밝힌 현지 달력 날짜를 사용한다. 시간대 변환으로 개막일이 바뀌지 않게 한다.
export function organizer_period(site: "istanbul" | "paris", html: string) {
  let start, end;
  if (site === "istanbul") {
    const match = html.match(/(\d{1,2})\s*[-–]\s*(\d{1,2})\s+([A-Za-z]+)\s+(20\d\d)\s*•\s*IFM/i);
    if (!match) throw new Error("이스탄불 전시 기간 누락");
    const months = "january february march april may june july august september october november december".split(" ");
    const month = String(months.indexOf(match[3].toLowerCase()) + 1);
    start = date_key(match[4], month, match[1]);
    end = date_key(match[4], month, match[2]);
  } else {
    const info = html.replace(/\\x22/g, '"').replace(/\\u002D/gi, "-");
    const match = info.match(/"showInfo":\s*\{\s*"startDate":"(20\d\d-\d\d-\d\d)T[^"]+",\s*"endDate":"(20\d\d-\d\d-\d\d)T/);
    if (!match) throw new Error("파리 전시 기간 누락");
    [start, end] = dates(match[1] + " " + match[2]);
  }
  if (!start || !end || end < start || Date.parse(end) - Date.parse(start) > 14 * 86400000) throw new Error("주최사 개최 기간 오류");
  return { start, end };
}
