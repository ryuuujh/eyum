// AI가 제안한 조건에 남길 수 있는 근거는 해당 공식 행의 원문뿐이다.
export const condition_kinds = ["identity", "composition", "processing", "packing", "use", "exclusion", "other"] as const;
type ConditionKind = typeof condition_kinds[number];
export type HsCondition = { kind: ConditionKind; quote: string; check_ko: string };

const check_labels: Record<ConditionKind, string> = {
  identity: "완제품 종류와 형태", composition: "성분과 함량 기준", processing: "가공 방식과 형태",
  packing: "포장 방식과 단위", use: "용도와 대상", exclusion: "제외 조건", other: "세부 분류 기준",
};

// 예를 들어 unroasted 안의 roasted, NOT MORE THAN 3KG 안의 MORE THAN 3KG를
// 독립된 인용으로 인정하면 원문의 의미가 반대로 바뀐다.
function quote_position(text: string, quote: string) {
  if (quote.length < 2) return -1;
  const index = text.indexOf(quote);
  const before = text.slice(0, index);
  if (index < 0 || /[\p{L}\d]$/u.test(before) || /^[\p{L}\d%]/u.test(text.slice(index + quote.length))) return -1;
  if (/\d[.,]$/.test(before) && /^\d/.test(quote)) return -1;
  if (/(?:\b(?:no|not|without|excluding|excl\.?|except|other than|less than|more than|at least|at most)|[<>=≤≥])\s*$/i.test(before)) return -1;
  return index;
}

export function positive_phrase(text: string, quote: string) {
  const position = quote_position(text, quote);
  if (position < 0 || !/\p{L}/u.test(quote) || /\b(?:excl|excluding|except|other than)\b/i.test(quote)) return false;
  // 품명 중 제외 대상·원료·향미만 잘라서 완제품으로 쓰지 않는다.
  return !/\b(?:excl|excluding|except|other than|without|containing|flavou?red with|made from|made of|based on|free of)\b/i
    .test(text.slice(0, position));
}

const operator_ko: Record<string, string> = {
  "<=": "이하", "≤": "이하", "not more than": "이하", "not exceeding": "이하", "at most": "이하",
  ">=": "이상", "≥": "이상", "not less than": "이상", "at least": "이상",
  "<": "미만", "less than": "미만", ">": "초과", "more than": "초과", exceeding: "초과",
};

// 수치, 단위, 비교 방향을 옮기지 못한 한국어 질문은 표시하지 않는다.
// 이 경우에도 원문과 확인할 주제는 유지한다.
function question({ check_ko, quote, kind }: HsCondition) {
  const ko = check_ko.trim().replace(/(<=|>=|≤|≥|<|>)\s*(\d+(?:[.,]\d+)?(?:\s*(?:%|kg|mg|g|ml|l))?)/gi,
    (_, op, amount) => amount + " " + operator_ko[op]);
  const quantities = (s: string) => s.toLowerCase().replace(/(\d)\s+(?=%|kg|mg|g|ml|l)/g, "$1")
    .match(/\d+(?:[.,]\d+)?(?:%|kg|mg|g|ml|l)?/g)?.join(" ") ?? "";
  if (!/[가-힣]/.test(ko) || ko.length > 130 || /[\r\n]|https?:|확정|승인|추천|충족합니다/.test(ko) ||
    !/(?:는지|인지|한지|할지|는가|여부|은지|맞는지)\??$/.test(ko) || quantities(ko) !== quantities(quote)) return check_labels[kind];
  const boundaries = quote.toLowerCase().match(/<=|>=|≤|≥|<|>|not more than|not exceeding|not less than|at least|at most|less than|more than|exceeding/g) ?? [];
  const direction = boundaries.map(op => operator_ko[op]);
  if (direction.join() !== (ko.match(/이하|이상|미만|초과/g) ?? []).join()) return check_labels[kind];
  if (/\b(?:except|excl|excluding|other than)\b/i.test(quote) && !/제외|아닌|않|외의|없/.test(ko)) return check_labels.exclusion;
  if (/\b(?:without|not (?!more than|less than|exceeding))\b/i.test(quote) && !/않|없|아닌|미포함|비발효|무첨가|제외/.test(ko)) return check_labels[kind];
  return ko;
}

export function verified_conditions(sources: string[], proposed: HsCondition[]) {
  const seen = new Set<string>();
  const conditions: HsCondition[] = [];
  let invalid = false;
  for (const item of proposed) {
    const quote = item.quote.trim();
    if (!condition_kinds.includes(item.kind) || !sources.some(text => quote_position(text, quote) >= 0)) {
      invalid = true;
      continue;
    }
    if (seen.has(quote)) continue;
    seen.add(quote);
    conditions.push({ kind: item.kind, quote, check_ko: question({ ...item, quote }) });
  }
  // 가공 방식 등 한 조건만 맞게 뽑고 같은 행의 함량·중량·제외 대상을 빠뜨릴 수 있다.
  // 누락된 조건을 추정하지 않고 공식 문구 전체를 함께 대조하도록 한다.
  const terms = (text: string) => (text.match(/\d+(?:[.,]\d+)?\s*(?:%|(?:kg|mg|g|ml|l)\b)|\b(?:excl|excluding|except|other than)\b/gi) ?? [])
    .map(term => /^\d/.test(term) ? term.toLowerCase().replace(/\s/g, "").replace(",", ".") : "exclusion");
  const covered = new Set(conditions.flatMap(item => terms(item.quote)));
  const incomplete = sources.find(text => terms(text).some(term => !covered.has(term)));
  return { conditions, invalid, incomplete };
}
