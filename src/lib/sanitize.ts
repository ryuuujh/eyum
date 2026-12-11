// [공용] AI로 보내기 전 민감정보 제거 (Claude 생성, 부속물품도 같이 사용)
// 원칙: 주소 · 연락처 · 단가 · 배합비는 AI로 보내지 않는다. 코드로만 지운다.
// 지운 자리는 [주소] 같은 표시로 바꿔서 AI가 "여기 뭔가 있었다"는 것만 알게 한다.
// 규칙을 추가할 때는 [공용] PR로 알린다.

export type SanitizeResult = { text: string; removed: Record<string, number> };

type Rule = { name: string; pattern: RegExp; replace: string };

// ---------------------------------------------------------------------------
// [공용] 나라별 주소 규칙 (12/1): 나라 코드 → "지우기 규칙(remove)" + "남은 흔적 검사 규칙(leftover)".
// 기본은 모든 나라를 적용하므로 호출하는 쪽은 바꾸지 않는다. 새 나라(예: 네덜란드)는 이 표에 한 줄 더하면 된다.
// 지우기 규칙은 주소 전체를 [주소]로 가리고(되돌리기 가능), 흔적 검사 규칙은 지우기에서 놓친 낱말이 남았을 때 AI 호출을 막는다.
export type AddressCountry = 'KR' | 'VN' | 'SG' | 'FR';
type Trace = { name: string; pattern: RegExp };

const SG_STREET = '(?:Road|Rd|Street|St|Avenue|Ave|Boulevard|Blvd|Drive|Lane|Ln|Crescent|Terrace|Close|Walk|Link|Place|Quay)';

const ADDRESS_BY_COUNTRY: Record<AddressCountry, { remove: Rule[]; leftover: Trace[] }> = {
  KR: {
    remove: [
      // 한국 주소: 시·도로 시작해서 로/길/동 + 번지까지 (12/1: '충청북도'처럼 도 이름 전체로 적은 주소 추가)
      // 12/9 채채: '○○로33길28' · '건물 이름 지하1층 SB03-1,SB04호 (○○동)' · '1410호~1414호(○○동, ○○타워)'처럼 뒤에 붙은 건물 · 층 · 호 · 괄호까지 가린다
      // 12/8 채채: 앞 우편번호 '(16522)'와 뒤 건물 · 호수 'OO센터 SB03-1,SB04호' · '3층 301호' · '(이의동)'도 같이 가린다
      { name: '주소', pattern: /(?:(?:우편번호[ \t]*[:：]?[ \t]*|\(?우\)[ \t]*)?\(?(?<![\d.,])\d{5}\)?[ \t]*)?(?:서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충청북도|충청남도|전라북도|전라남도|경상북도|경상남도|충북|충남|전북|전남|경북|경남|제주)[^\n,]{0,40}?(?:로|길|동|읍|면|리)\s?\d+(?:-\d+)?(?:[ \t]?번?길[ \t]?\d+(?:-\d+)?)?(?:[ \t]*\([^)\n]{1,30}\)|[ \t]*,?[ \t]*(?:[가-힣A-Za-z]{2,12}[ \t])?(?:(?:지하[ \t]?)?[A-Za-z]{0,4}\d{1,5}(?:-\d{1,4})?(?:층|호|동|실)?(?:[ \t]*[,~∼][ \t]*[A-Za-z]{0,4}\d{1,5}(?:-\d{1,4})?(?:층|호|동|실)?)*(?<=[층호동실])|[A-Za-z가-힣][ \t]?(?:층|호|동|실)))*/g, replace: '[주소]' },
      // 주소와 떨어져 적힌 우편번호: '우편번호 06236' · '(우)06236'
      { name: '주소', pattern: /(?:우편번호|\(우\)|우\))\s*[:：]?\s*\d{5}(?!\d)/g, replace: '[주소]' },
      // 영문으로 적은 한국 주소 (11/27 추가): Samsung-ro · Gangnam-gu · Gyeonggi-do 같은 낱말부터 줄 끝까지 (바로 앞 번지 숫자 포함)
      { name: '주소', pattern: /(?:\d[\w-]*,?\s+){0,2}[A-Z][a-z]+-(?:ro|gil|gu|si|do|dong|eup|myeon|ri)\b[^\n]{0,100}/g, replace: '[주소]' },
    ],
    leftover: [
      { name: '해외 주소', pattern: /\b[A-Z][a-z]+-(?:ro|gil|gu|si|do|dong|eup|myeon)\b/g },
      // 주소 낱말이 남은 줄 (시·도 없이 적은 한국 주소)
      // 12/1: '가로 180 × 세로 250'(포장 크기)은 주소가 아님
      { name: '주소', pattern: /(?![가세]로\s?\d)[가-힣\d]+(?:로|길)\s?\d+(?:-\d+)?(?:번길)?/g },
    ],
  },
  VN: {
    remove: [
      // 해외 주소 (11/27 추가): Ward · District · Province + 번호, 또는 호찌민 · 하노이 같은 도시 이름 + City
      { name: '주소', pattern: /(?:[\w#.'-]+,?\s+){0,4}(?:\b(?:Ward|District|Dist\.|Province|Commune|Hamlet)\s+\d+|\b(?:Ho Chi Minh|Ha Noi|Hanoi|Da Nang|Hai Phong|Binh Duong|Dong Nai)\s+City\b)[^\n]{0,100}/g, replace: '[주소]' },
    ],
    leftover: [
      { name: '해외 주소', pattern: /\b(?:Ward|District|Province)\s+\d+/g },
    ],
  },
  SG: {
    remove: [
      // Blk 123 Ang Mo Kio Ave 3 #05-67 Singapore 560123
      { name: '주소', pattern: new RegExp(`\\b(?:Blk|Block)\\.?\\s*\\d+[A-Z]?\\s+[A-Za-z0-9 .'-]{2,50}?${SG_STREET}\\b\\.?(?:\\s*\\d{0,2})?(?:,?\\s*#\\d{1,3}-\\d{1,4})?(?:,?\\s*(?:Singapore|S)?\\s*\\(?\\d{6}\\)?)?`, 'gi'), replace: '[주소]' },
      // 12 Orchard Road #12-34 Singapore 238801 (번지 + 대문자로 시작하는 길 이름 + 길 종류)
      { name: '주소', pattern: new RegExp(`\\b\\d{1,5}[A-Z]?\\s+(?:[A-Z][A-Za-z.'-]*\\s+){1,3}${SG_STREET}\\b\\.?(?:,?\\s*#\\d{1,3}-\\d{1,4})?(?:,?\\s*(?:Singapore|S)?\\s*\\(?\\d{6}\\)?)?`, 'g'), replace: '[주소]' },
      // 호수만 따로 남은 경우, 우편번호만 남은 경우
      { name: '주소', pattern: /#\d{1,3}-\d{1,4}\b/g, replace: '[주소]' },
      { name: '주소', pattern: /\b(?:Singapore|S)\s*\(?\d{6}\)?/g, replace: '[주소]' },
    ],
    leftover: [
      { name: '해외 주소', pattern: new RegExp(`\\b\\d{1,5}\\s+[A-Za-z .'-]{2,40}\\b${SG_STREET}\\b\\.?`, 'gi') },
      { name: '해외 주소', pattern: /#\d{1,3}-\d{1,4}\b|\b(?:Blk|Block)\.?\s*\d+[A-Z]?\b|\bSingapore\s*\d{6}\b/gi },
    ],
  },
  FR: {
    remove: [
      // 12 rue de Rivoli, 75001 Paris · 3 bis avenue Foch (번지 + 길 종류 + 이름 [+ 우편번호 도시])
      { name: '주소', pattern: /\b\d{1,4}(?:\s?(?:bis|ter))?,?\s+(?:rue|avenue|av\.|boulevard|bd\.?|chemin|impasse|allée|allee|quai|route|cours|passage|place)\s+[A-Za-zÀ-ÿ'’ .-]{2,40}(?:,?\s*\d{5}\s+[A-ZÀ-Ÿ][A-Za-zÀ-ÿ'’-]+(?:[ -][A-ZÀ-Ÿ][A-Za-zÀ-ÿ'’-]+){0,2})?/gi, replace: '[주소]' },
      // 75001 Paris · 69002 Lyon Cedex 02 (우편번호 5자리 + 도시 이름)
      { name: '주소', pattern: /(?<![\d.,-])(?!(?<=[Hh][Ss](?:[ _-]*[Cc][Oo][Dd][Ee]|[ \t]*코드)?[ \t]*[:：][ \t]*)\d{5}[ \t]*\r?\n[ \t]*CTN\b)\d{5}\s+[A-ZÀ-Ÿ][A-Za-zÀ-ÿ'’-]+(?:[ -][A-ZÀ-Ÿ][A-Za-zÀ-ÿ'’-]+){0,2}(?:\s+(?:CEDEX|Cedex)(?:\s+\d{1,2})?)?/g, replace: '[주소]' },
    ],
    leftover: [
      { name: '해외 주소', pattern: /\b\d{1,4}(?:\s?(?:bis|ter))?,?\s+(?:rue|avenue|av\.|boulevard|bd\.?|chemin|impasse|allée|allee|quai|route)\b/gi },
      { name: '해외 주소', pattern: /\b(?:Paris|France)\s+\d{5}\b|(?<![\d.,-])\d{5}\s+[A-ZÀ-Ÿ][a-zà-ÿ'’-]+|\bCEDEX\b/g },
    ],
  },
};

/** 어느 나라 규칙을 쓸지 (기본: 전부). 지금은 모든 나라를 항상 적용한다 */
export const ADDRESS_COUNTRIES = Object.keys(ADDRESS_BY_COUNTRY) as AddressCountry[];
const ADDRESS_REMOVE_RULES: Rule[] = ADDRESS_COUNTRIES.flatMap((c) => ADDRESS_BY_COUNTRY[c].remove);
const ADDRESS_LEFTOVER_RULES: Trace[] = ADDRESS_COUNTRIES.flatMap((c) => ADDRESS_BY_COUNTRY[c].leftover);

const RULES: Rule[] = [
  // 연락처
  { name: '이메일', pattern: /[\w.+-]+@[\w-]+\.[\w.-]+/g, replace: '[이메일]' },
  // 해외 전화: +84 24 3123 4567 · +65 6123 4567 · (+33) 1 23 45 67 89 · 0084-24-3123-4567 처럼 나라 번호가 앞에 붙은 것 (한국 규칙보다 먼저)
  // 12/1: 덩어리 사이에 구분 기호가 있어야 함 ('(100g당)' · '(700W)' · '043-000-1234'의 '000-1234'를 해외 전화로 잘못 가리던 것 수정)
  { name: '전화', pattern: /(?:\+\d{1,3}|\(\+\d{1,3}\)|(?<![\d-])00\d{1,3})(?:[-.\s]\(?\d{1,4}\)?){2,5}(?![\d])/g, replace: '[전화]' },
  // 12/7: 0507 · 0505 같은 안심번호(앞자리 4개)도 통째로 가린다 (사진에서 '05[전화1]'로 앞자리가 남던 것), 1588-1234 같은 대표번호도
  { name: '전화', pattern: /(?:\+?82[-\s]?)?(?<!\d)(?:0\d{1,3}|\d{1,2})[-.\s)]\d{3,4}[-.\s]\d{4}(?!\d)/g, replace: '[전화]' },
  { name: '전화', pattern: /(?<![\d-])1[5-9]\d{2}-\d{4}(?![\d-])/g, replace: '[전화]' },
  // 주소는 아래 나라별 표(ADDRESS_BY_COUNTRY)에서 가져온다 (기본: 모든 나라)
  ...ADDRESS_REMOVE_RULES,
  // 사업자등록번호
  { name: '사업자번호', pattern: /\b\d{3}-\d{2}-\d{5}\b/g, replace: '[사업자번호]' },
  // 단가라는 말 바로 뒤의 숫자 (통화 기호 · 단위 없이 "단가 3.5", "단가는 1,200 입니다", "unit price: 2.1 달러"처럼 적은 경우). 말(단가)은 두고 숫자만 가린다
  {
    name: '금액',
    pattern: /(?<=(?:단가|공급가격?|판매가격?|매입가격?|가격|원가|견적가|unit\s*price|price|cost)\s*(?:은|는|이|가|:|：|=|-)?\s*)[$€₩]?\d[\d,]*(?:\.\d+)?(?:[ \t]?(?:만원|천원|원(?!재료|료|산)|달러|불|위안|엔|유로|동|USD|EUR|KRW|SGD|VND|CNY|JPY)(?![가-힣A-Za-z]))?/gi,
    replace: '[금액]',
  },
  // 단가 · 금액 (통화 기호나 단위가 붙은 숫자)
  {
    name: '금액',
    pattern: /(?:US\$|\$|€|₩|USD|EUR|KRW|SGD)\s?\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?[ \t]?(?:원(?!재료|료|산)|(?:USD|EUR|KRW|SGD)\b)/g,   // 12/1: 줄바꿈 뒤 '원재료' · '원산지'는 금액 아님
    replace: '[금액]',
  },
  // 원료 공급처 (받지 않는 정보): "공급처: ○○상사"처럼 이름표가 붙은 값. "|" · 줄바꿈 · 쉼표 앞까지 지운다 (12/2)
  { name: '공급처', pattern: /(?:공급처|공급\s*업체|공급사|납품처|거래처|supplier|vendor)\s*[:：]\s*[^|\n;,]+/gi, replace: '[공급처 제거됨]' },
  // 배합비: "배합비", "배합비율", "배합량" 뒤의 표 줄, 또는 "원료명 12.5%" 형태
  { name: '배합비', pattern: /(?:배합비율?|배합량|배합표)[^\n]*(?:\n(?![ \t]*\n)[^\n]*){0,40}/g, replace: '[배합비 제거됨]' },
];

export function sanitize(text: string): SanitizeResult {
  const removed: Record<string, number> = {};
  let out = text;
  for (const rule of RULES) {
    out = out.replace(rule.pattern, () => {
      removed[rule.name] = (removed[rule.name] ?? 0) + 1;
      return rule.replace;
    });
  }
  return { text: out, removed };
}

// ---------------------------------------------------------------------------
// [공용] 가린 뒤 복원 (11/27, 강사님 제안 반영)
// "내부만" 정보(주소 · 연락처 · 단가 · 사업자번호)는 지우는 대신 [주소1] · [금액2] 같은 표시로 가려서 AI로 보내고,
// AI 답에 그 표시가 돌아오면 서버에서 원래 값으로 되돌린다. 원래 값(masks)은 AI로 보내지 않는다.
// "받지 않는" 정보(배합비)는 되돌리지 않고 그냥 지운다.

const RESTORABLE = new Set(['이메일', '전화', '주소', '사업자번호', '금액']);
// 11/28: 담당자가 화면에서 직접 고른 글은 [직접 가림1]로 가린다 (되돌릴 때 같은 규칙)
const MASK_TOKEN = /\[(이메일|전화|주소|사업자번호|금액|직접 가림)(\d{1,3})\]/g;
const MAX_MASK_VALUE = 300;

export type MaskResult = { text: string; masks: Record<string, string>; removed: Record<string, number> };

/** 글 속 민감정보를 가린다. 같은 값은 같은 표시로 가린다 (AI가 "같은 주소"임을 알 수 있게) */
export function mask_for_ai(text: string): MaskResult {
  const removed: Record<string, number> = {};
  const masks: Record<string, string> = {};
  const by_value = new Map<string, string>();
  const count: Record<string, number> = {};
  let out = text;
  for (const rule of RULES) {
    out = out.replace(rule.pattern, (m) => {
      removed[rule.name] = (removed[rule.name] ?? 0) + 1;
      if (!RESTORABLE.has(rule.name)) return rule.replace;
      const v = m.trim();
      const key = `${rule.name}|${v}`;
      let token = by_value.get(key);
      if (!token) {
        count[rule.name] = (count[rule.name] ?? 0) + 1;
        token = `[${rule.name}${count[rule.name]}]`;
        by_value.set(key, token);
        masks[token] = v;
      }
      return token;
    });
  }
  return { text: out, masks, removed };
}

/** 화면에서 되돌아온 masks를 믿기 전에 모양을 확인한다 (표시 이름 · 값 길이) */
export function check_masks(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (typeof x !== 'string' || x.length > MAX_MASK_VALUE) continue;
    if (!new RegExp(`^${MASK_TOKEN.source}$`).test(k)) continue;
    out[k] = x;
  }
  return out;
}

/** AI 답 속 [주소1] 같은 표시를 원래 값으로 되돌린다. 모르는 표시는 그대로 둔다 */
export function restore_masks(text: string, masks: Record<string, string>): { text: string; restored: string[] } {
  const restored: string[] = [];
  const t = text.replace(MASK_TOKEN, (m) => {
    if (!(m in masks)) return m;
    restored.push(m);
    return masks[m];
  });
  return { text: t, restored };
}

/** 표 데이터(엑셀 등)는 열 이름으로 먼저 거른다. 배합비 · 단가 · 주소 열은 통째로 뺀다. */
const BLOCKED_COLUMNS = /배합|함량\s*\(%\)|비율|단가|가격|금액|price|주소|address|전화|tel|phone|e-?mail|공급처|공급\s*업체|공급사|납품처|거래처|supplier|vendor/i;

export function sanitize_table(rows: Record<string, unknown>[]): { rows: Record<string, unknown>[]; droppedColumns: string[] } {
  const cols = new Set<string>();
  rows.forEach((r) => Object.keys(r).forEach((k) => cols.add(k)));
  const dropped = [...cols].filter((c) => BLOCKED_COLUMNS.test(c));
  const clean = rows.map((r) => {
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(r)) {
      if (dropped.includes(k)) continue;
      o[k] = typeof v === 'string' ? sanitize(v).text : v;
    }
    return o;
  });
  return { rows: clean, droppedColumns: dropped };
}

// ---------------------------------------------------------------------------
// [공용] AI 호출 전 안전 검사 (11/26 추가). 지우기 규칙으로 못 지운 흔적이 남아 있으면 AI를 부르지 않는다.
// 지울 수 있는 것은 위 RULES가 지우고, "지웠다고 확신할 수 없는 것"은 여기서 막는다.

export type Leftover = { name: string; sample: string };

const LEFTOVER_RULES: { name: string; pattern: RegExp; percent?: true }[] = [
  // 주소 낱말 · 우편번호 흔적은 나라별 표(ADDRESS_BY_COUNTRY)에서 가져온다
  ...ADDRESS_LEFTOVER_RULES,
  // 단가 · 가격이라는 말 옆의 숫자 (통화 표시 없이 적은 경우)
  { name: '단가', pattern: /(?:단가|공급가|가격|금액|price|cost)\s*[:：]?\s*\d[\d,.]*/gi },
  // 배합비로 보이는 퍼센트 (원료 이름 + 숫자%)
  { name: '배합비(%)', pattern: /[가-힣A-Za-z)]\s*[:：]?\s*\d{1,3}(?:\.\d+)?\s?%/g, percent: true },
  // 전화 · 계좌로 보이는 숫자: 하이픈 낀 9자리 이상, 11자리 이상, 010 같은 휴대전화 (HS · HSK 코드는 아래에서 먼저 가림)
  { name: '긴 숫자', pattern: /(?<![\d.])(?:\d+-[\d-]{6,}\d|\d{11,}|01[016789]\d{7,8})(?![\d.])/g },
  // 사람 이름 표시 (담당자 · 대표 뒤의 이름)
  { name: '담당자 이름', pattern: /(?:담당자?|대표(?:자|이사)?|manager|contact)\s*[:：]\s*(?!\[)[가-힣A-Za-z]{2,}/gi },
];

/** 지우기 규칙을 거친 글에 민감정보 흔적이 남았는지 본다. 비어 있으면 통과.
 *  allowPercent: 숫자% 를 허용 (부속물품 재질 "면 100%", 제품 라벨에 표기된 함량처럼 공개 정보일 때) */
export type LeftoverOptions = { allowPercent?: boolean };
// 공개 번호 (HS · HSK 코드, 품목보고번호, 바코드)는 긴 숫자로 보지 않는다
// 12/9 채채: 할랄 등 인증서 번호('인증번호 ID00410003010710423')도 공개 번호
const PUBLIC_NUMBER_CONTEXT = /(?:HSK?|HS\s?코드|세번|품목(?:제조)?보고번호|품목번호|바코드|GTIN|EAN|인증\s?번호|Certificate\s+No\.?|Cert\.?\s?No\.?)\s*[:：]?\s*(?:지금 값\s*[:：]\s*)?(?:ID|No\.?)?\s*[\d.\- ]{4,20}/gi;

export function find_leftovers(text: string, opt: LeftoverOptions = {}): Leftover[] {
  const out: Leftover[] = [];
  text = text.replace(PUBLIC_NUMBER_CONTEXT, '[공개 번호]');
  // 12/7: 라벨에서 받아 적은 '품목보고번호 | 떡볶이떡-20140487270112, 소스-202403737283'처럼 구성품 이름이 붙은 줄도 공개 번호
  text = text.replace(/(?:품목(?:제조)?보고번호|품목번호)[ \t]*[:：|][^\r\n]*/g, '[공개 번호]');
  text = text.replace(MASK_TOKEN, '[가림]');   // [금액1] 같은 가린 표시의 숫자는 흔적이 아님
  for (const r of LEFTOVER_RULES) if (!(r.percent && opt.allowPercent)) for (const m of text.matchAll(r.pattern)) out.push({ name: r.name, sample: m[0].slice(0, 40) });
  return out;
}

/** AI로 보내도 되는 칸 (품목 종류별). 여기 없는 칸은 값이 있어도 보내지 않는다 */
export type ItemType = 'food' | 'accessory';
export const AI_ALLOWED_FIELDS: Record<ItemType, readonly string[]> = {
  // 식품: 품명 · 식품유형 · 원재료 이름(순서) · 가공 형태 · 포장 형태. 함량 % · 제조원 · 단가 · 주소는 보내지 않음
  food: ['item_name', 'item_name_en', 'description', 'existing_classification', 'food_type', 'main_ingredients', 'processing', 'packaging_form', 'storage'],
  // 부속물품: 품명 · 재질 · 용도 · 형태 · 크기 · 인쇄 여부. 단가 · 가액 · 공급처 · 수량은 보내지 않음
  accessory: ['item_name', 'item_name_en', 'description', 'existing_classification', 'material', 'purpose', 'shape', 'size', 'printed', 'components'],
};

/** 칸 안의 객체 · 배열에 이런 이름의 하위 칸이 있으면 차단한다 (값이 비어 있으면 무시) */
const BLOCKED_KEYS = /배합|함량|비율|ratio|formula|단가|가격|금액|가액|price|cost|amount|value_usd|주소|address|addr|전화|연락|tel|phone|mobile|fax|e-?mail|담당|contact|manager|공급처|supplier|vendor|제조원|manufacturer|계좌|account|사업자|business_no/i;
const MAX_DEPTH = 4;

/** 객체 · 배열을 "경로: 값" 줄로 편다. 막힌 하위 칸 이름은 blocked에 모은다 */
function flatten(v: unknown, path: string, out: string[], blocked: string[], depth = 0): void {
  if (v == null || v === '') return;
  if (depth > MAX_DEPTH) { blocked.push(`${path} (너무 깊음)`); return; }
  if (Array.isArray(v)) { v.forEach((x, i) => flatten(x, `${path}[${i}]`, out, blocked, depth + 1)); return; }
  if (typeof v === 'object') {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (BLOCKED_KEYS.test(k) && x != null && x !== '') { blocked.push(`${path}.${k}`); continue; }
      flatten(x, `${path}.${k}`, out, blocked, depth + 1);
    }
    return;
  }
  out.push(`${path}: ${String(v)}`);
}

/**
 * 기존 분류 코드 검사. HS6(6자리) · HSK10(10자리)만 받는다. "1902.30" · "1902.30-9000" 처럼 점 · 하이픈 · 칸은 허용.
 * 문자열 하나, 문자열 배열, 또는 { hs6, hsk10 } 객체. isKnownCode를 주면 공식 코드표에 있는 코드만 통과.
 */
export function check_classification(v: unknown, isKnownCode?: (code: string) => boolean): { ok: true; text: string } | { ok: false; reason: string } {
  const codes: { kind: 'HS6' | 'HSK10'; code: string }[] = [];
  const bad: string[] = [];
  const take = (x: unknown, expect?: 'HS6' | 'HSK10') => {
    if (x == null || x === '') return;
    if (typeof x !== 'string' && typeof x !== 'number') { bad.push(JSON.stringify(x).slice(0, 30)); return; }
    const raw = String(x).trim();
    const d = raw.replace(/[.\-\s]/g, '');
    const kind = /^\d{6}$/.test(d) ? 'HS6' : /^\d{10}$/.test(d) ? 'HSK10' : null;
    if (!kind || (expect && kind !== expect) || /[^\d.\-\s]/.test(raw)) { bad.push(raw.slice(0, 30)); return; }
    if (isKnownCode && !isKnownCode(d)) { bad.push(`${raw} (코드표에 없음)`); return; }
    codes.push({ kind, code: d });
  };
  if (Array.isArray(v)) v.forEach((x) => take(x));
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (k === 'hs6') take(x, 'HS6'); else if (k === 'hsk10') take(x, 'HSK10');
      else if (x != null && x !== '') bad.push(`${k} 칸`);
    }
  } else take(v);
  if (bad.length) return { ok: false, reason: `기존 분류 코드에는 HS 6자리 · HSK 10자리 코드만 넣을 수 있습니다 (받지 않은 값: ${bad.join(', ')}).` };
  // HS6와 HSK10을 같이 주면 앞 6자리가 같아야 한다
  const h6 = codes.filter((c) => c.kind === 'HS6').map((c) => c.code);
  const h10 = codes.filter((c) => c.kind === 'HSK10').map((c) => c.code);
  if (h6.length && h10.length && h10.some((c) => !h6.includes(c.slice(0, 6)))) return { ok: false, reason: 'HS 6자리와 HSK 10자리의 앞 6자리가 서로 다릅니다.' };
  return { ok: true, text: codes.map((c) => `${c.kind} ${c.code}`).join(', ') };
}

export type AIInput = { item_type: ItemType; fields: Record<string, unknown> };
export type PrepareOptions = { isKnownCode?: (code: string) => boolean };
export type PrepareResult =
  | { ok: true; fields: Record<string, string>; removed: Record<string, number>; droppedFields: string[] }
  | { ok: false; reason: string; leftovers: Leftover[]; droppedFields: string[] };

/**
 * AI 호출 직전에 반드시 거치는 함수. ok가 false면 AI를 부르지 말고 reason을 사람에게 보여 준다.
 * 1) 허용 칸만 남김  2) 객체 · 배열은 펴서 하위 칸 이름 검사  3) 칸마다 sanitize  4) 남은 흔적 검사 → 하나라도 있으면 차단
 * existing_classification은 HS6 · HSK10 코드만 통과 (opt.isKnownCode로 코드표 확인 가능)
 */
export function prepare_for_ai(input: AIInput, opt: PrepareOptions = {}): PrepareResult {
  const allowed = AI_ALLOWED_FIELDS[input?.item_type];
  if (!allowed) return { ok: false, reason: `알 수 없는 품목 종류입니다: ${String(input?.item_type)}`, leftovers: [], droppedFields: [] };
  const droppedFields: string[] = [];
  const fields: Record<string, string> = {};
  const removed: Record<string, number> = {};
  const leftovers: Leftover[] = [];
  const reasons: string[] = [];
  for (const [k, v] of Object.entries(input.fields ?? {})) {
    if (!allowed.includes(k)) { droppedFields.push(k); continue; }
    if (v == null || v === '') continue;
    if (k === 'existing_classification') {
      const c = check_classification(v, opt.isKnownCode);
      if (c.ok) { if (c.text) fields[k] = c.text; } else reasons.push(c.reason);
      continue;
    }
    let raw: string;
    if (typeof v === 'object') {
      const lines: string[] = []; const blocked: string[] = [];
      flatten(v, k, lines, blocked);
      if (blocked.length) { leftovers.push(...blocked.map((b) => ({ name: `${k} · 보내면 안 되는 하위 칸`, sample: b }))); continue; }
      // 경로 표시는 하위 칸 이름만 남긴다: "main_ingredients[0]: 쌀떡" → "쌀떡", "attrs.color: 빨강" → "color: 빨강"
      const parts = lines.map((l) => {
        const i = l.indexOf(': '); const path = l.slice(0, i).replace(/\[\d+\]/g, ''); const val = l.slice(i + 2);
        const key = path.split('.').slice(1).join('.');
        return key ? `${key}: ${val}` : val;
      });
      raw = parts.every((x) => !x.includes(': ')) ? parts.join(', ') : parts.join('; ');
    } else raw = String(v);
    const s = sanitize(raw);
    for (const [n, c] of Object.entries(s.removed)) removed[n] = (removed[n] ?? 0) + c;
    for (const l of find_leftovers(s.text, { allowPercent: input.item_type === 'accessory' })) leftovers.push({ name: `${k} · ${l.name}`, sample: l.sample });
    fields[k] = s.text;
  }
  if (leftovers.length) reasons.unshift(`지우지 못한 민감정보가 남아 있어 AI로 보내지 않았습니다 (${[...new Set(leftovers.map((l) => l.name))].join(', ')}). 해당 내용을 지우고 다시 시도해 주세요.`);
  if (reasons.length) return { ok: false, reason: reasons.join(' '), leftovers, droppedFields };
  return { ok: true, fields, removed, droppedFields };
}

/** 이미 하나의 글로 만든 경우(메일 · PDF)에 쓰는 검사. 흔적이 있으면 오류를 던져 AI 호출을 막는다 */
export class UnsafeForAIError extends Error {
  leftovers: Leftover[];
  constructor(leftovers: Leftover[]) {
    super(`지우지 못한 민감정보가 남아 있어 AI로 보내지 않았습니다: ${[...new Set(leftovers.map((l) => `${l.name}(${l.sample})`))].join(', ')}`);
    this.leftovers = leftovers;
  }
}
export function assert_safe_for_ai(text: string, opt: LeftoverOptions = {}): string {
  const s = sanitize(text).text;
  const left = find_leftovers(s, opt);
  if (left.length) throw new UnsafeForAIError(left);
  return s;
}
