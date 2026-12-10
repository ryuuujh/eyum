// 사진에서 받아 적은 글의 '지어낸 낱말' 의심 찾기 (Claude, 12/7 채채 결정 1번)
// AI는 흐린 글자를 더 흔한 말로 바꿔 적는다 (예: 분말소스 → 분말스프, (주)가상떡공방 → (주)가상면식품).
// 이런 값은 [판독 불가] 표시가 없어 사람이 놓치기 쉬우므로, 이미 아는 값 · 정해진 목록과 코드로 맞춰 본다. AI를 부르지 않는다.
// 결과는 '확인 필요' 표시용이다. 틀렸다고 단정하지 않는다 (자료가 맞고 등록값이 옛 값일 수도 있음).

import { check_nutrition } from './nutrition_check';

/** 한국 식품 알레르기 표시 대상 (22종, 조개류는 굴 · 전복 · 홍합 따로 표기 포함) + 흔한 다른 이름 */
export const ALLERGENS = ['알류', '난류', '계란', '달걀', '메추리알', '우유', '메밀', '땅콩', '대두', '밀', '고등어', '게', '새우', '돼지고기',
  '복숭아', '토마토', '아황산류', '아황산염', '호두', '닭고기', '쇠고기', '소고기', '오징어', '조개류', '굴', '전복', '홍합', '잣'];

/** 원산지에 자주 나오는 나라 · 표기. 목록에 없으면 '확인 필요'로만 띄운다 */
export const ORIGINS = ['국산', '국내산', '한국', '대한민국', '외국산', '수입산', '미국', '중국', '베트남', '태국', '인도', '인도네시아', '호주',
  '캐나다', '브라질', '아르헨티나', '스페인', '이탈리아', '프랑스', '독일', '칠레', '페루', '뉴질랜드', '일본', '말레이시아', '필리핀', '미얀마',
  '러시아', '우크라이나', '튀르키예', '터키', '멕시코', '덴마크', '네덜란드', '벨기에', '영국', '노르웨이', '파키스탄', '스리랑카', '이집트',
  '남아공', '폴란드', '헝가리', '오스트리아', '스위스', '아일랜드', '대만', '몽골', '카자흐스탄', '우즈베키스탄', '에콰도르', '콜롬비아', '가나',
  '코트디부아르', '스웨덴', '핀란드', '포르투갈', '그리스', '이스라엘', '사우디아라비아', '이란', '방글라데시', '캄보디아', '라오스', '싱가포르'];

export type SuspectWord = {
  line: number; // 받아 적은 글의 몇째 줄(0부터)
  text: string; // 그 줄
  found: string; // 의심 조각
  expected?: string; // 비슷한 등록값
  reason: 'similar_known' | 'unknown_allergen' | 'unknown_origin' | 'unknown_cert' | 'nutrition_mismatch' | 'bad_barcode';
};

export type KnownWords = {
  /** 등록된 제품명(한글 · 영문), 구성품 이름, 제조원 · 판매원, 인증 이름 등 이 제품에서 정답을 아는 낱말.
   *  숫자만으로 된 값(품목보고번호 · 바코드, 8자리 이상)은 숫자끼리 따로 맞춰 본다 (12/9) */
  names: string[];
};

// 띄어쓰기 · 가운뎃점 · 하이픈은 받아 적을 때 흔히 달라지므로 비교에서 뺀다
const squash = (s: string) => s.replace(/[\s·\-‐-―]+/g, '').toLowerCase();

function lev(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = t;
    }
  }
  return d[b.length];
}

// 비교용으로 띄어쓰기 등을 뺀 글 + 각 글자가 원문 몇째 글자였는지
function squash_map(line: string): { s: string; at: number[] } {
  let out = ''; const at: number[] = [];
  for (let i = 0; i < line.length; i++) {
    if (/[\s·\-‐-―]/.test(line[i])) continue;
    out += line[i].toLowerCase(); at.push(i);
  }
  return { s: out, at };
}

/** 관리용 꼬리를 뺀 이름 ('떡볶이떡s' → '떡볶이떡'). 꼬리가 없으면 '' (squash한 글자를 받음) */
const code_base = (k: string) => /[가-힣][a-z0-9]{1,2}$/.test(k) ? k.replace(/[a-z0-9]{1,2}$/, '') : '';

// 등록값과 '비슷하지만 다른' 조각(원문 그대로): 길이 ±1 창에서 편집 거리 1 이상 · 길이의 40% 이하(3글자 이하는 1글자만)
function near_miss(line: string, name: string): string | null {
  const { s, at } = squash_map(line);
  const k = squash(name);
  if (k.length < 3 || s.includes(k)) return null;
  // 12/8 채채: 등록 이름 끝의 관리용 영문 · 숫자 꼬리('떡볶이떡-S' · '또떡파우더B')는 포장에 안 찍히는 경우가 많다 → 꼬리 뺀 이름이 그대로 있으면 의심 아님
  const base = code_base(k);
  if (base.length >= 3 && s.includes(base)) return null;
  const limit = k.length <= 3 ? 1 : Math.max(1, Math.floor(k.length * 0.4));
  let best: { d: number; i: number; len: number } | null = null;
  for (let len = Math.max(2, k.length - 1); len <= k.length + 1; len++) {
    for (let i = 0; i + len <= s.length; i++) {
      const w = s.slice(i, i + len);
      // 첫 글자나 끝 글자 중 하나는 같아야 한다 (아무 데나 걸리는 것 방지)
      if (w[0] !== k[0] && w.at(-1) !== k.at(-1)) continue;
      const d = lev(w, k);
      if (d >= 1 && d <= limit && (!best || d < best.d)) best = { d, i, len };
    }
  }
  return best ? line.slice(at[best.i], at[best.i + best.len - 1] + 1) : null;
}

/** 식품 포장에 흔히 나오는 인증 · 표시 이름. 등록된 인증(names)과 이 목록에 없는 '○○ 인증'은 확인 필요로 띄운다 */
export const CERTS = ['할랄', 'halal', 'HACCP', '해썹', '안전관리인증', '식품안전관리인증', '유기농', '유기가공식품', '무농약', '비건', 'vegan',
  '코셔', 'kosher', '전통식품', '친환경', 'GAP', '농산물우수관리', '이력추적', '가공식품KS', 'KS', 'ISO', 'FSSC', '어린이기호식품'];

/** 받아 적은 글의 판독 불가 표시를 한 모양으로 맞춘다 (12/9 스스로 점검): '[판독불가]' · '【판독 불가】' · '[ 판독 불가 : 글자 ]'처럼
 *  조금 다르게 적히면 표시로 못 알아봐 두 번 읽기 비교 · 강조 · 칸 값에서 빼기를 모두 지나친다 */
export const normalize_unclear = (text: string) => text.replace(/[[【〔［]\s*판독\s*불가\s*(?:[:：]\s*([^\]】〕］\r\n]*))?[\]】〕］]/g, (_, seen?: string) => seen?.trim() ? `[판독 불가: ${seen.trim()}]` : '[판독 불가]');

/** [판독 불가] · [판독 불가](보이는 글자: 쌀(국?)) 를 통째로 지운다. 보이는 글자 안 괄호가 겹쳐도 짝을 맞춰 끝까지 지운다 */
export function strip_unclear(text: string, fill = ''): string {
  let out = ''; let i = 0;
  const mark = '[판독 불가]'; const hint = '(보이는 글자:';
  while (i < text.length) {
    if (!text.startsWith(mark, i)) { out += text[i++]; continue; }
    i += mark.length;
    if (text.startsWith(hint, i)) {
      let depth = 0;
      for (; i < text.length; i++) {
        if (text[i] === '(') depth++;
        else if (text[i] === ')' && --depth === 0) { i++; break; }
        else if (text[i] === '\n') break;
      }
    }
    out += fill;
  }
  // 사람이 [판독 불가]만 지우고 고치다 남긴 '(보이는 글자: …)'도 칸 값으로 넘어가지 않게 지운다 (12/8)
  return out.replace(/\(보이는 글자:[^()\n]*(?:\([^()\n]*\)[^()\n]*)*\)/g, '');
}

// 규격 조각: 용량(100g) · 인분 · 개수 · 묶음 수. 12/9 PR #46 6차: 인분 · 개입 · 팩 수, 7차: '100g × 2' ⇄ '100g × 3' 묶음 수,
// 8차: '100gx2'처럼 붙여 쓴 x, '2x100g'처럼 앞에 쓴 묶음 수, 봉 · ea · pcs · pack도 규격으로 본다. 적는 순서 · 기호(× x *)가 달라도 같은 규격이면 같게
// 10차: 묶음 수는 적는 말이 달라도 같은 것으로 본다 ('2팩' = '2 packs' = '× 2' = '2개입' = 'pack of 2'). '3 packs' ⇄ '2팩', '3팩' ⇄ '× 2'가 다른 규격으로 안 잡히던 것.
//       인분은 묶음 수와 다른 종류로 둔다 ('2인분 3팩'). 용량은 g · mL로 맞춘다 ('1kg' = '1000g')
// 11차: 영문 x로 적은 묶음 수('떡볶이 x3', '3x')가 용량 뒤에 붙었을 때만 읽혀 '100g'가 없는 제목에서는 빠졌다. 곱하기 표기를 한곳에 모은다:
//       × ✕ ✖ ⨯ * 와 영문 x(전각 Ｘ는 NFKC로, 키릴 х도) — 영문 x는 낱말 속 글자('Mix 3', 'Box 3')가 아닐 때만.
//       '×3EA'처럼 곱하기 뒤 숫자에 단위가 붙은 것, 'set of 3', '3개들이', '3P', 수를 말로 적은 것('세 팩', 'Twin Pack')도 묶음 수로 읽는다
const SERVING_UNIT = '인분|인용';
const BUNDLE_UNIT = '개들이|개입|봉지|봉|팩|입|개|매|(?:포|캔|병|컵)(?![가-힣])|세트|번들|박스|묶음|(?:ea|pcs|pc|p|packs?|pks?|pkts?|bags?|pouch(?:es)?|sachets?|pieces?|units?|ct|count|sets?|bundles?|box(?:es)?|cans?|bottles?|cups?)\\b';
const COUNT_UNIT = `${SERVING_UNIT}|-?\\s*(?:${BUNDLE_UNIT})`;
const MASS = '(?:kg|g|ml|l)';
const TIMES = '[×✕✖⨯*xх]';
/** 곱하기 표시. 영문 x는 숫자 · 용량 바로 뒤이거나 앞 글자가 영문이 아닐 때만 ('100gx2', '떡볶이 x3'. 'Mix 3'은 아님) */
const TIMES_BEFORE = `(?:[×✕✖⨯*]|(?<=\\d\\s*${MASS}?\\s*)[xх]|(?<![a-zа-я])[xх])`;
const KO_NUMBER: Record<string, number> = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6 };
const EN_NUMBER: Record<string, number> = { single: 1, twin: 2, double: 2, two: 2, triple: 3, three: 3, quad: 4, four: 4, five: 5, six: 6 };
const KO_COUNT = `(?<![가-힣])(?:${Object.keys(KO_NUMBER).join('|')})\\s*(?:개들이|개입|봉지|봉|팩|개|묶음|세트|번들|박스|병|캔|컵)(?![가-힣])`;
const EN_COUNT = `\\b(?:${Object.keys(EN_NUMBER).join('|')})[\\s-]*(?:packs?|pks?|sets?|bundles?)\\b`;
const SPEC = new RegExp([
  `\\d+\\s*${TIMES}\\s*(?=\\d+(?:[.,]\\d+)?\\s*${MASS})`,                                   // 2x100g의 '2x'
  `\\d+(?:[.,]\\d+)?\\s*(?:${MASS}(?:\\b|(?=\\s*[xх]\\s*\\d))|${COUNT_UNIT})`,              // 100g · 2팩 · 2인분
  `${TIMES_BEFORE}\\s*(?!\\d+(?:[.,]\\d+)?\\s*${MASS}(?![a-z]))\\d+(?:\\s*-?\\s*(?:${BUNDLE_UNIT}))?`,   // 12/10 PR #50 6차 스스로 점검: '3팩 × 300g'의 '× 300'을 묶음 수로 읽었다 → 곱하기 뒤가 용량이면 용량으로                                // ×3 · x3 · ×3EA
  `\\d+\\s*${TIMES}(?![a-zа-я\\d]|\\s*\\d)`,                                                 // 3x (뒤에 숫자 · 영문이 없을 때)
  `\\b(?:packs?|sets?|bundles?|box(?:es)?|cases?)\\s*of\\s*\\d+`,                            // pack of 3 · set of 3
  KO_COUNT, EN_COUNT,
].join('|'), 'gi');
const spec_part = (raw: string): string => {
  const x = raw.replace(/\s/g, '').replace(',', '.').toLowerCase();
  const word = new RegExp(`^(${Object.keys(KO_NUMBER).join('|')})`).exec(x)?.[1] ?? new RegExp(`^(${Object.keys(EN_NUMBER).join('|')})`).exec(x)?.[1];
  if (word) return `×${KO_NUMBER[word] ?? EN_NUMBER[word]}`;
  const bundle = new RegExp(`^${TIMES}(\\d+)`).exec(x) ?? new RegExp(`^(\\d+)${TIMES}$`).exec(x) ?? /^(?:packs?|sets?|bundles?|box(?:es)?|cases?)of(\d+)$/.exec(x);
  if (bundle) return `×${Number(bundle[1])}`;
  const mass = /^(\d+(?:\.\d+)?)(kg|g|ml|l)$/.exec(x);
  if (mass) return `${Number(mass[1]) * (mass[2] === 'kg' || mass[2] === 'l' ? 1000 : 1)}${mass[2] === 'kg' || mass[2] === 'g' ? 'g' : 'ml'}`;
  const serving = new RegExp(`^(\\d+(?:\\.\\d+)?)(?:${SERVING_UNIT})$`).exec(x);
  if (serving) return `${Number(serving[1])}인분`;
  const count = /^(\d+(?:\.\d+)?)/.exec(x);
  return count ? `×${Number(count[1])}` : x;
};
/** 전각 글자(Ｘ３ · ㎏)를 보통 글자로 맞추고 천 단위 쉼표를 지운 글 */
// 12/9 스스로 점검: 표기를 하나씩 더하는 대신, 규격을 읽기 전에 흔한 다른 적기를 한 모양으로 맞춘다
//  '트리플 팩' → 3팩, 'pack of three' → pack of 3, '2+1' · '2팩+1팩' → ×3(행사 묶음), '3 per pack' → 3 pcs, '3 개 입' → 3개입, ╳ → ×
const KO_LOAN: Record<string, number> = { 싱글: 1, 트윈: 2, 더블: 2, 듀오: 2, 트리플: 3, 트리오: 3, 쿼드: 4 };
const spec_text = (v: string) => v.normalize('NFKC').replace(/(\d),(?=\d{3}(?!\d))/g, '$1')
  .replace(/[╳✗✘]/g, '×')
  // 12/10 PR #50 6차(정현님): '200그램'을 용량으로 읽지 못했다 → 한글 단위를 g · kg · mL · L로
  .replace(/(\d)\s*킬로\s*그램/g, '$1kg').replace(/(\d)\s*그램/g, '$1g').replace(/(\d)\s*밀리\s*리터/g, '$1ml').replace(/(\d)\s*리터/g, '$1l')
  .replace(new RegExp(`(${Object.keys(KO_LOAN).join('|')})(?=\\s*(?:팩|세트|번들|기획|구성|묶음|$))\\s*(?:팩|세트|번들|묶음)?`, 'g'), (_, w: string) => `${KO_LOAN[w]}팩`)
  .replace(new RegExp(`\\b(packs?|sets?|bundles?|box(?:es)?|cases?)\\s*of\\s*(${Object.keys(EN_NUMBER).join('|')})\\b`, 'gi'), (_, u: string, w: string) => `${u} of ${EN_NUMBER[w.toLowerCase()]}`)
  .replace(/(\d+)\s*per\s*(?:packs?|box(?:es)?|sets?|bundles?|cases?)\b/gi, '$1 pcs')
  .replace(/(\d)\s*개\s+입(?![가-힣])/g, '$1개입')
  .replace(/(?<![\d.])(\d{1,2})(?:\s*(?:팩|개|입|봉|ea|pcs|p)(?![a-z가-힣]))?\s*\+\s*(\d{1,2})(?![\d.]|\s*(?:g|kg|ml|l|%)\b)(?:\s*(?:팩|개|입|봉|ea|pcs|p)(?![a-z가-힣]))?/gi, (_, x: string, y: string) => `×${Number(x) + Number(y)}`);
const spec_of = (v: string) => (spec_text(v).match(SPEC) ?? []).map(spec_part).sort().join('|');
const flavor_of = (v: string) => (v.match(/[가-힣]{1,3}\s*맛/g) ?? []).map((x) => x.replace(/\s/g, '')).join('|');
const core_of = (v: string) => spec_text(v).replace(SPEC, '').replace(/[\s\-‐-―_·.()[\]×✕✖⨯x*\d]+/gi, '').toLowerCase();

// 묶음 · 행사를 뜻하는 말은 이름 몸통이 아니다 ('가상 떡볶이 3팩 기획' · '3개 묶음' · '세트 (3개)' · 'Family Pack'도 '가상 떡볶이'의 다른 규격으로 견준다)
const PACK_WORD = /기획(?:전|세트|상품)?|세트|묶음|번들|패키지|증정|행사|특가|한정|구성|선물|\b(?:family|value|multi|mega|bonus|promo(?:tion)?|packs?|bundles?|sets?|gift|special|edition)\b/gi;
export const name_base = (v: string) => spec_text(v).replace(/[가-힣]{1,3}\s*맛/g, '').replace(SPEC, ' ').replace(PACK_WORD, ' ').replace(/[\s\-‐-―_·.,/+()[\]×✕✖⨯x*\d]+/gi, '').toLowerCase();
/** 규격(100g · 3팩 · 2인분)이나 맛이 적힌 글인가 — 제품 이름을 모르는 단계에서 '제목처럼 보이는 줄'을 고를 때 쓴다 */
export const has_variant_mark = (v: string) => !!spec_of(v) || !!flavor_of(v);
/** 글에 적힌 묶음 수들 ('3팩' · 'x3' · '세 팩' → ['×3']) */
export const bundle_counts = (v: string) => spec_of(v).split('|').filter((x) => x.startsWith('×'));
/** 글에 적힌 용량들 ('100g × 3팩' → [100], g · mL 숫자만) */
export const sizes_in = (v: string) => spec_of(v).split('|').filter((x) => /^[\d.]+(?:g|ml)$/.test(x)).map((x) => parseFloat(x));
/** 글에 적힌 용량을 단위까지 ('100g × 3팩' → ['100g'], '100mL' → ['100ml']) */
export const size_marks = (v: string) => spec_of(v).split('|').filter((x) => /^[\d.]+(?:g|ml)$/.test(x));
/** 글에 적힌 묶음 수 표기 그대로 ('100g × 3팩' → ['× 3팩']) */
export const bundle_texts = (v: string) => (spec_text(v).match(SPEC) ?? []).filter((x) => spec_part(x).startsWith('×')).map((x) => x.trim());
/** 글에 적힌 맛들 ('순한맛') */
export const flavors_in = (v: string) => flavor_of(v).split('|').filter(Boolean);
/** 규격 · 맛만 적힌 줄인가 ('100g 3팩' · '순한맛') — 이름 줄 바로 아래에 규격을 따로 적은 제목을 이어 읽을 때 쓴다 */
export const spec_only = (v: string) => has_variant_mark(v) && !name_base(v);
/** 규격 · 맛을 뺀 이름 몸통이 같은가 */
export const same_name_base = (line: string, mine: string) => !!name_base(mine) && name_base(line) === name_base(mine);
/** 이름은 같은데 규격(용량 · 묶음 수 · 인분)이나 맛이 서로 어긋나는 줄인가 (8차: [판독 불가]가 몰려 빼는 사진 조각에서 '다른 제품 이름' 줄을 찾을 때).
 *  9차: 같은 종류의 규격이 둘 다 적혀 있고 다를 때만 어긋난다고 본다. 한쪽에만 있는 규격('110g' ⇄ '110g × 16팩' 포장 단위)은 같은 제품일 수 있다 */
export function other_variant_name(line: string, mine: string): boolean {
  if (!same_name_base(line, mine)) return false;
  const kind = (x: string) => x.startsWith('×') ? '×' : /(?:g|ml)$/.test(x) ? '용량' : x.replace(/^[\d.]+/, '');
  const parts = (v: string) => { const m = new Map<string, string[]>(); for (const x of spec_of(v).split('|').filter(Boolean)) m.set(kind(x), [...(m.get(kind(x)) ?? []), x]); return m; };
  const a = parts(line), b = parts(mine);
  // 한쪽 규격이 다른 쪽에 다 들어 있으면 같은 제품일 수 있다 ('200g (100g × 2)' ⇄ '100g × 2', '100g × 2 × 16' ⇄ '100g × 2': 포장 단위가 더 적힌 것).
  // 10차: 서로 다른 값이 양쪽에 하나씩이라도 있으면 어긋난 것 ('10개입 3팩' ⇄ '10개입 2팩'은 10이 겹쳐도 다른 제품)
  const within = (x: string[], y: string[]) => { const left = [...y]; return x.every((v) => { const k = left.indexOf(v); if (k < 0) return false; left.splice(k, 1); return true; }); };
  const apart = (x: string[], y: string[]) => x.length > 0 && y.length > 0 && !within(x, y) && !within(y, x);
  for (const k of new Set([...a.keys(), ...b.keys()])) if (apart(a.get(k) ?? [], b.get(k) ?? [])) return true;
  return !!flavor_of(line) && !!flavor_of(mine) && flavor_of(line) !== flavor_of(mine);
}

/** 사진에서 받아 적은 제품명이 등록된 이름을 잘못 읽은 것처럼 보이는지 (12/9: 컵또떡 → 컵떡 · 컵떡떡).
 *  규격 숫자 · 단위가 둘 다 있는데 다르면(1.5g ⇄ 15g) 다른 제품으로 본다. 맞으면 '같은 제품 · 이름 확인'으로 쓴다 */
// 12/9 채채 결정: 사진 자료에 제품 이름이 하나뿐이면 등록 이름과 두 글자까지 달라도(컵또떡 → 컵떡볶이) 같은 제품 · 이름 확인 경고로 본다.
//  끝의 '이'는 있어도 없어도 같게 본다(컵떡볶이 = 컵떡볶). 등록 이름 몸통이 3글자 이상일 때만, 규격 · 맛이 다르면 그대로 다른 제품
export function similar_name(found: string, mine: string, opts: { photo?: boolean } = {}): boolean {
  const a_spec = spec_of(found), b_spec = spec_of(mine);
  if (a_spec && b_spec && a_spec !== b_spec) return false;
  // 맛이 다르면(매운맛 ⇄ 순한맛) 다른 제품 (12/2 리뷰 규칙과 같게)
  if (flavor_of(found) !== flavor_of(mine)) return false;
  const core = core_of;
  const a = core(found), b = core(mine);
  if (!a || !b) return false;
  if (a === b) return true;
  if (opts.photo && b.length >= 3 && /[가-힣]/.test(b)) {
    const trims = (v: string) => [v, ...(v.length > 2 && v.endsWith('이') ? [v.slice(0, -1)] : [])];
    const d2 = Math.min(...trims(a).flatMap((x) => trims(b).map((y) => lev(x, y))));
    if (d2 <= 2 && Math.abs(a.length - b.length) <= 2 && a[0] === b[0]) return true;
  }
  if (b.length < 3 && !/^[가-힣]{2}$/.test(b)) return false;
  const d = /^[가-힣]{2}$/.test(b) ? lev(jamo(a), jamo(b)) : lev(a, b);
  const limit = /^[가-힣]{2}$/.test(b) ? 2 : b.length <= 4 ? 1 : Math.floor(b.length * 0.34);
  return d >= 1 && d <= limit && Math.abs(a.length - b.length) <= 1 && (a[0] === b[0] || a[a.length - 1] === b[b.length - 1]);
}

/** 13자리 바코드(EAN-13 · GTIN-13) 끝자리 검증 숫자 */
export function ean13_ok(digits: string): boolean {
  if (!/^\d{13}$/.test(digits)) return false;
  const sum = [...digits.slice(0, 12)].reduce((t, d, i) => t + Number(d) * (i % 2 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === Number(digits[12]);
}

// 한글 한 글자를 자모로 펼친다 (혜윰 → ㅎㅖㅇㅠㅁ). 두 글자 이름은 글자 단위로는 1자만 달라도 '다른 말'이라 자모로 본다
function jamo(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.charCodeAt(0) - 0xac00;
    if (c < 0 || c > 11171) { out += ch; continue; }
    out += String.fromCharCode(0x1100 + Math.floor(c / 588), 0x1161 + Math.floor((c % 588) / 28)) + (c % 28 ? String.fromCharCode(0x11a7 + (c % 28)) : '');
  }
  return out;
}

// 12/9 채채: 표시사항 칸 이름은 알레르기 이름으로 잡지 않는다 (실제 전개도: '소비기한' · '원재료명'이 모르는 알레르기로 뜸)
const LABEL_WORDS = new Set(['소비기한', '원재료명', '원재료', '식품유형', '내용량', '품목보고번호', '보관방법', '제품명', '영양정보', '알레르기', '알러지', '함유', '포함']);
// 12/9 채채: 등록 이름을 줄인 흔한 식품 낱말은 잘못 읽은 이름으로 잡지 않는다 (떡볶이 ≈ 떡볶이떡)
const GENERIC_WORDS = new Set(['떡볶이', '떡', '파우더', '소스', '분말']);

export function find_suspect_words(text: string, known: KnownWords): SuspectWord[] {
  const out: SuspectWord[] = [];
  const is_number = (n: string) => /^[\d\s-]+$/.test(n) && n.replace(/\D/g, '').length >= 8;
  const names = [...new Set(known.names.map((n) => n.trim()).filter((n) => squash(n).length >= 3 && !is_number(n)))];
  const numbers = [...new Set(known.names.filter(is_number).map((n) => n.replace(/\D/g, '')))];
  // 두 글자 한글 이름(예: 혜윰)은 따로: 앞뒤가 한글이 아닌 두 글자 낱말과 자모 1~2개 차이면 의심 (혜움 · 해움은 잡고 혜택은 안 잡음)
  const short_names = [...new Set(known.names.map((n) => n.trim()).filter((n) => /^[가-힣]{2}$/.test(n)))];
  const lines = text.split(/\r?\n/);
  lines.forEach((raw, line) => {
    if (!raw.trim()) return;
    // [판독 불가]가 붙은 자리는 이미 사람이 보게 되므로 제외
    const plain = strip_unclear(raw, ' ');
    for (const name of names) {
      // 같은 줄에 등록값이 그대로 있으면(다른 낱말과 붙어 비슷해 보이는 경우) 건너뜀
      // 쌍점 · 세로줄 · 쉼표로 나뉜 칸마다 본다 ('분말소스: 치즈분말'이 '분말소스 치즈맛'과 비슷해 보이는 것 방지)
      const found = plain.split(/[:：|,，]/).map((part) => near_miss(part, name)).find(Boolean) ?? null;
      // 같은 줄의 다른 등록 이름(꼬리 뺀 이름 포함, 예: '또떡파우더')의 일부면 의심 아님
      if (found && !GENERIC_WORDS.has(squash(found)) && !names.some((other) => [squash(other), code_base(squash(other))]
        .some((x) => x.length >= 2 && squash(plain).includes(x) && x.includes(squash(found))))) {
        out.push({ line, text: raw, found, expected: name, reason: 'similar_known' });
      }
    }
    for (const name of short_names) {
      for (const m of plain.matchAll(/(?<![가-힣])[가-힣]{2}(?![가-힣])/g)) {
        const d = m[0] === name ? 0 : lev(jamo(m[0]), jamo(name));
        if (d >= 1 && d <= 2 && !short_names.includes(m[0])) out.push({ line, text: raw, found: m[0], expected: name, reason: 'similar_known' });
      }
    }
    // 긴 숫자(띄어 쓴 바코드 '8 809990 915316' 포함): 등록된 번호와 1~3자리만 다르면 · 13자리 바코드 끝자리 검증이 안 맞으면 (12/9)
    for (const m of plain.matchAll(/(?<!\d)(?<!\d[.,])\d(?:\d|[ -](?=\d)){7,19}(?!\d)(?![.,]\d)/g)) {
      const digits = m[0].replace(/\D/g, '');
      if (numbers.includes(digits)) continue;
      const near = numbers.find((k) => Math.abs(k.length - digits.length) <= 2 && lev(k, digits) <= 3);
      if (near) { out.push({ line, text: raw, found: m[0], expected: near, reason: 'similar_known' }); continue; }
      if (digits.length === 13 && !/품목\s*보고|보고\s*번호/.test(plain) && !ean13_ok(digits)) out.push({ line, text: raw, found: m[0], expected: '끝자리 검증 안 맞음', reason: 'bad_barcode' });
    }
    // 알레르기 줄: "대두, 밀 함유" · "알레르기: 우유, 새우" 처럼 짧은 나열만 본다
    const body = plain.replace(/^\s*(?:알레르기|알러지)\s*(?:유발\s*)?(?:물질|성분)?\s*(?:표시)?\s*(?:사항)?\s*[:：|]?/, '');
    const allergy = body.match(/^\s*([가-힣 ,·、/]+?)\s*(?:함유|포함)?\s*(?:\||$)/);
    if (allergy && /알레르기|알러지|함유/.test(plain) && allergy[1].length <= 40) {
      for (const token of allergy[1].split(/[,·、/]|\s및\s/).map((t) => t.replace(/함유|포함|\s/g, '')).filter(Boolean)) {
        if (token.length <= 6 && !ALLERGENS.includes(token) && !LABEL_WORDS.has(token)) out.push({ line, text: raw, found: token, reason: 'unknown_allergen' });
      }
    }
    // 인증: '○○ 인증' · [마크: ○○] 가 등록된 인증 · 흔한 인증 목록에 없으면 (예: 할랄 인증 → '품질 인증'으로 바꿔 적음)
    const cert_words = [...plain.matchAll(/([가-힣A-Za-z]{1,10})[ \t]*인증/g)].map((m) => m[1]).filter((w) => !/^(안전관리|식품안전관리)$/.test(w));
    const known_certs = [...CERTS, ...names].map((c) => squash(c).replace(/인증$/, ''));
    for (const w of cert_words) {
      const k = squash(w).replace(/인증$/, '');
      if (k && !known_certs.some((c) => c && (c === k || k.includes(c) || c.includes(k)))) out.push({ line, text: raw, found: w, reason: 'unknown_cert' });
    }
    // 원산지: (중국산), (연육: 베트남산), (국산) — 괄호 안 '○○산'
    for (const m of plain.matchAll(/\(([^()]*)\)/g)) {
      for (const o of m[1].matchAll(/([가-힣]{1,8})산(?![가-힣])/g)) {
        const name = o[1] === '국' ? '국산' : o[1] === '국내' ? '국내산' : o[1];
        if (!ORIGINS.includes(name) && !ORIGINS.includes(`${o[1]}산`)) out.push({ line, text: raw, found: `${o[1]}산`, reason: 'unknown_origin' });
      }
    }
  });
  // 영양정보 숫자 앞뒤 맞춤 (값과 % · 열량 계산 · 당류 ≤ 탄수화물)
  for (const n of check_nutrition(text)) out.push({ ...n, reason: 'nutrition_mismatch' });
  // 같은 줄 · 같은 조각 중복 제거
  return out.filter((x, i) => out.findIndex((y) => y.line === x.line && y.found === x.found) === i);
}
