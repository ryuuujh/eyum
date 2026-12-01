// 시연용 코드 읽기의 영양성분 기준(100g당 · 100mL당) 점검: EYUM_ROOT=$PWD node --experimental-strip-types tests/demo_reader_basis_check.mts
// 기대: 새 구성품(단위 미정)은 영양값을 넣지 않고, 단위를 정한 구성품은 자료 기준(100g당 / 100mL당)이 단위와 같을 때만 넣는다.
const mod = await import(process.env.EYUM_ROOT + '/src/features/products/demo_reader.ts');
let fail = 0;
const run = (title: string, text: string, catalog: any[], expect_nutrition: boolean) => {
  const r = mod.demo_read(text, catalog, '새 제품');
  const keys = [...r.new_components.flatMap((c: any) => c.fields.map((x: any) => x.key)), ...r.fields.map((f: any) => catalog.find((c: any) => c.id === f.id)?.key ?? '')];
  const has = keys.some((k: string) => k.includes('nutrition.'));
  const ok = has === expect_nutrition;
  if (!ok) fail++;
  console.log(ok ? 'PASS' : 'FAIL', title, '=> 영양 입력', has ? '있음' : '없음');
};
const head = '영양성분 분석 결과\n시료명: 쌀떡 A\n';
const comp = (amount: string | null) => [
  { id: 'c1', key: 'component:x:amount', scope: '쌀떡 A', label: '', current: amount },
  { id: 'c2', key: 'component:x:nutrition.kcal', scope: '쌀떡 A', label: '', current: null },
];
run('새 구성품 + 100g당', head + '100g당\n열량 240 kcal', [], false);
run('새 구성품 + 100mL당', head + '100mL당\n열량 60 kcal', [], false);
run('양 미입력 구성품 + 100g당', head + '100g당\n열량 240 kcal', comp(null), false);
run('g 구성품 + 100g당', head + '100g당\n열량 240 kcal', comp('100 g × 2'), true);
run('mL 구성품 + 100mL당', head + '100mL당\n열량 60 kcal', comp('45 mL × 1'), true);
run('mL 구성품 + 100g당', head + '100g당\n열량 240 kcal', comp('45 mL × 1'), false);
run('g 구성품 + 100mL당', head + '100mL당\n열량 60 kcal', comp('100 g × 2'), false);
run('g 구성품 + 25g당', head + '25g당\n열량 60 kcal', comp('100 g × 2'), false);
run('g 구성품 + 기준 없음', head + '열량 60 kcal', comp('100 g × 2'), false);
run('g 구성품 + 기준 섞임', head + '100g당 열량 240 kcal\n25g당 열량 60 kcal', comp('100 g × 2'), false);
console.log(fail ? `실패 ${fail}개` : '모두 통과');
