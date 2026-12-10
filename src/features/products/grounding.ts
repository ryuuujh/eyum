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
const SKIP = (c: Change) => /:nutrition(?:\.|_source$)|:label_nutrition$/.test(c.key) || !!c.restored || /^자료 원문/.test(c.evidence ?? '');
// 12/10 PR #50 6차(정현님): 고명 구역 · '[가상 라면]' 아래의 칼슘(추가 영양성분)이 떡에 들어갔다 — 추가 영양성분은 통째로 건너뛰었다.
//  → 추가 영양성분은 값 · 숫자는 extract.ts가 이미 보므로 건너뛰고, 구역(다른 구성품 · 다른 제목 아래)만 본다
const PLACE_ONLY = (c: Change) => !!c.extra_nutrient || /:additional_nutrition\./.test(c.key);
// 자료의 글자 그대로 들어가야 하는 칸 (이름 · 번호 · 원재료 · 문구)
const LITERAL = new Set(['manufacturer_name', 'food_type_kr', 'cross_contact', 'ingredients', 'packaging', 'report_no', 'gtin']);
// 숫자를 견주지 않는 칸 (뜻으로 고르는 값 · 풀어 쓴 문구)
const NO_NUMBER = new Set(['cooking_en', 'caution_en', 'name_ko', 'name_en', 'storage_text', 'storage_condition', 'date_type', 'halal', 'animal_ingredient', 'steamed', 'finished_country', 'ingredients', 'cross_contact', 'packaging', 'manufacturer_name', 'food_type_kr']);
const NET = /순\s*중량|내용량|(?<![a-z])n\s*[./]?\s*w(?![a-z])|net/i;
const GROSS = /총\s*중량|포함\s*중량|(?<![a-z])g\s*[./]?\s*w(?![a-z])|gross/i;
const RIVAL: Record<string, [RegExp, RegExp, string]> = {
  ctn_net_kg: [NET, GROSS, '총중량'], net_content_value: [NET, GROSS, '총중량'],
  ctn_gross_kg: [GROSS, NET, '순중량'], unit_gross_g: [GROSS, NET, '순중량 · 내용량'],
};

const WEIGHT = new Set(['ctn_net_kg', 'ctn_gross_kg', 'unit_gross_g', 'unit_weight_g', 'net_content_value', 'amount']);
/** 글에서 정규식이 마지막으로 맞은 자리 (없으면 -1) */
const last_index = (text: string, re: RegExp) => { let at = -1; for (const m of text.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'))) at = m.index!; return at; };
const numbers_in = (v: string) => (v.normalize('NFKC').replace(/(\d),(?=\d{3}(?!\d))/g, '$1').match(/\d+(?:\.\d+)?/g) ?? []);
/** 바코드(GTIN-8 · 12 · 13 · 14) 끝자리 검증 */
export function gtin_ok(digits: string): boolean {
  if (![8, 12, 13, 14].includes(digits.length) || /\D/.test(digits)) return false;
  const body = digits.slice(0, -1).split('').reverse();
  const sum = body.reduce((a, d, i) => a + Number(d) * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === Number(digits.at(-1));
}

const NEG = /없|아님|아니|불검출|미사용|무첨가|해당\s*없|미해당|\bnot?\b|\bnone\b|\bfree\b|without|✕|[x×]\s*$/i;
// 자료가 영어로 적힌 제조국 (값은 한국어로 저장)
const COUNTRY_EN: Record<string, string[]> = { 베트남: ['vietnam', 'viet nam'], 중국: ['china', 'prc'], 미국: ['usa', 'u.s.a', 'united states'], 일본: ['japan'], 태국: ['thailand'], 인도네시아: ['indonesia'], 말레이시아: ['malaysia'], 필리핀: ['philippines'], 싱가포르: ['singapore'], 대만: ['taiwan'], 호주: ['australia'], 캐나다: ['canada'], 프랑스: ['france'], 독일: ['germany'], 이탈리아: ['italy'], 스페인: ['spain'], 영국: ['united kingdom', 'uk', 'england'], 인도: ['india'] };
const PENDING = /신청|예정|진행\s*중|심사|준비\s*중|취득\s*중|대기|pending|applied|apply(?:ing)?|in\s*progress|under\s*review|expected/i;
/** 뜻으로 고르는 칸: (값, 근거 글) → 근거가 그 값을 뜻하는가 */
const MEANING: Record<string, (value: string, text: string) => boolean> = {
  storage_condition: (v, raw) => {
    // '개봉 후 냉장 보관'은 뜯은 뒤의 조건이라 보관 조건이 아니다
    const t = raw.replace(/개봉\s*(?:후|한\s*뒤)[^.,\n/]*|after\s*opening[^.,\n/]*/gi, ' ');
    // 12/10 PR #50 6차(정현님): '냉동 금지'가 냉동으로 들어갔다 → 금지 · 불가 · 하지 말 것이 붙은 보관 말은 그 보관 방법이 아니다
    const t2 = t.replace(/(?:상온|실온|냉장|냉동|frozen|freez\w*|refrigerat\w*)\s*(?:보관\s*)?(?:금지|불가|하지\s*마|하지\s*말|마십시오|마세요|않|x|✕)|(?:do\s*not|don'?t|never|avoid)\s*(?:\w+\s*){0,2}(?:freez\w*|refrigerat\w*|frozen)/gi, ' ');
    const has = { 상온: /상온|실온|room\s*temp|ambient|서늘|직사광선/i.test(t2), 냉장: /냉장|chill|refrigerat|keep\s*cool|0\s*[~\-–]\s*10\s*[°℃]/i.test(t2), 냉동: /냉동|frozen|freez|[-−–]\s*18\s*[°℃]/i.test(t2) } as Record<string, boolean>;
    return !!has[v] && Object.entries(has).every(([k, on]) => k === v || !on);
  },
  date_type: (v, t) => {
    const use = /소비\s*기한|use\s*by|expir/i.test(t), best = /품질\s*유지\s*기한|best\s*before|best\s*by/i.test(t);
    return v === '소비기한' ? use && !best : v === '품질유지기한' ? best && !use : true;
  },
  finished_country: (v, t) => {
    // 원재료 줄의 원산지('쌀(국산)')는 완제품 제조국이 아니다
    if (/원재료|원료|ingredient/i.test(t) && !/제조국|made\s*in|product\s*of|country\s*of\s*origin/i.test(t)) return false;
    // 12/10 PR #50 6차(정현님): '제조국: 베트남 (포장재는 한국산)'에서 대한민국이 통과했다 → 제조국 이름표가 있으면 그 바로 뒤 값(괄호 · 쉼표 앞)만 본다
    const labelled = [...t.matchAll(/(?:제조\s*국(?:가)?|완제품\s*제조국|made\s*in|product\s*of|country\s*of\s*(?:origin|manufacture))\s*[:：]?\s*([^()（）,，;/\n]+)/gi)].map((m) => m[1]);
    const text = labelled.length ? labelled.join(' ') : t;
    if (/^(?:대한민국|한국)$/.test(v)) return /대한민국|한국|국내\s*(?:제조|생산)|국산|korea/i.test(text);
    return [v, ...(COUNTRY_EN[v.replace(/\s/g, '')] ?? [])].some((name) => squeeze(text).includes(squeeze(name)));
  },
  // 12/10 PR #50 6차(정현님): '할랄 인증 신청 중'이 인증 있음으로 들어갔다 → 신청 · 예정 · 진행 · 심사 중이면 있음도 없음도 아니다
  halal: (v, t) => /할랄|halal/i.test(t) && !PENDING.test(t) && (v === '없음') === NEG.test(t),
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
    const place_only = PLACE_ONLY(c);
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
    if (!spots.length) return place_only ? c : hold(GROUND_HOLD.missing);

    // ② 값의 숫자 · 글자
    if (by_evidence && !NO_NUMBER.has(field) && !place_only) {
      const span = (s: { from: number; to: number; main: boolean }) => (s.main ? lines.slice(s.from, s.to + 1).join(' ') : evidence);
      const have = [...new Set(spots.flatMap((s) => numbers_in(`${span(s)} ${evidence}`)))];
      const digits = spots.map((s) => `${span(s)} ${evidence}`.replace(/\D/g, '')).join(' ');
      const asked = numbers_in(value.replace(/[×x*]\s*1(?![\d.])/gi, ' '));
      // 12/10 PR #50 6차(정현님): 입수 16 → 16000이 '× 1000 단위 환산'으로 통과했다 → 단위 환산은 무게 칸(kg ⇄ g)에서만
      const fits = (n: string) => have.some((h) => { const a = Number(h), b = Number(n); return a === b || (WEIGHT.has(field) && (a * 1000 === b || a === b * 1000)); }) || (n.replace(/\D/g, '').length >= 4 && digits.includes(n.replace(/\D/g, '')));
      const bad = asked.find((n) => !fits(n));
      if (bad) return hold(GROUND_HOLD.number(bad));
    }
    if (LITERAL.has(field) && !place_only) {
      const pieces = value.split(/[,;·ㆍ/()（）[\]\n:：]|\s및\s/).map((p) => p.trim()).filter((p) => /[가-힣A-Za-z]/.test(p) && squeeze(p).length >= 2);
      const bad = pieces.find((p) => !in_source(p) && !(/산$/.test(p) && in_source(p.replace(/산$/, ''))));
      if (bad) return hold(GROUND_HOLD.text(bad.slice(0, 20)));
    }
    // 12/10 채채: "다른 큰 오류도 바로 수정" — 뜻으로 고르는 값(보관 조건 · 기한 종류 · 제조국 · 있음/없음)은 근거 자리만 보고 값은 보지 않았다 ('냉동 보관' 근거에 '상온').
    //  → 근거 줄에 그 값을 뜻하는 말이 있을 때만 미리 체크한다. 뜻이 갈리거나 말이 없으면 사람이 본다
    const meant = MEANING[field];
    if (meant && !place_only) {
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
      if (rival) {
        const text = lines.slice(s.from, s.to + 1).join(' ');
        if (rival[1].test(text) && !rival[0].test(text)) return GROUND_HOLD.rival(rival[2]);
        // 12/10 PR #50 6차(정현님): 'N/W 1.76 kg, G/W 3.58 kg'에서 1.76을 총중량으로 넣어도 통과했다 (두 이름표가 한 줄에 있음).
        //  → 두 이름표가 같이 있으면 값의 숫자 바로 앞에 붙은 이름표가 이 칸의 이름표여야 한다
        if (rival[1].test(text) && rival[0].test(text)) {
          const label_before = (at: number) => { const head = text.slice(0, at); const own = last_index(head, rival[0]), other = last_index(head, rival[1]); return own > other ? 'own' : other > own ? 'other' : ''; };
          const nums = numbers_in(value.replace(/[×x*]\s*1(?![\d.])/gi, ' '));
          const flat = text.normalize('NFKC').replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
          const places = nums.flatMap((n) => [...flat.matchAll(new RegExp(`(?<![\\d.])${n.replace('.', '\\.')}(?![\\d])`, 'g'))].map((m) => m.index!));
          if (places.length && places.every((at) => label_before(at) === 'other')) return GROUND_HOLD.rival(rival[2]);
        }
      }
      return '';
    });
    return reasons.every(Boolean) ? hold(reasons[0]) : c;
  });
}
