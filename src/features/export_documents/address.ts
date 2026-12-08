// 바이어 주소 한 줄 → 주소 1·2, 도시, 우편번호 (Claude, 11/30)
// [주소 분리] 버튼: 서버의 AI 분리(/api/export_documents/address_split). 키가 없거나 실패하면 이 규칙으로 나눈다.
// PI 불러오기는 주소를 나누지 않고 한 줄로만 가져온다 (AI도 부르지 않음).
import { country_at_end } from "./countries";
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
  const fr = /\b(france|french republic)\b|r[ée]publique fran[çc]aise/i.test(s);
  const sg = /\bsingapore\b/i.test(s);
  if (fr && sg) return null;
  if (fr || sg) return fr ? "fr" : "sg";
  return country_at_end(s);
}

const ROAD_WORD = /(-ro|-gil|-daero|\broad|\brd\.?|\bstreet|\bst\.?|\bavenue|\bave\.?|\brue|\bloop|\blane|\bboulevard|\bblvd|\bdrive|\bway|\bcrescent|\bplace|\bjalan|\bquai|\bchemin|\ball[ée]e|\bimpasse|\broute|\bcours|\bblk\b|\bblock\b)/i;

export function rule_split_address(raw: string, country: CountryCode): SplitAddress {
  // 그 밖의 나라(12/08): 국가명은 그 나라 영문 이름, 우편번호는 숫자 4~6자리나 "104-0061"처럼 3-4자리
  const other = country !== "sg" && country !== "fr";
  const esc = address_format(country).country.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
  const country_name = other ? new RegExp(`\\b(${esc})\\b`, "gi") : /\b(republic of singapore|singapore|french republic|france)\b/gi;
  const postal_re = country === "fr" ? /\b(\d{5})\b/ : country === "sg" ? /\b(\d{6})\b/ : /\b(\d{3}-\d{4}|\d{4,6})\b/;
  const s = String(raw || "").replace(/\bS\s*\(\s*(\d{6})\s*\)/i, "$1");
  let parts = s.split(/\n|,|\s+[-–]\s+/).map((x) => x.trim()).filter(Boolean);
  let postal = "";
  let city = country === "sg" ? "Singapore" : "";

  const pi = parts.findIndex((x) => postal_re.test(x) && !/^#/.test(x));
  if (pi >= 0) {
    const x = parts[pi];
    const m = x.match(postal_re)!;
    postal = m[1];
    const before = x.slice(0, m.index).replace(country_name, "").trim();
    const after = x.slice((m.index ?? 0) + m[0].length).replace(country_name, "").trim();
    if (country !== "sg" && after) city = after;
    else if (country !== "sg" && !after && parts[pi + 1] && !new RegExp(`^${country_name.source}$`, "i").test(parts[pi + 1])) {
      city = parts[pi + 1];
      parts.splice(pi + 1, 1);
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
    city, state: "", postal,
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
