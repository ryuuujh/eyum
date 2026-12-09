// 사진 자료에서 읽은 영양값의 숫자를 원문과 맞춰 본다 (Claude, 12/9 밤 채채 결정)
// 실제 컵또떡 전개도: 받아 적은 글에는 '지방 | [판독 불가](보이는 글자: 0.5g 또는 0.85g) | 2%'인데 칸 뽑기 AI가 '지방 1 g'을 지어 넣었다.
//  ① 원문(판독 불가를 뺀 또렷한 글)에 없는 숫자가 든 영양값 → 미리 체크하지 않고 보류 (값은 보이고 사람이 체크하면 적용)
//  ② 값과 %가 맞지 않는 영양값(nutrition_check와 같은 검사) → 같은 방법으로 보류
// 단위 바꾸기(kJ → kcal · g → mg)는 적용할 때 코드가 하므로 여기서는 AI가 돌려준 값만 본다
import type { Change } from './change';
import { check_nutrition } from './nutrition_check';
import { strip_unclear } from './word_check';

const NUM = /(?<![\d.])(?:\d{1,3}(?:,\d{3})+|\d+)(?:[.,]\d+)?|(?<![\d.])\.\d+/g;
const num_of = (raw: string) => {
  const t = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(raw) ? raw.replace(/,/g, '') : raw.replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) ? String(n) : null;
};
const numbers_in = (text: string) => new Set([...text.matchAll(NUM)].map((m) => num_of(m[0])).filter((n): n is string => n !== null));

// 표시 영양정보 한 줄에서 '영양소 이름 + 숫자 + 단위'만 본다 (기준 '1팩(110g)당' · '내용량 110g당'은 보지 않음)
const NUTRIENT_AMOUNT = /([가-힣A-Za-z]+)\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:[.,]\d+)?|\.\d+)\s*(kcal|kj|mg|µg|μg|mcg|g)(?![a-z])(?!\s*당)/gi;
const NOT_NUTRIENT = /^(?:내용량|제공량|총|기준|per|serving|pack|팩|컵|봉|개)$/i;
const NUTRIENTS = ['포화지방', '트랜스지방', '콜레스테롤', '탄수화물', '단백질', '나트륨', '당류', '지방', '열량'];

function amounts(value: string): { name: string; raw: string; n: string }[] {
  return [...value.matchAll(NUTRIENT_AMOUNT)].filter((m) => !NOT_NUTRIENT.test(m[1]))
    .map((m) => ({ name: m[1], raw: `${m[2]}${m[3]}`, n: num_of(m[2]) ?? m[2] }));
}

/** 사진 자료에서 읽은 영양값 중 원문에 없는 숫자 · 값과 %가 안 맞는 숫자가 든 것에 보류 이유(hold)를 붙인다 */
export function hold_unsupported_numbers(changes: Change[], source: string): Change[] {
  const clear = strip_unclear(source, ' ');
  const have = numbers_in(clear);
  const mismatches = check_nutrition(clear).map((m) => {
    const name = NUTRIENTS.find((k) => new RegExp(`${k}[^\\d]{0,12}${m.found.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(m.text))
      ?? (/kcal/i.test(m.found) ? '열량' : '');
    return { ...m, name, n: num_of(m.found.match(/\d+(?:[.,]\d+)?/)?.[0] ?? '') };
  });
  return changes.map((c) => {
    if (c.value == null || c.hold) return c;
    const label = /^product:[^:]+:label_nutrition$/.test(c.key);
    const comp = /^component:[^:]+:nutrition\.[a-z_]+$/.test(c.key);
    if (!label && !comp) return c;
    const got = label ? amounts(c.value) : [...c.value.matchAll(NUM)].map((m) => ({ name: c.label, raw: m[0], n: num_of(m[0]) ?? m[0] }));
    // 영양소 이름이 적힌 줄이 있으면 그 줄들에서만 숫자를 찾는다 ('1'처럼 흔한 숫자가 '1회' · '[조각 1]'에 있어 지나치지 않게)
    const in_lines = (a: { name: string; n: string }) => {
      // 열량은 '필요 열량에 따라' 같은 문장에도 나오고 숫자가 다른 줄에 따로 적히는 일이 많아 전체에서 찾는다
      const name = NUTRIENTS.find((k) => a.name.includes(k) && k !== '열량');
      const re = name === '지방' ? /(?<![화스])지방/ : name ? new RegExp(name) : null;
      // 이름 아래 줄에 값이 따로 적힌 표도 있어 바로 다음 줄까지 본다
      const lines = clear.split(/\r?\n/);
      const rows = re ? lines.flatMap((l, i) => (re.test(l) ? [`${l} ${lines[i + 1] ?? ''}`] : [])) : [];
      return rows.length ? rows.some((l) => numbers_in(l).has(a.n)) : have.has(a.n);
    };
    const missing = got.filter((a) => !in_lines(a));
    if (missing.length) {
      return { ...c, hold: `${missing.map((a) => `${a.name} ${a.raw}`).join(', ')}은(는) 자료에 없는 숫자. 사진을 보고 직접 입력` };
    }
    // 12/9 밤 채채: 열량과 탄수화물 · 단백질 · 지방 계산이 안 맞으면 그 넷 중 하나라도 든 영양값을 보류한다 (어느 숫자가 틀렸는지 모름)
    const energy = mismatches.find((m) => m.name === '열량' && m.expected.startsWith('계산하면'));
    if (energy && got.some((a) => /열량|탄수화물|단백질|(?<![화스])지방/.test(a.name))) {
      return { ...c, hold: `열량 ${energy.found}과 탄수화물·단백질·지방 ${energy.expected.replace('계산하면 ', '계산(')})이 맞지 않음. 사진을 보고 확인` };
    }
    const off = mismatches.find((m) => m.name && got.some((a) => a.n === m.n && (a.name.includes(m.name) || m.name.includes(a.name))));
    if (off) return { ...c, hold: `${off.name} ${off.found}이(가) 표의 %·열량과 맞지 않음(${off.expected}). 사진을 보고 확인` };
    return c;
  });
}
