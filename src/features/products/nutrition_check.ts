// 사진에서 받아 적은 영양정보의 숫자 앞뒤 맞춤 검사 (Claude, 12/8)
// 실제 컵또떡 전개도에서 AI가 지방 0.85g → 6g, 탄수화물 60g → 69g처럼 숫자를 바꿔 적은 일이 있었다.
// 한 표 안의 숫자끼리는 서로 맞아야 하므로 코드로 맞춰 본다. AI를 부르지 않는다. 틀렸다고 단정하지 않고 '확인 필요'로만 띄운다.
//  ① 값과 % : 1일 영양성분 기준치(식약처)로 나눈 %가 적힌 %와 반올림 폭보다 크게 다르면
//  ② 열량 ≈ 탄수화물×4 + 단백질×4 + 지방×9 (차이 12% · 20 kcal 넘으면)
//  ③ 당류 ≤ 탄수화물, 포화지방 + 트랜스지방 ≤ 지방

/** 1일 영양성분 기준치 (식품등의 표시기준) */
export const DAILY_VALUE: Record<string, number> = { 탄수화물: 324, 당류: 100, 단백질: 55, 지방: 54, 포화지방: 15, 콜레스테롤: 300, 나트륨: 2000 };

// expected는 대조 화면 칩에 '{found} ≈ {expected}'로 붙어 나오므로 짧게 쓴다 (예: 6g ≈ 8%면 약 4.3g)
export type NutritionIssue = { line: number; text: string; found: string; expected: string };

type Hit = { value: number; unit: string; raw: string; pct: number | null; line: number; text: string };

const NAME: Record<string, RegExp> = {
  탄수화물: /탄수화물/, 당류: /당류/, 단백질: /단백질/, 지방: /(?<![화스])지방/, 포화지방: /포화지방/, 트랜스지방: /트랜스지방/,
  콜레스테롤: /콜레스테롤/, 나트륨: /나트륨/,
};

export function check_nutrition(text: string): NutritionIssue[] {
  const lines = text.split(/\r?\n/);
  const hits: Record<string, Hit> = {};
  let kcal = null as Hit | null; // forEach 안에서 채우므로 좁히지 않게
  lines.forEach((raw, line) => {
    const plain = raw.replace(/\[판독 불가\](?:\(보이는 글자:[^\n]*?\))?/g, ' ');
    // 한 줄에 영양소가 여러 개 있을 수 있어 이름이 나온 자리부터 다음 이름 전까지 자른다
    const spots = Object.entries(NAME).flatMap(([k, re]) => [...plain.matchAll(new RegExp(re.source, 'g'))].map((m) => ({ k, at: m.index! })))
      .sort((a, b) => a.at - b.at)
      .filter((s, i, all) => !all.some((o) => o !== s && o.at <= s.at && o.at + o.k.length >= s.at + s.k.length && o.k.length > s.k.length));
    spots.forEach((s, i) => {
      if (hits[s.k]) return;
      const seg = plain.slice(s.at + s.k.length, spots[i + 1]?.at ?? plain.length);
      const m = /(\d+(?:[.,]\d+)?)\s*(mg|g)\b(?:[^\d%]{0,12}?(\d+(?:\.\d+)?)\s*%)?/i.exec(seg);
      if (!m) return;
      hits[s.k] = { value: Number(m[1].replace(',', '')), unit: m[2].toLowerCase(), raw: m[0].match(/\d+(?:[.,]\d+)?\s*(?:mg|g)/i)![0], pct: m[3] ? Number(m[3]) : null, line, text: raw };
    });
    if (!kcal) {
      // 12/9 밤 채채: '2,000kcal 기준'(1일 기준치 문장)을 제품 열량으로 읽지 않는다 ('2,000kcal'이 '000kcal'로 잡혀 계산 검사가 엉뚱하게 뜨던 것)
      const k = [...plain.matchAll(/(?<![\d,.])(\d{1,3}(?:,\d{3})+|\d{1,4})(\.\d+)?\s*kcal/gi)]
        .map((x) => ({ x, v: Number(`${x[1].replace(/,/g, '')}${x[2] ?? ''}`) }))
        .find(({ v }) => !(v === 2000 && /기준|daily|diet/i.test(plain)));
      if (k) kcal = { value: k.v, unit: 'kcal', raw: k.x[0], pct: null, line, text: raw };
    }
  });
  const out: NutritionIssue[] = [];
  const push = (h: Hit, expected: string) => { if (!out.some((o) => o.line === h.line && o.found === h.raw)) out.push({ line: h.line, text: h.text, found: h.raw, expected }); };
  const grams = (k: string) => { const h = hits[k]; return h ? (h.unit === 'mg' ? h.value / 1000 : h.value) : null; };
  for (const [k, dv] of Object.entries(DAILY_VALUE)) {
    const h = hits[k]; if (!h || h.pct == null) continue;
    const v = k === '콜레스테롤' || k === '나트륨' ? (h.unit === 'g' ? h.value * 1000 : h.value) : (grams(k) ?? 0);
    const calc = (v / dv) * 100;
    // 12/9: 허용 폭 = %를 정수로 반올림한 0.5 + 값 반올림 한 칸(5 미만 0.1 · 그 이상 1, 나트륨 · 콜레스테롤 5mg) + 여유 0.3
    // (실제 컵또떡: 지방 0.85g(2%)을 두 번 다 0.5g으로 적음 → 0.5g이면 0.9%라 2%와 1.1%p 차이. 예전 기준 2%p로는 못 잡음)
    const step = k === '콜레스테롤' || k === '나트륨' ? 5 : v < 5 ? 0.1 : 1;
    if (Math.abs(calc - h.pct) > 0.5 + (step / dv) * 100 + 0.3) push(h, `${h.pct}%면 약 ${Math.round((h.pct / 100) * dv * 10) / 10}${k === '콜레스테롤' || k === '나트륨' ? 'mg' : 'g'}`);
  }
  const c = grams('탄수화물'), p = grams('단백질'), f = grams('지방');
  if (kcal && c != null && p != null && f != null) {
    const calc = c * 4 + p * 4 + f * 9;
    if (Math.abs(calc - kcal.value) > Math.max(20, kcal.value * 0.12)) push(kcal, `계산하면 약 ${Math.round(calc)}kcal`);
  }
  const s = grams('당류');
  if (s != null && c != null && s > c) push(hits['당류'], `탄수화물 ${c}g보다 많음`);
  const sf = (grams('포화지방') ?? 0) + (grams('트랜스지방') ?? 0);
  if (f != null && sf > f + 0.05) push(hits['지방'], `포화+트랜스 ${Math.round(sf * 100) / 100}g보다 적음`);
  return out;
}
