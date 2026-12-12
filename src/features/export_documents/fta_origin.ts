// CI 원산지신고 문안 (Claude, 12/08). 한-EU FTA처럼 원산지증명서를 따로 발급하지 않고 송장(CI)에 문안을 적어 대신하는 협정.
// 혜윰은 이 협정들의 인증수출자가 아니라는 전제(12/08 담당자). 12/09 기업 확인: 인증수출자는 한-중 FTA 품목별만 받았고
// (인증수출자는 협정별로 지정), 한-중 FTA는 기관 발급 원산지증명서 방식이라 CI 문안·이 파일과 상관없다:
//  - EU·영국·튀르키예: CI 합계가 6,000유로 이하일 때만 문안을 넣는다. 넘으면 넣지 않는다 (인증수출자가 아니면 효력 없음)
//  - EFTA(스위스·리히텐슈타인·노르웨이·아이슬란드): 금액과 상관없이 넣는다
//  - 그 밖의 나라: 넣지 않는다
// CI 통화가 EUR가 아니면 HOME 탭과 같은 수출입은행 매매기준율(/api/home/rates)로 유로로 바꿔 비교한다 (12/08 담당자 선택).
// 문안을 넣을 때 제품 관리 원산지(완제품 제조국·부속물품 원산지)가 한국이 아닌 품목은 품명 옆에 (Non-originating)을 붙인다.
// 원산지가 빈 품목이 하나라도 있으면 문안을 넣지 않고 안내만 한다 (#39 4차 리뷰, 12/08 담당자. 처음에는 빈 값을 한국산으로 봤음).
import type { CountryCode } from "./types";

/** EU 회원국 27개 + 프랑스 해외 영토(EU 관세 영역: 기아나·과들루프·마르티니크·레위니옹·마요트) */
const EU = "at be bg hr cy cz dk ee fi fr de gr hu ie it lv lt lu mt nl pl pt ro sk si es se gf gp mq re yt".split(" ");
const EFTA = ["ch", "li", "no", "is"];

export const EUR_LIMIT = 6000;
/** 환산액이 6,000유로의 이 비율 안이면 관세청 고시 환율로 다시 확인하라고 알린다 */
const NEAR = 0.03;

// 협정 문안. 인증수출자 번호 칸(customs authorization No …)은 인증수출자가 아니면 빼고 쓴다.
// 원산지 표기: EU·영국·튀르키예는 담당자가 준 문안(Korea (KR)), EFTA는 협정 부속서 I 부록 3 각주대로 "Korean"
const TEXT_EU = "The exporter of the products covered by this document declares that, except where otherwise clearly indicated, these products are of Korea (KR) preferential origin.";
const TEXT_EFTA = "The exporter of the products covered by this document declares that, except where otherwise clearly indicated, these products are of Korean preferential origin.";

export type FtaRule = { fta: string; limit_eur: number | null; text: string };

/** 수출국에 해당하는 원산지신고 협정. 없으면 null */
export function fta_rule(country: CountryCode | null | undefined): FtaRule | null {
  if (!country) return null;
  if (EU.includes(country)) return { fta: "한-EU FTA", limit_eur: EUR_LIMIT, text: TEXT_EU };
  if (country === "gb") return { fta: "한-영 FTA", limit_eur: EUR_LIMIT, text: TEXT_EU };
  if (country === "tr") return { fta: "한-튀르키예 FTA", limit_eur: EUR_LIMIT, text: TEXT_EU };
  if (EFTA.includes(country)) return { fta: "한-EFTA FTA", limit_eur: null, text: TEXT_EFTA };
  return null;
}

/** 환율을 써야 판단할 수 있는지 (6,000유로 기준이 있는 나라이고 CI 통화가 EUR가 아님) */
export const needs_rates = (country: CountryCode | null | undefined, currency: string) =>
  fta_rule(country)?.limit_eur != null && currency !== "EUR";

/** 원화 기준 환율 (외화 1단위 = N원, JPY도 1엔 기준). HOME 환율 API의 rates와 같은 모양 */
export type KrwRates = { rates: Record<string, number>; reference_date: string };
/** loading: 받는 중 · failed: 못 받음 */
export type RatesState = KrwRates | "loading" | "failed";

/** CI 합계를 유로로. 환율이 없으면 null */
export function to_eur(total: number, currency: string, r: KrwRates | null): number | null {
  if (currency === "EUR") return total;
  const eur = r?.rates.EUR;
  const krw_per_unit = currency === "KRW" ? 1 : r?.rates[currency];
  if (!eur || !krw_per_unit) return null;
  return (total * krw_per_unit) / eur;
}

export type FtaDecision = {
  rule: FtaRule;
  add: boolean;               // CI에 문안을 넣는지
  eur: number | null;         // 유로 환산액 (EFTA·환율 없음은 null)
  note: string;               // 화면에만 보이는 안내 (서류에는 나가지 않음)
  check: boolean;             // 담당자가 확인해야 하는 안내 (6,000유로 근처·환율 못 받음)
  can_on: boolean;            // 넣을 수 있는 조건이라 [원산지신고 문안 넣기]를 보여 주는지 (#39 6차 리뷰 C2: 기본은 끔)
};

const eur_text = (v: number) => `€ ${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * 수출국·CI 합계·통화로 원산지신고 문안을 넣을지 정한다. 해당 협정이 없으면 null.
 * unknown_origin: 제품 관리 원산지가 비었거나 확인 전인 품목 이름 (origin_unknown). 하나라도 있으면 넣지 않는다
 * (#39 4차 리뷰·12/08 담당자: 원산지를 모르는 채로 특혜 원산지를 신고하지 않게. 저장은 막지 않고 안내만)
 */
export function fta_decision(country: CountryCode | null | undefined, total: number, currency: string, rates: RatesState | null, unknown_origin: string[] = [],
  opt: { on?: boolean; on_for?: string | null; all_foreign?: boolean; scope_changed?: boolean; free_origin?: string[] } = {}): FtaDecision | null {
  const d = amount_decision(country, total, currency, rates);
  if (!d) return null;
  const { why, ...base } = d;
  if (!base.add) return { ...base, can_on: false };
  const names = (list: string[]) => (list.length > 3 ? `${list.slice(0, 3).join(", ")} 외 ${list.length - 3}개` : list.join(", "));
  if (unknown_origin.length) {
    return { ...base, add: false, check: true, can_on: false,
      note: `${base.rule.fta}: 원산지를 확인하지 않은 품목(${names(unknown_origin)})이 있어 원산지신고 문안을 넣지 않았습니다. 제품 관리에서 원산지(완제품 제조국·부속물품 원산지)를 입력하고 확인하면 문안을 넣을 수 있습니다.` };
  }
  // 모든 품목이 한국 원산지가 아니면 특혜 원산지를 신고할 품목이 없다 (#39 6차 리뷰 C2)
  if (opt.all_foreign) {
    return { ...base, add: false, check: false, can_on: false,
      note: `${base.rule.fta}: 모든 품목의 원산지가 한국이 아니라(비원산지) 원산지신고 문안을 넣지 않았습니다.` };
  }
  // 금액 기준은 같은 탁송 원산지 물품의 가액이다. 청구액 0(F.O.C)인 원산지 품목은 물품가액을 몰라 기준 이하인지 판단할 수 없으므로
  // 무상 품목 가액을 확인하기 전에는 문안만 보류한다 (이 협정들의 인증수출자가 아님은 12/09 기업 확인). CI·PL 작성은 막지 않음 (#39 61b0e0a 재확인 ③)
  if (base.rule.limit_eur != null && opt.free_origin?.length) {
    return { ...base, add: false, check: true, can_on: false,
      note: `${base.rule.fta}: 무상(F.O.C) 원산지 품목(${names(opt.free_origin)})의 물품가액을 알 수 없어, 원산지 물품 가액이 6,000유로 이하인지 판단하지 못했습니다. 원산지신고 문안은 넣지 않았습니다 (CI·PL은 그대로 작성 가능). 무상 품목의 물품가액을 확인한 뒤 다시 판단해야 합니다.` };
  }
  // 제조국이 확인됐다고 협정 원산지 기준을 충족한 것은 아니므로 기본은 끄고, 담당자가 확인한 뒤 켤 때만 넣는다 (#39 6차 리뷰 C2)
  // 켠 협정(on_for)과 지금 협정이 다르면 끈 것으로 본다 — 협정마다 원산지 기준이 달라 다시 확인해야 함 (#39 7차 리뷰 ②)
  const on = opt.on === true || (!!opt.on_for && opt.on_for === base.rule.fta);
  if (!on) {
    // scope_changed: 켠 뒤 품목이 늘거나 빠지거나 원산지가 바뀜 → 그 범위를 다시 확인할 때까지 끈 것으로 본다 (#39 7차 재확인 2)
    const changed = opt.on_for && opt.on_for !== base.rule.fta ? `수출국이 바뀌어 협정이 달라졌습니다 (${opt.on_for}에서 켰음) — 다시 확인해 주세요. `
      : opt.scope_changed ? "원산지신고 문안을 켠 뒤 품목이나 원산지가 바뀌었습니다 — 바뀐 품목이 협정 원산지 기준을 충족하는지 다시 확인해 주세요. " : "";
    return { ...base, add: false, check: !!changed, can_on: true,
      note: `${changed}${base.rule.fta}: 원산지신고 문안을 넣을 수 있습니다 (${why}). 기본으로는 넣지 않습니다 — 품목이 협정 원산지 기준을 충족하는지 확인한 뒤 [원산지신고 문안 넣기]를 켜세요.` };
  }
  return { ...base, can_on: true };
}

/** 금액·환율만 본 판단. why = 넣을 수 있는 이유 (문안을 끈 상태 안내용) */
function amount_decision(country: CountryCode | null | undefined, total: number, currency: string, rates: RatesState | null): (Omit<FtaDecision, "can_on"> & { why: string }) | null {
  const rule = fta_rule(country);
  if (!rule) return null;
  if (rule.limit_eur == null) {
    return { rule, add: true, eur: null, check: false, why: "인증수출자가 아니어도 금액과 상관없이 가능",
      note: `${rule.fta}: 원산지신고 문안을 CI에 넣었습니다 (인증수출자가 아니어도 금액과 상관없이 가능). 출력 후 수출자 서명이 필요합니다.` };
  }
  const r = rates && typeof rates === "object" ? rates : null;
  const eur = to_eur(total, currency, r);
  if (eur == null) {
    const waiting = rates === "loading" || rates == null;   // null = 아직 받기 전
    const why = waiting ? "환율을 받는 중이라" : "환율을 가져오지 못해";
    return { rule, add: false, eur: null, check: !waiting, why: "",
      note: `${rule.fta}: ${why} CI 합계(${currency})가 6,000유로 이하인지 판단하지 못했습니다. 원산지신고 문안을 넣지 않았습니다 (CI 통화를 EUR로 바꾸면 바로 판단합니다).` };
  }
  const basis = currency === "EUR" ? "" : ` (수출입은행 매매기준율 ${r!.reference_date} 기준 환산 약 ${eur_text(eur)})`;
  const near = currency !== "EUR" && Math.abs(eur - rule.limit_eur) <= rule.limit_eur * NEAR;
  const recheck = near ? " 6,000유로에 가까우니 관세청 고시 환율로 다시 확인하세요." : "";
  if (eur <= rule.limit_eur + 1e-9) {
    return { rule, add: true, eur, check: near, why: `CI 합계 6,000유로 이하${basis}${near ? ", 6,000유로에 가까우니 관세청 고시 환율로 다시 확인" : ""}`,
      note: `${rule.fta}: CI 합계가 6,000유로 이하라 원산지신고 문안을 CI에 넣었습니다${basis}. 출력 후 수출자 서명이 필요합니다.${recheck}` };
  }
  return { rule, add: false, eur, check: near, why: "",
    note: `${rule.fta}: CI 합계가 6,000유로를 넘어 원산지신고 문안을 넣지 않았습니다${basis}. 인증수출자가 아니면 6,000유로 초과 건은 CI 문안이 효력이 없습니다.${recheck}` };
}

/** 제품 관리 원산지 값이 한국인지. 비어 있으면 true지만, 빈 품목이 있으면 fta_decision이 문안을 넣지 않는다 (#39 4차 리뷰) */
export function is_korea_origin(v: string | null | undefined): boolean {
  // 전각 괄호·문자("Korea（KR）")도 반각으로 맞춘다 (#48 75a6202 재검토 2)
  const raw = String(v ?? "").normalize("NFKC").trim().toLowerCase().replace(/^made\s+in\s+/, "");
  const s = raw.replace(/[\s.,()\-_/]/g, "");
  // 정말 빈 값만 true. "/"·"-"처럼 기호만 있으면 어느 나라인지 알 수 없다 (#48 415ee43 검토 ②: KOREA로 찍힘)
  if (!s) return !raw;
  // "국산"·"한국산"·"Korea, Republic of"도 한국 (#39 5차 리뷰: 비원산지로 찍힘)
  if (KOREA_WORDS.includes(s)) return true;
  // "Korea (KR)"·"대한민국(KR)"·"KR - Korea"·"Republic of Korea (KOR)"처럼 한국 이름·코드만으로 된 표기도 한국 (#39 5029ef8 후속 ①: 비원산지로 처리됨).
  // 한국 말고 다른 말이 섞이면(North Korea 등) 한국으로 보지 않는다
  const tokens = raw.split(/[\s.,()\-_/]+/).filter(Boolean);
  return tokens.length > 0 && tokens.some((t) => KOREA_WORDS.includes(t)) && tokens.every((t) => KOREA_WORDS.includes(t) || KOREA_EXTRA.includes(t));
}
const KOREA_WORDS = ["대한민국", "한국", "남한", "국산", "한국산", "대한민국산", "국내산", "korea", "republicofkorea", "southkorea", "korearepublicof", "kr", "kor", "rok", "rokorea"];
// "Rep. of Korea"·"Korea, Rep."(세계은행 표기)·"KOREA (REP.)"의 rep도 Republic 줄임말로 본다 (#48 11ad282 이후 점검: 국가 확인 불가로 저장이 막힘)
const KOREA_EXTRA = ["republic", "rep", "of", "south", "the", "r", "o"];

export const NON_ORIGIN_MARK = " (Non-originating)";

/** 서류에 찍을 문안 두 줄: "these products are of"부터 줄을 바꾼다 (12/08 담당자). 따옴표로 감싼다 */
export function decl_lines(text: string): [string, string] {
  const i = text.indexOf("these products are of");
  return i > 0 ? [`"${text.slice(0, i).trimEnd()}`, `${text.slice(i)}"`] : [`"${text}"`, ""];
}

let rates_load: Promise<KrwRates | null> | null = null;
/** HOME 환율 API(서버에서 수출입은행 호출, 키는 서버에만)에서 원화 기준 환율을 한 번만 받는다. 실패하면 다음에 다시 시도 */
export function load_krw_rates(): Promise<KrwRates | null> {
  rates_load ??= fetch("/api/home/rates", { cache: "no-store" })
    .then(async (res) => {
      if (!res.ok) return null;
      const j = await res.json() as { rates?: Record<string, number>; reference_date?: string };
      return j.rates && j.rates.EUR ? { rates: j.rates, reference_date: String(j.reference_date ?? "") } : null;
    })
    .catch(() => null)
    .then((r) => { if (!r) rates_load = null; return r; });
  return rates_load;
}
