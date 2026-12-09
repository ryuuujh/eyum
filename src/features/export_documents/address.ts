// 바이어 주소 한 줄 → 주소 1·2, 도시, 우편번호 (Claude, 11/30)
// [주소 분리] 버튼: 서버의 AI 분리(/api/export_documents/address_split). 키가 없거나 실패하면 이 규칙으로 나눈다.
// PI 불러오기는 주소를 나누지 않고 한 줄로만 가져온다 (AI도 부르지 않음).
import { country_at_end, country_names_en } from "./countries";
import { address_format } from "./defaults";
import type { CountryCode } from "./types";

export type SplitAddress = { line1: string; line2: string; city: string; state: string; postal: string };

/**
 * 주소 한 줄에 적힌 국가 (France·République française → fr, Singapore → sg). 국가명이 없거나 둘 다 있으면 null.
 * 수출국과 다르면 그 나라 규칙으로 나누거나 서류에 다른 나라를 붙이지 않도록 막는다 (12/07: 싱가포르 수출에서 프랑스 주소를 나눠 우편번호를 못 읽은 문제)
 * 12/08: 그 밖의 나라는 주소 끝에 적힌 영문 국가명으로 본다 ("…, Tokyo 104-0061, Japan" → jp)
 */
export function addr_country(raw: string): CountryCode | null {
  const s = String(raw || "");
  // 끝에 적힌 국가가 먼저 (#39 3차 리뷰: "12 Singapore Road, London …, United Kingdom"이 싱가포르로 잡힘)
  const end = country_at_end(s);
  if (end) return end;
  // 끝에 없으면 싱가포르·프랑스 이름을 주소 안에서 찾는다 ("…, Singapore 048616"처럼 국가 뒤에 우편번호).
  // 도로 이름(Singapore Road, Rue de France 등)은 국가로 보지 않는다
  const t = s
    .replace(/\b(singapore|france)\s+(road|rd|street|st|avenue|ave|lane|ln|way|drive|dr|place|pl|crescent|boulevard|blvd|close|walk|terrace|square|circle|court|ct|gardens?|park|parkway|pkwy|highway|hwy)\b\.?/gi, " ")
    .replace(/\b(rue|avenue|boulevard|place|quai|cours|all[ée]e|impasse|chemin|route|square)\s+(de\s+)?(la\s+)?(france|singapour|singapore)\b/gi, " ");
  const fr = /\b(france|french republic)\b|r[ée]publique fran[çc]aise/i.test(t);
  const sg = /\bsingapore\b/i.test(t);
  if (fr && sg) return null;
  return fr ? "fr" : sg ? "sg" : null;
}

const ROAD_WORD = /(-ro|-gil|-daero|\broad|\brd\.?|\bstreet|\bst\.?|\bavenue|\bave\.?|\brue|\bloop|\blane|\bboulevard|\bblvd|\bdrive|\bway|\bcrescent|\bplace|\bjalan|\bquai|\bchemin|\ball[ée]e|\bimpasse|\broute|\bcours|\bblk\b|\bblock\b)/i;

export function rule_split_address(raw: string, country: CountryCode): SplitAddress {
  // 그 밖의 나라(12/08): 국가명은 그 나라 영문 이름, 우편번호는 숫자 4~6자리나 "104-0061"처럼 3-4자리
  const other = country !== "sg" && country !== "fr";
  const esc = address_format(country).country.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
  // 그 밖의 나라: 영문 이름과 흔한 별칭(USA·U.S.A.·UK 등)을 국가명으로 본다 (긴 이름 먼저)
  const names = other ? [esc, ...country_names_en(country).slice(1).map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+"))].sort((a, b) => b.length - a.length) : [];
  const country_name = other ? new RegExp(`(?<![a-z])(${names.join("|")})(?![a-z])`, "gi") : /\b(republic of singapore|singapore|french republic|france)\b/gi;
  // 미국 ZIP+4(10118-0110)·일본(104-0061)·숫자 4~6자리
  const postal_re = country === "fr" ? /\b(\d{5})\b/ : country === "sg" ? /\b(\d{6})\b/ : /\b(\d{5}-\d{4}|\d{3}-\d{4}|\d{4,6})\b/;
  const s = String(raw || "").replace(/\bS\s*\(\s*(\d{6})\s*\)/i, "$1");
  let parts = s.split(/\n|,|\s+[-–]\s+/).map((x) => x.trim()).filter(Boolean);
  let postal = "";
  let city = country === "sg" ? "Singapore" : "";
  let state = "";

  // 그 밖의 나라는 우편번호를 뒤에서부터 찾는다 (#39 3차 리뷰: 미국 "1600 Amphitheatre Pkwy, …, CA 94043"에서 번지 1600을 우편번호로 읽음)
  const is_postal = (x: string) => postal_re.test(x) && !/^#/.test(x);
  let pi = other ? parts.findLastIndex(is_postal) : parts.findIndex(is_postal);
  if (pi >= 0) {
    const x = parts[pi];
    const m = x.match(postal_re)!;
    postal = m[1];
    let before = x.slice(0, m.index).replace(country_name, "").trim();
    const after = x.slice((m.index ?? 0) + m[0].length).replace(country_name, "").trim();
    // "CA 94043"·"NY 10118-0110"처럼 우편번호 앞이 주 약자(대문자 2~3자)면 주(state), 도시는 그 앞 조각
    if (other && /^[A-Z]{2,3}$/.test(before)) { state = before; before = ""; }
    const only_country = (y: string | undefined) => !!y && new RegExp(`^${country_name.source}$`, "i").test(y);
    if (country !== "sg" && after) city = after;
    else if (country !== "sg" && !after && parts[pi + 1] && !only_country(parts[pi + 1])) {
      city = parts[pi + 1];
      parts.splice(pi + 1, 1);
    } else if (state && pi > 0 && !ROAD_WORD.test(parts[pi - 1]) && !/\d/.test(parts[pi - 1])) {
      city = parts[pi - 1];
      parts.splice(pi - 1, 1);
      pi--;
    }
    parts.splice(pi, 1, ...(before ? [before] : []));
  }
  parts = parts.map((x) => x.replace(country_name, "").trim()).filter(Boolean);
  // 싱가포르 호수(#05-12)가 도로명과 한 조각에 붙어 있으면 떼어 낸다
  parts = parts.flatMap((x) => {
    const m = x.match(/\s(#\s?\d+[\w-]*.*)$/);
    return m ? [x.slice(0, m.index).trim(), m[1].trim()] : [x];
  });
  // "3, place de la Bourse"처럼 번지만 떨어진 조각은 다음 조각과 붙인다
  parts = parts.reduce<string[]>((acc, x) => {
    const last = acc[acc.length - 1];
    if (last && /^\d+\s?(bis|ter|[a-z])?$/i.test(last)) acc[acc.length - 1] = `${last}, ${x}`;
    else acc.push(x);
    return acc;
  }, []);
  let li = parts.findIndex((x) => ROAD_WORD.test(x));
  if (li < 0) li = parts.findIndex((x) => /\d/.test(x) && !/^#/.test(x));
  if (li < 0 && parts.length) li = 0;
  return {
    line1: li >= 0 ? parts[li] : "",
    line2: parts.filter((_, i) => i !== li).join(", "),
    city, state, postal,
  };
}

/** 서버 AI로 나누고, 안 되면 규칙으로. AI에는 주소 문자열만 보낸다 */
export async function split_address(raw: string, country: CountryCode): Promise<{ result: SplitAddress; via: "AI" | "규칙" }> {
  try {
    const res = await fetch("/api/export_documents/address_split", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: raw, country }),
      signal: AbortSignal.timeout(16000),
    });
    if (res.ok) {
      const data = (await res.json()) as Partial<SplitAddress>;
      const keys: (keyof SplitAddress)[] = ["line1", "line2", "city", "state", "postal"];
      const result = Object.fromEntries(keys.map((k) => [k, String(data[k] ?? "").trim()])) as SplitAddress;
      if (result.line1 || result.postal) return { result, via: "AI" };
    }
  } catch {
    // 네트워크 실패·15초 초과 → 규칙 분리
  }
  return { result: rule_split_address(raw, country), via: "규칙" };
}
