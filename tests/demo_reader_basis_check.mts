// 시연용 코드 읽기의 영양성분 기준(100g당 · 100mL당) 점검: EYUM_ROOT=$PWD node --experimental-strip-types tests/demo_reader_basis_check.mts
const mod = await import(process.env.EYUM_ROOT + '/src/features/products/demo_reader.ts');
const run = (title: string, text: string, catalog: any[] = []) => {
  const r = mod.demo_read(text, catalog, '새 제품');
  const f = r.new_components.flatMap((c: any) => c.fields.map((x: any) => `${x.key}=${x.value}`));
  console.log(title, '=>', f.length ? f.join(' | ') : '(영양 입력 없음)', '| 기존칸', r.fields.length);
};
const head = '영양성분 분석 결과\n시료명: 쌀떡 A\n';
run('25g당', head + '25g당\n열량 60 kcal\n나트륨 10 mg');
run('100g당', head + '100g당\n열량 240 kcal\n나트륨 40 mg');
run('100mL당', head + '100 mL당\n열량 20 kcal');
run('기준 없음', head + '열량 60 kcal\n나트륨 10 mg');
run('섞임', head + '100g당 열량 240 kcal\n25g당 열량 60 kcal');
run('per 100 g', head + 'per 100 g\n열량 240 kcal');
const cat = [{ id: 'c1', key: 'component:x:amount', scope: '쌀떡 A', label: '', current: '100 g × 2' }, { id: 'c2', key: 'component:x:nutrition.kcal', scope: '쌀떡 A', label: '', current: null }];
run('100mL당 vs 구성품 g', head + '100mL당\n열량 20 kcal', cat);
run('100g당 vs 구성품 g', head + '100g당\n열량 240 kcal', cat);
