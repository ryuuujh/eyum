// 12/10 채채: "제품 저장에 오류가 많다. 다른 경우의 수까지 확인" — 리뷰 때마다 한 군데씩(영양값 · 사진 제목) 막았지만,
// 그 밖의 칸은 AI가 '이 칸의 값'이라고 답하면 근거를 따로 보지 않고 미리 체크해서 같은 종류의 오류가 계속 나올 자리였다
// (다른 구성품 구역의 교차접촉 · 원재료, 구성품 구역의 소비기한이 완제품에, 자료에 없는 글자 · 숫자, 총중량을 순중량 칸에).
// → 영양값이 아닌 칸도 모두 '자료의 어느 줄에서 나온 값인지'를 코드로 다시 찾는다. 찾지 못하거나 다른 자리의 값이면 미리 체크하지 않는다 (사람이 보고 체크하면 들어간다).
//   ① 근거 문장(없으면 값 글자)이 자료에 있어야 한다 ② 값의 숫자 · 글자가 그 근거에 있어야 한다
//   ③ 그 줄이 다른 구성품 구역(구성품 칸일 때) · 다른 제품 이름 아래가 아니어야 한다
//      (완제품 칸은 구성품 제목 아래에 적혀도 막지 않는다 — 사진 조각처럼 '구성품: 조랭이떡' 아래에 소비기한이 이어 적히는 자료가 정상이라고 정현님이 대조 자료로 정함. 완제품 표시 영양정보만 source_numbers가 막는다) ④ 순중량 ⇄ 총중량처럼 헷갈리는 이름표 ⑤ 바코드 끝자리 검증
import type { Change } from './change';
import { section_tools } from './source_numbers';
import { strip_unclear } from './word_check';

const norm = (v: string) => v.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
const squeeze = (v: string) => v.replace(/\s+/g, '').toLowerCase();
const field_of = (c: Change) => c.key.split(':')[2] ?? '';
// 서버가 가린 자리([주소1] · [금액2])는 근거 문장 안에서 건너뛴다
const MASK = /\[[가-힣A-Za-z]{1,6}\s?\d{1,3}\]/g;

// 영양값은 source_numbers가 본다. 아래 칸은 AI가 풀어 쓰거나(영문 문구) 서버가 만든 값이라 글자 그대로 견주지 않는다
const SKIP = (c: Change) => /:nutrition(?:\.|_source$)|:label_nutrition$|:additional_nutrition\./.test(c.key) || !!c.extra_nutrient || !!c.restored || /^자료 원문/.test(c.evidence ?? '');
// 자료의 글자 그대로 들어가야 하는 칸 (이름 · 번호 · 원재료 · 문구)
const LITERAL = new Set(['manufacturer_name', 'food_type_kr', 'cross_contact', 'ingredients', 'packaging', 'report_no', 'gtin']);
// 숫자를 견주지 않는 칸 (뜻으로 고르는 값 · 풀어 쓴 문구)
const NO_NUMBER = new Set(['cooking_en', 'caution_en', 'name_ko', 'name_en', 'storage_text', 'storage_condition', 'date_type', 'halal', 'animal_ingredient', 'steamed', 'finished_country', 'ingredients', 'cross_contact', 'packaging', 'manufacturer_name', 'food_type_kr']);
const NET = /순\s*중량|내용량|n\.?\s*w(?![a-z])|net/i;
const GROSS = /총\s*중량|포함\s*중량|g\.?\s*w(?![a-z])|gross/i;
const RIVAL: Record<string, [RegExp, RegExp, string]> = {
  ctn_net_kg: [NET, GROSS, '총중량'], net_content_value: [NET, GROSS, '총중량'],
  ctn_gross_kg: [GROSS, NET, '순중량'], unit_gross_g: [GROSS, NET, '순중량 · 내용량'],
};

const numbers_in = (v: string) => (v.normalize('NFKC').replace(/(\d),(?=\d{3}(?!\d))/g, '$1').match(/\d+(?:\.\d+)?/g) ?? []);
/** 바코드(GTIN-8 · 12 · 13 · 14) 끝자리 검증 */
export function gtin_ok(digits: string): boolean {
  if (![8, 12, 13, 14].includes(digits.length) || /\D/.test(digits)) return false;
  const body = digits.slice(0, -1).split('').reverse();
  const sum = body.reduce((a, d, i) => a + Number(d) * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === Number(digits.at(-1));
}

const NEG = /없|아님|아니|불검출|미사용|무첨가|해당\s*없|미해당|\bnot?\b|\bnone\b|\bfree\b|without|✕|[x×]\s*$/i;
/** 뜻으로 고르는 칸: (값, 근거 글) → 근거가 그 값을 뜻하는가 */
const MEANING: Record<string, (value: string, text: string) => boolean> = {
  storage_condition: (v, raw) => {
    // '개봉 후 냉장 보관'은 뜯은 뒤의 조건이라 보관 조건이 아니다
    const t = raw.replace(/개봉\s*(?:후|한\s*뒤)[^.,\n/]*|after\s*opening[^.,\n/]*/gi, ' ');
    const has = { 상온: /상온|실온|room\s*temp|ambient|서늘|직사광선/i.test(t), 냉장: /냉장|chill|refrigerat|keep\s*cool|0\s*[~\-–]\s*10\s*[°℃]/i.test(t), 냉동: /냉동|frozen|freez|[-−–]\s*18\s*[°℃]/i.test(t) } as Record<string, boolean>;
    return !!has[v] && Object.entries(has).every(([k, on]) => k === v || !on);
  },
  date_type: (v, t) => {
    const use = /소비\s*기한|use\s*by|expir/i.test(t), best = /품질\s*유지\s*기한|best\s*before|best\s*by/i.test(t);
    return v === '소비기한' ? use && !best : v === '품질유지기한' ? best && !use : true;
  },
  finished_country: (v, t) => {
    // 원재료 줄의 원산지('쌀(국산)')는 완제품 제조국이 아니다
    if (/원재료|원료|ingredient/i.test(t) && !/제조국|made\s*in|product\s*of|country\s*of\s*origin/i.test(t)) return false;
    if (/^(?:대한민국|한국)$/.test(v)) return /대한민국|한국|국내\s*(?:제조|생산)|국산|korea/i.test(t);
    return squeeze(t).includes(squeeze(v));
  },
  halal: (v, t) => /할랄|halal/i.test(t) && (v === '없음') === NEG.test(t),
  animal_ingredient: (v, t) => (v === '없음' ? NEG.test(t) || /식물성|비건|vegan|plant[\s-]*based/i.test(t) : v === '있음' ? !NEG.test(t) : true),
  steamed: (v, t) => /증숙|찐|쪄|steam/i.test(t) && (v === '아니오') === NEG.test(t),
};

export const GROUND_HOLD = {
  missing: '자료에서 이 값의 근거를 찾지 못함. 자료를 보고 맞으면 체크',
  number: (n: string) => `값의 숫자 ${n}이(가) 근거 문장에 없음. 자료를 보고 맞으면 체크`,
  text: (t: string) => `'${t}'이(가) 자료에 없는 글자. 자료를 보고 맞으면 체크`,
  other_component: '다른 구성품 구역에 적힌 값. 이 구성품의 값이 맞으면 체크',
  other_product: (name: string) => `다른 제목(${name}) 아래에 적힌 값. 이 제품의 값이 맞으면 체크`,
  rival: (label: string) => `자료의 ${label} 줄에 적힌 값. 칸이 맞는지 확인하고 체크`,
  meaning: '근거 문장이 이 값을 뜻하는지 알 수 없음. 자료를 보고 맞으면 체크',
  gtin: '바코드 끝자리 검증이 맞지 않음. 자료를 보고 확인',
};

/**
 * 자료에서 읽은 값(영양값 제외) 가운데 자료에서 근거 자리를 찾지 못했거나 다른 자리(다른 구성품 구역 · 다른 제품)의 값에 보류 이유(hold)를 붙인다.
 * sources: 읽은 글 (사진이면 [판독 불가] 표시를 다르게 지운 글도 같이)
 */
export function hold_ungrounded(changes: Change[], sources: string[], opts: { components?: (string | null | undefined)[]; products?: (string | null | undefined)[] } = {}): Change[] {
  const texts = [...new Set(sources.flatMap((s) => [s, strip_unclear(s, ' '), strip_unclear(s, '')]))].filter((t) => t.trim());
  if (!texts.length) return changes;
  const lines = texts[0].split(/\r?\n/);
  const tools = section_tools(lines, opts.components ?? [], opts.products ?? []);
  // 줄을 이어 붙인 글에서 찾고, 찾은 자리를 줄 번호로 되돌린다 (근거가 두 줄에 걸쳐도 찾는다)
  const index = (text: string) => {
    const ls = text.split(/\r?\n/); let flat = ''; const at: number[] = [];
    ls.forEach((l, i) => { const n = norm(l); flat += n; for (let k = 0; k < n.length; k++) at.push(i); });
    return { flat, at, ls };
  };
  const maps = texts.map(index);
  /** 글 조각이 자료에 나오는 자리들 (첫 줄 ~ 끝 줄). 첫 번째 글(구역을 보는 글)에서 찾은 것만 줄 번호가 뜻이 있다 */
  const find = (piece: string): { from: number; to: number; main: boolean }[] => {
    const parts = piece.split(MASK).map(norm).filter((p) => p.length >= 2);
    if (!parts.length) return [];
    const out: { from: number; to: number; main: boolean }[] = [];
    maps.forEach((m, mi) => {
      let pos = m.flat.indexOf(parts[0]);
      while (pos >= 0 && out.length < 20) {
        // 가린 자리 뒤 조각들은 같은 줄 근처(뒤 200자 안)에 차례로 있어야 한다
        let end = pos + parts[0].length; let ok = true;
        for (const p of parts.slice(1)) { const nx = m.flat.indexOf(p, end); if (nx < 0 || nx - end > 200) { ok = false; break; } end = nx + p.length; }
        if (ok) out.push({ from: m.at[pos], to: m.at[end - 1], main: mi === 0 });
        pos = m.flat.indexOf(parts[0], pos + 1);
      }
    });
    return out;
  };
  const whole = maps.map((m) => m.flat);
  const in_source = (piece: string) => { const n = norm(piece); return n.length < 2 || whole.some((w) => w.includes(n)); };

  return changes.map((c) => {
    if (c.value == null || c.hold || SKIP(c)) return c;
    const parts = c.key.split(':');
    if (parts.length !== 3 || (parts[0] !== 'product' && parts[0] !== 'component')) return c;
    const field = field_of(c);
    const value = c.value.normalize('NFKC');
    const hold = (reason: string) => ({ ...c, hold: reason });
    const evidence = (c.evidence ?? '').trim();
    let spots = evidence ? find(evidence) : [];
    const by_evidence = spots.length > 0;
    // 근거 문장을 그대로 찾지 못하면 값 글자가 적힌 줄을 근거 자리로 쓴다
    if (!spots.length) spots = find(value.replace(/\s*[×x*]\s*1\s*$/i, ''));
    if (!spots.length) return hold(GROUND_HOLD.missing);

    // ② 값의 숫자 · 글자
    if (by_evidence && !NO_NUMBER.has(field)) {
      const span = (s: { from: number; to: number; main: boolean }) => (s.main ? lines.slice(s.from, s.to + 1).join(' ') : evidence);
      const have = [...new Set(spots.flatMap((s) => numbers_in(`${span(s)} ${evidence}`)))];
      const digits = spots.map((s) => `${span(s)} ${evidence}`.replace(/\D/g, '')).join(' ');
      const asked = numbers_in(value.replace(/[×x*]\s*1(?![\d.])/gi, ' '));
      const fits = (n: string) => have.some((h) => { const a = Number(h), b = Number(n); return a === b || a * 1000 === b || a === b * 1000; }) || (n.replace(/\D/g, '').length >= 4 && digits.includes(n.replace(/\D/g, '')));
      const bad = asked.find((n) => !fits(n));
      if (bad) return hold(GROUND_HOLD.number(bad));
    }
    if (LITERAL.has(field)) {
      const pieces = value.split(/[,;·ㆍ/()（）[\]\n:：]|\s및\s/).map((p) => p.trim()).filter((p) => /[가-힣A-Za-z]/.test(p) && squeeze(p).length >= 2);
      const bad = pieces.find((p) => !in_source(p) && !(/산$/.test(p) && in_source(p.replace(/산$/, ''))));
      if (bad) return hold(GROUND_HOLD.text(bad.slice(0, 20)));
    }
    // 12/10 채채: "다른 큰 오류도 바로 수정" — 뜻으로 고르는 값(보관 조건 · 기한 종류 · 제조국 · 있음/없음)은 근거 자리만 보고 값은 보지 않았다 ('냉동 보관' 근거에 '상온').
    //  → 근거 줄에 그 값을 뜻하는 말이 있을 때만 미리 체크한다. 뜻이 갈리거나 말이 없으면 사람이 본다
    const meant = MEANING[field];
    if (meant) {
      const text = spots.map((s) => (s.main ? lines.slice(s.from, s.to + 1).join(' ') : evidence)).concat(by_evidence ? [evidence] : []).join(' ').normalize('NFKC');
      if (!meant(value.trim(), text)) return hold(GROUND_HOLD.meaning);
    }
    if (field === 'gtin') { const d = value.replace(/\D/g, ''); if (d && !gtin_ok(d)) return hold(GROUND_HOLD.gtin); }

    // ③ 구역 · ④ 헷갈리는 이름표: 첫 번째 글에서 찾은 자리로 본다. 자리가 여럿이면 모두 걸릴 때만 보류한다
    const main = spots.filter((s) => s.main);
    if (!main.length) return c;
    const mine = parts[0] === 'component' ? squeeze(c.scope.replace(/\(새 구성품\)\s*$/, '')) : '';
    const reasons = main.map((s) => {
      const other = tools.other_product_above(s.to);
      if (other) return GROUND_HOLD.other_product(other.slice(0, 30));
      if (mine) { if (tools.section_of({ line: s.to, at: lines[s.to].length }, mine) === false) return GROUND_HOLD.other_component; }
      const rival = RIVAL[field];
      if (rival) { const text = lines.slice(s.from, s.to + 1).join(' '); if (rival[1].test(text) && !rival[0].test(text)) return GROUND_HOLD.rival(rival[2]); }
      return '';
    });
    return reasons.every(Boolean) ? hold(reasons[0]) : c;
  });
}
