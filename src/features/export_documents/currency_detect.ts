// 글자 · 엑셀 셀 서식에서 통화 찾기 (Claude, 12/03). PI 가져오기와 다른 양식 채우기가 같이 쓴다.
// 통화 코드 · 고유 기호(KRW, ₩, S$, US$, CN¥, €…)만 확실한 근거로 본다.
// "$"만 있으면 USD·SGD 등을, "¥"만 있으면 JPY·CNY를 구분할 수 없으므로 정하지 않고 따로 알린다 (#20 리뷰: CN¥120을 엔화로 읽음)

export type CurrencyHit = { code: string | null; dollar_only: boolean; yen_only?: boolean };

/** 글자 하나에서 통화 찾기 */
export function detect_currency(text: string): CurrencyHit {
  const s = String(text || "");
  if (/\bKRW\b|₩|￦|\(\s*원\s*\)|\d\s*원|\bwon\b/i.test(s)) return { code: "KRW", dollar_only: false };
  // US$·HK$ 안의 "S$"를 싱가포르달러로 잘못 보지 않게, S$는 앞에 다른 글자가 없을 때만
  if (/\bUSD\b|(?<![a-z])US\$|U\.S\.\s*dollars?/i.test(s)) return { code: "USD", dollar_only: false };
  if (/\bSGD\b|(?<![a-z])S\$/i.test(s)) return { code: "SGD", dollar_only: false };
  if (/\bHKD\b|(?<![a-z])HK\$/i.test(s)) return { code: "HKD", dollar_only: false };
  if (/\bEUR\b|€|\beuros?\b/i.test(s)) return { code: "EUR", dollar_only: false };
  if (/\bGBP\b|£/i.test(s)) return { code: "GBP", dollar_only: false };
  // 위안을 엔보다 먼저 본다 (CN¥ · RMB · 元 · 人民币). "¥"만 있으면 엔인지 위안인지 모름
  if (/\bCNY\b|\bRMB\b|CN\s*¥|元|人民币|\byuan\b/i.test(s)) return { code: "CNY", dollar_only: false };
  if (/\bJPY\b|JP\s*¥|円|\byen\b/i.test(s)) return { code: "JPY", dollar_only: false };
  if (/[¥￥]/.test(s)) return { code: null, dollar_only: false, yen_only: true };
  return { code: null, dollar_only: /\$/.test(s) };
}

/** 엑셀 셀 서식(numFmt)의 통화. 예: [$$-409] → USD, [$¥-804] → CNY, [$€-x] → EUR, _("$"* …) → "$"만 */
export function fmt_currency(fmt: string | undefined | null): CurrencyHit {
  const none: CurrencyHit = { code: null, dollar_only: false };
  if (!fmt) return none;
  // [$기호-지역] 묶음: 지역 번호로 $·¥를 구분한다
  for (const m of fmt.matchAll(/\[\$([^\]-]*)(?:-([0-9a-z-]+))?\]/gi)) {
    const sym = m[1].trim(), loc = (m[2] ?? "").toLowerCase();
    if (!sym) continue;
    const hit = detect_currency(sym);
    if (hit.code) return hit;
    if (hit.dollar_only) {
      if (/^(409|en-us)$/.test(loc)) return { code: "USD", dollar_only: false };
      if (/^(4809|1004|en-sg|zh-sg)$/.test(loc)) return { code: "SGD", dollar_only: false };
      return { code: null, dollar_only: true };
    }
    if (hit.yen_only) {
      if (/^(411|ja|ja-jp)$/.test(loc)) return { code: "JPY", dollar_only: false };
      if (/^(804|zh|zh-cn)$/.test(loc)) return { code: "CNY", dollar_only: false };
      return { code: null, dollar_only: false, yen_only: true };
    }
  }
  // 따옴표 안 글자와 일반 기호 ("USD" #,##0 / "₩"#,##0 / € #,##0.00)
  const literal = fmt.replace(/\[[^\]]*\]/g, " ").replace(/"([^"]*)"/g, " $1 ").replace(/\\(.)/g, "$1");
  return detect_currency(literal);
}

/** 통화 표시를 비교용 표지로: 코드("USD"), "$"(달러 기호만), "¥"(엔·위안 기호만), 없으면 null */
export const currency_mark = (hit: CurrencyHit): string | null => hit.code ?? (hit.dollar_only ? "$" : hit.yen_only ? "¥" : null);

/** 양식의 통화 표지가 CI 통화와 맞는가. "$"만 → USD·SGD, "¥"만 → JPY·CNY일 때만 맞음 (나머지 통화 금액이 $·¥로 보이지 않게) */
export const mark_fits = (mark: string, cur: string) =>
  mark === cur || (mark === "$" && (cur === "USD" || cur === "SGD")) || (mark === "¥" && (cur === "JPY" || cur === "CNY"));
