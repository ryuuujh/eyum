// 시연용 코드 읽기 · 읽은 값 보류 점검: EYUM_ROOT=$PWD node --experimental-strip-types tests/demo_reader_basis_check.mts
// ① 영양 기준: 단위를 정한 구성품에 100g당 · 100mL당이 단위와 같을 때만 영양값 입력, 기준이 둘 이상이면(1회 제공량 · 25g당 등) 입력하지 않음
// ② 보류: 다른 제품 자료 · 구성품 단위가 바뀌는 영양값 · 앞 파일과 같은 칸은 미리 체크하지 않음
type Cat = { id: string; key: string; scope: string; label: string; current: string | null };
type Field = { id: string; value: string };
type NewComp = { name: string; fields: { key: string; value: string }[] };
type Read = { fields: Field[]; new_components: NewComp[] };
type Chg = { key: string; scope: string; label: string; current: string | null; value: string | null; answer: string };
const root = process.env.EYUM_ROOT ?? '';
const reader = (await import(root + '/src/features/products/demo_reader.ts')) as { demo_read: (t: string, c: Cat[], n: string) => Read };
const holds = (await import(root + '/src/features/products/holds.ts')) as { find_holds: (f: { changes: Chg[]; others: string[] }[]) => Record<string, string>[] };
let fail = 0;
const check = (ok: boolean, title: string) => { if (!ok) fail++; console.log(ok ? 'PASS' : 'FAIL', title); };

const has_nutrition = (text: string, catalog: Cat[]) => {
  const r = reader.demo_read(text, catalog, '새 제품');
  const keys = [...r.new_components.flatMap((c) => c.fields.map((x) => x.key)), ...r.fields.map((f) => catalog.find((c) => c.id === f.id)?.key ?? '')];
  return keys.some((k) => k.includes('nutrition.'));
};
const head = '영양성분 분석 결과\n시료명: 쌀떡 A\n';
const comp = (amount: string | null): Cat[] => [
  { id: 'c1', key: 'component:x:amount', scope: '쌀떡 A', label: '', current: amount },
  { id: 'c2', key: 'component:x:nutrition.kcal', scope: '쌀떡 A', label: '', current: null },
];
const cases: [string, string, Cat[], boolean][] = [
  ['새 구성품 + 100g당', head + '100g당\n열량 240 kcal', [], false],
  ['새 구성품 + 100mL당', head + '100mL당\n열량 60 kcal', [], false],
  ['양 미입력 구성품 + 100g당', head + '100g당\n열량 240 kcal', comp(null), false],
  ['g 구성품 + 100g당', head + '100g당\n열량 240 kcal', comp('100 g × 2'), true],
  ['탄수화물 행 다음에 당류 행이 와도 100g당 유지', head + '100g당\n열량 240 kcal\n탄수화물 62.0 g\n당류 12.0 g', comp('100 g × 2'), true],
  ['mL 구성품 + 100mL당', head + '100mL당\n열량 60 kcal', comp('45 mL × 1'), true],
  ['mL 구성품 + 100g당', head + '100g당\n열량 240 kcal', comp('45 mL × 1'), false],
  ['g 구성품 + 100mL당', head + '100mL당\n열량 60 kcal', comp('100 g × 2'), false],
  ['g 구성품 + 25g당', head + '25g당\n열량 60 kcal', comp('100 g × 2'), false],
  ['g 구성품 + 기준 없음', head + '열량 60 kcal', comp('100 g × 2'), false],
  ['g 구성품 + 기준 섞임', head + '100g당 열량 240 kcal\n25g당 열량 60 kcal', comp('100 g × 2'), false],
  ['1회 제공량(25g)당 / 100g당 두 열', head + '구분 1회 제공량(25g)당 / 100g당\n열량 60 / 240 kcal', comp('100 g × 2'), false],
  ['25g당 / 100g당 두 열', head + '25g당 | 100g당\n열량 60 | 240 kcal', comp('100 g × 2'), false],
  ['1봉당 / 100g당', head + '1봉당 / 100g당\n열량 60 / 240 kcal', comp('100 g × 2'), false],
];
for (const [t, text, cat, want] of cases) check(has_nutrition(text, cat) === want, `영양 기준: ${t} → ${want ? '입력' : '입력 안 함'}`);

const chg = (key: string, value: string, current: string | null = null): Chg => ({ key, scope: 'x', label: key, current, value, answer: '' });
// 다른 제품 자료: 그 파일 값은 모두 보류
const h1 = holds.find_holds([{ changes: [chg('product:a:storage_condition', '상온')], others: ['가상 쿠키'] }])[0];
check(Object.keys(h1).length === 1, '보류: 다른 제품 자료의 값은 체크하지 않음');
// 단위가 g → mL로 바뀌는 파일과 100g당 영양값이 든 파일을 같이 올리면 영양값 보류
const h2 = holds.find_holds([
  { changes: [chg('component:c1:nutrition.kcal', '240 kcal')], others: [] },
  { changes: [chg('component:c1:amount', '45 mL × 1', '100 g × 2')], others: [] },
]);
check(!!h2[0]['component:c1:nutrition.kcal'] && !h2[1]['component:c1:amount'], '보류: 단위가 바뀌는 구성품의 다른 파일 영양값은 체크하지 않음');
// 같은 파일 안에서 단위를 바꾸면서 영양값도 있는 경우
const h3 = holds.find_holds([{ changes: [chg('component:c1:amount', '45 mL × 1', '100 g × 2'), chg('component:c1:nutrition.kcal', '60 kcal')], others: [] }])[0];
check(!!h3['component:c1:nutrition.kcal'], '보류: 한 파일에서 단위를 바꾸고 영양값도 있으면 영양값은 체크하지 않음');
// 단위가 그대로면 보류하지 않음
const h4 = holds.find_holds([{ changes: [chg('component:c1:amount', '120 g × 2', '100 g × 2'), chg('component:c1:nutrition.kcal', '240 kcal')], others: [] }])[0];
check(Object.keys(h4).length === 0, '보류 없음: 단위가 그대로면 영양값도 체크함');
// 같은 칸이 여러 파일에 있으면 앞 파일만 체크
const h5 = holds.find_holds([{ changes: [chg('product:a:storage_condition', '냉동')], others: [] }, { changes: [chg('product:a:storage_condition', '상온')], others: [] }]);
check(Object.keys(h5[0]).length === 0 && !!h5[1]['product:a:storage_condition'], '보류: 같은 칸이 뒤 파일에 또 있으면 뒤 파일 값은 체크하지 않음');
console.log(fail ? `실패 ${fail}개` : '모두 통과');

// 리뷰 2번: 제품명을 고르면 다른 제품명 파일은 모두 체크가 풀린다
{
  const { enforce_product_name } = (await import(root + '/src/features/products/holds.ts')) as { enforce_product_name: <T>(x: T[]) => T[] };
  const ch = (key: string, value: string) => ({ key, scope: '', label: '', current: null, value, answer: 'confirm' as const });
  const rice = { result: { changes: [ch('product:p:name_ko', '떡'), ch('product:p:storage_condition', '냉장')] }, picked: ['product:p:name_ko', 'product:p:storage_condition'], hold: {} as Record<string, string> };
  const cookie = { result: { changes: [ch('product:p:name_ko', '쿠키'), ch('product:p:storage_condition', '상온')] }, picked: ['product:p:storage_condition'], hold: {} as Record<string, string> };
  const r = enforce_product_name([rice, cookie]);
  console.log(r[1].picked.length === 0 && Object.keys(r[1].hold).length === 2 && r[0].picked.length === 2 ? 'PASS 제품명 다른 파일 체크 해제' : 'FAIL 제품명 다른 파일 체크 해제');
  const r2 = enforce_product_name([{ ...rice, picked: ['product:p:storage_condition'] }, cookie]);
  console.log(r2[1].picked.length === 1 && Object.keys(r2[1].hold).length === 0 ? 'PASS 제품명 안 고르면 그대로' : 'FAIL 제품명 안 고르면 그대로');
}
