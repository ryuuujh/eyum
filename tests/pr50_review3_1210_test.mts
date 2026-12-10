// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr50_review3_1210_test.mts
// 12/10 PR #50 3차(정현님) 네 가지 + 같은 종류를 넓혀 본 확인. 가상 값만 (팀 DB · 실제 AI 호출 없음)
// ① 꾸밈말 · 넓은 이름만 있는 줄은 '없음 일괄' 대상이 아님 ② 한쪽에만 남는 글자(한 글자 원료 포함)가 있으면 합치지 않고, 남은 영어 새 구성품은 미리 체크하지 않음
// ③ 이름 줄에 규격이 일부 있거나 이름표가 붙어도 아래 규격 줄과 이어 읽음 ④ 질량 · 부피 기준, 다른 이름표의 숫자, 다른 구성품 칸
import assert from 'node:assert/strict';
import test from 'node:test';

const { suggest_allergens } = await import('@/features/products/allergen_suggest');
const CM = await import('@/features/products/component_match');
const { find_holds } = await import('@/features/products/holds');
const { variant_title, blank_heavy_pieces } = await import('@/features/products/read_compare');
const { hold_unsupported_numbers } = await import('@/features/products/source_numbers');
type Change = import('@/features/products/change').Change;

test("① 원료 낱말이 하나도 없는 이름(꾸밈말 · 넓은 이름)은 직접 확인, 원료가 정해진 묶음은 '없음 일괄' 대상", () => {
  for (const n of ['분말', '가루', '농축액', '추출물', '건조 분말', '유기농', '국산', '과즙', '생', 'Starch', 'Oil', 'Powder', 'Extract', 'Syrup', 'Gum', 'Acid', 'Color', 'Juice', 'Organic', 'Dried', 'Vinegar',
    '식용유', '전분', '식초', '비타민', '산도조절제', '증점제', '감미료', '착색료', 'Vegetable Oil', 'Modified Starch', 'Chili Oil', 'Seasoning Oil', 'Fruit Juice', 'Natural Flavor']) assert.equal(suggest_allergens(n), null, n);
  for (const n of ['정제수', '물', '쌀가루', '마늘분말', '비타민C', '사과식초', 'Water', 'Sugar', 'Brown Sugar', 'Sea Salt', 'Corn Starch', 'Sweet Potato Starch', 'Palm Oil', 'Sunflower Oil', 'Citric Acid', 'Xanthan Gum',
    'Caramel Color', 'Apple Vinegar', 'Apple Juice', 'Red Pepper Powder', 'Onions']) assert.deepEqual(suggest_allergens(n), [], n);
  // 한글 이름이 꾸밈말뿐이면 영문 이름이 있어도 직접 확인
  assert.equal(suggest_allergens('분말', 'Rice Powder'), null);
});

test('② 한국어 이름에만 남는 글자가 있으면(한 글자 원료 포함) 자동으로 합치지 않는다', () => {
  const no = [['Apple Chili Sauce', '꿀 사과 고추 소스'], ['Sauce', '엿 소스'], ['Chili Sauce', '불 고추 소스'], ['Garlic Sauce', '흑마늘 소스'], ['Rice Cakes', '쑥떡'], ['Rice Cakes', '치즈떡'], ['Noodle', '쌀면'], ['Sauce', '간 소스'], ['Apple Sauce', '풋사과 소스']];
  for (const [en, ko] of no) assert.equal(CM.name_match_score(en, ko), -Infinity, `${en} ⇄ ${ko}`);
  const yes = [['Apple Chili Sauce', '사과 고추 소스'], ['Honey Apple Chili Sauce', '꿀 사과 고추 소스'], ['Rice Cakes', '조랭이떡'], ['Rice Cakes', '떡볶이떡-S'], ['Totteok Powder B', '또떡파우더B'], ['Mango Sauce', '망고 소스'], ['Cheese Powder', '치즈 분말']];
  for (const [en, ko] of yes) assert.ok(CM.name_match_score(en, ko) >= 2, `${en} ⇄ ${ko}`);
});

test('② 합쳐지지 않은 영어 새 구성품은 한국어 구성품이 이미 있으면 미리 체크하지 않고, 사람이 처리를 고르면 풀린다', () => {
  const change = (name: string): Change => ({ key: `component:new~${name}:cross_contact`, scope: `${name} (새 구성품)`, label: '교차접촉', value: '우유 사용 시설', evidence: '', current: null } as Change);
  const known = [{ id: 'c1', name: '꿀 사과 고추 소스', current: () => '' }, { id: 'c2', name: '조랭이떡', current: () => '' }];
  const auto = CM.apply_component_choices([[change('Apple Chili Sauce')]], known, {});
  assert.deepEqual(auto.merged, []);
  assert.equal(auto.files[0][0].key, 'component:new~Apple Chili Sauce:cross_contact');
  assert.equal(auto.files[0][0].hold, CM.NEW_COMPONENT_HOLD('Apple Chili Sauce'));
  assert.ok(find_holds([{ changes: auto.files[0], others: [] }])[0][auto.files[0][0].key]);
  // 사람이 '새 구성품으로 만들기'를 골랐거나 합칠 곳을 고르면 보류하지 않는다
  assert.equal(CM.apply_component_choices([[change('Apple Chili Sauce')]], known, { 'Apple Chili Sauce': '' }).files[0][0].hold, undefined);
  const picked = CM.apply_component_choices([[change('Apple Chili Sauce')]], known, { 'Apple Chili Sauce': 'c1' });
  assert.equal(picked.files[0][0].key, 'component:c1:cross_contact'); assert.equal(picked.files[0][0].hold, undefined);
  // 새 제품(구성품이 아직 없음) · 한국어 이름 새 구성품 · 자동으로 합쳐진 것은 그대로
  assert.equal(CM.apply_component_choices([[change('Apple Chili Sauce')]], [], {}).files[0][0].hold, undefined);
  assert.equal(CM.apply_component_choices([[change('가상 소스')]], known, {}).files[0][0].hold, undefined);
  const merged = CM.apply_component_choices([[change('Rice Cakes')]], known, {});
  assert.equal(merged.files[0][0].key, 'component:c2:cross_contact'); assert.equal(merged.files[0][0].hold, undefined);
});

test('③ 이름 줄에 규격이 일부 있거나 이름표가 붙어도 위아래 규격 줄과 이어 견준다', () => {
  const mine = '단백질바 100g 2팩';
  for (const text of ['단백질바 100g\n3팩', '제품명: 단백질바\n100g 3팩', '상품명: 단백질바 100g\n3팩', '단백질바\n100g\n3팩', '3팩\n단백질바 100g', '단백질바 100g\n\n3팩', 'PROTEIN BAR\n단백질바\n100g x 3'])
    assert.ok(variant_title(text, [mine]), text);
  for (const text of ['단백질바 100g\n2팩', '단백질바\n100g 2팩', '제품명: 단백질바\n100g 2팩', '단백질바 100g 2팩\n내용량 200g', '단백질바 100g 2팩\n30g', '단백질바 100g\n단백질 3 g', '단백질바 100g 2팩\n1팩 100g'])
    assert.equal(variant_title(text, [mine]), null, text);
  assert.ok(variant_title('가상 떡볶이 매운맛\n100g 3팩', ['가상 떡볶이 매운맛 100g 2팩']));
  assert.ok(variant_title('가상 떡볶이\n순한맛\n100g 2팩', ['가상 떡볶이 매운맛 100g 2팩']));
});

test('③ 이름을 모른 채 조각을 비워도 나뉜 제목의 모든 줄이 남는다', () => {
  const junk = ['조리 설명: [판독 불가]', '포장 재질: [판독 불가]', '기타 표시: [판독 불가]'];
  for (const head of [['단백질바 100g', '3팩'], ['제품명: 단백질바', '100g 3팩'], ['단백질바', '100g', '3팩'], ['가상 떡볶이 매운맛', '100g 3팩']]) {
    const out = blank_heavy_pieces(['[조각 1]', ...head, ...junk, '', '[조각 2]', '소비기한: 6개월'].join('\n'));
    for (const l of head) assert.ok(out.split('\n').includes(l), `${head.join(' / ')} → ${out}`);
  }
});

const comp = (scope: string, key: string, label: string, value: string): Change => ({ key: `component:c1:nutrition.${key}`, scope, label, value, evidence: '', current: null } as Change);
const label = (value: string): Change => ({ key: 'product:p:label_nutrition', scope: '', label: '영양정보', value, evidence: '', current: null } as Change);
const held = (c: Change, source: string, photo = false) => hold_unsupported_numbers([c], source, { photo })[0].hold ?? null;

test('④ 질량(g) 기준과 부피(mL) 기준은 숫자가 같아도 다른 기준이다', () => {
  for (const photo of [true, false]) {
    assert.match(held(label('100g당 나트륨 500 mg'), '100mL당\n나트륨 | 500 mg', photo) ?? '', /기준/);
    assert.match(held(label('100g당 나트륨 500 mg'), 'Per 100 ml\nSodium 500 mg', photo) ?? '', /기준/);
    assert.equal(held(label('100mL당 나트륨 500 mg'), '100mL당\n나트륨 | 500 mg', photo), null);
    assert.equal(held(label('100g당 나트륨 500 mg'), '100g당\n나트륨 | 500 mg', photo), null);
  }
  assert.match(held(comp('소스', 'sodium_mg', '나트륨', '500 mg'), '나트륨(mg/100mL) | 500') ?? '', /기준/);
  assert.equal(held(comp('소스', 'sodium_mg', '나트륨', '500 mg'), '나트륨(mg/100g) | 500'), null);
});

test('④ 다른 이름표가 붙은 숫자는 그 영양소의 값이 아니다', () => {
  const fat = comp('소스', 'fat_g', '지방', '3 g');
  for (const src of ['100g당\n지방\n소스 중량: 3 g', '100g당\n지방  소스 중량: 3 g', '100g당\n지방\n내용량 3 g', '100g당\n항목 | 지방 | 단백질\n비고 | 중량 3 g | 2 g'])
    for (const photo of [true, false]) assert.ok(held(fat, src, photo), src);
  for (const src of ['100g당\n지방\n3 g', '100g당\n지방\n3 g (5%)', '100g당\n지방: 3 g', '100g당\n지방 함량: 3 g', '100g당\n항목 | 지방 | 단백질\n값 | 3 g | 2 g'])
    assert.equal(held(fat, src), null, src);
});

test('④ 구성품마다 칸이 나뉜 표에서는 그 구성품 칸의 값만 근거다', () => {
  const table = '시험성적서 (100g당)\n항목 | 조랭이떡 | 대파 참깨 고명\n지방 | 0.5 g | 3 g';
  assert.match(held(comp('조랭이떡', 'fat_g', '지방', '3 g'), table) ?? '', /다른 구성품 칸/);
  assert.equal(held(comp('조랭이떡', 'fat_g', '지방', '0.5 g'), table), null);
  assert.equal(held(comp('대파 참깨 고명 (새 구성품)', 'fat_g', '지방', '3 g'), table), null);
  // 엑셀 표가 '열 제목: 값'으로 온 줄
  const sheet = '100g당\n항목: 지방 | 조랭이떡: 0.5 g | 대파 참깨 고명: 3 g';
  assert.match(held(comp('조랭이떡', 'fat_g', '지방', '3 g'), sheet) ?? '', /다른 구성품 칸/);
  assert.equal(held(comp('조랭이떡', 'fat_g', '지방', '0.5 g'), sheet), null);
  // 칸 머리로 가릴 수 없는 여러 값: 표 위에 한 번 적힌 기준만으로는 고르지 않는다
  assert.match(held(comp('조랭이떡', 'fat_g', '지방', '3 g'), '100g당\n항목 | 시료 A | 시료 B\n지방 | 0.5 g | 3 g') ?? '', /어느 칸/);
  assert.match(held(comp('조랭이떡', 'fat_g', '지방', '0.5 g'), '100g당\n항목 | 기준 | 결과\n지방 | 5 g 이하 | 0.5 g') ?? '', /어느 칸/);
  // 값이 하나뿐인 줄 · 기준 칸이 나뉜 표는 그대로
  assert.equal(held(comp('조랭이떡', 'fat_g', '지방', '0.5 g'), '100g당\n항목 | 결과 | 단위\n지방 | 0.5 | g'), null);
  const two = '영양정보\n항목 | 100g당 | 1회 제공량(25g)당\n지방 | 4 g | 1 g';
  assert.equal(held(label('100g당 지방 4 g'), two, true), null);
  assert.ok(held(label('100g당 지방 1 g'), two, true));
  assert.equal(held(label('100g당 지방 4 g'), '지방 100g당 4 g 1회(25g)당 1 g', true), null);
  assert.ok(held(label('100g당 지방 1 g'), '지방 100g당 4 g 1회(25g)당 1 g', true));
  assert.ok(held(label('100g당 지방 4 g'), '100g당 1회(25g)당 지방 4 g 1 g', true));
});
