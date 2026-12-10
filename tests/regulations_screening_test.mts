// 규제 탭 3단계 화면의 제품 질문·시연 판단 시험 (초안 시험을 현재 HS 규칙에 맞게 옮김)
// node --test tests/regulations_screening_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { animal_finding, classification, hs_stage, product_questions, read_product } from '../src/features/regulations/screening.ts';
import { build_checklist } from '../src/features/regulations/checklist.ts';

type Animal = { name: string; value: string | null; status?: string; usable?: boolean };
function fixture(animals: Animal[], hs: Record<string, unknown> = {}, code = 'demo-tteokbokki') {
  const components = animals.map(({ name }) => ({ name, amount: 1, unit: 'g', quantity: 1 }));
  const fields: any[] = animals.map(({ name, value, status = 'confirmed', usable = true }) => ({
    key: `component.${name}.animal_ingredient`, scope: 'component', component: name,
    field: 'animal_ingredient', value, status, status_label: status, usable, wait_label: null,
  }));
  fields.push({ key: 'export.hs6', value: null, status: 'missing', status_label: '미확인', usable: false, raw: null, wait_label: null, ...hs });
  return read_product({ code, name_ko: '가상 검토 제품', components, fields });
}

test('테스트 떡볶이처럼 HS가 비어 있으면 HS 6자리 미등록', () => {
  const product = fixture([{ name: '조랭이떡', value: '없음' }]);
  assert.equal(product.hs6, null);
  assert.equal(product.hs.kind, 'not_registered');
  assert.equal(classification(product).title, 'HS 6자리 미등록');
  assert.equal(product.process_example, false);
});

test('미확인 구성품만 묻고 공급처 회신 전에는 동물성 서류를 판정 대기로 둔다', () => {
  const product = fixture([
    { name: '조랭이떡', value: '없음' },
    { name: '고명', value: '없음', status: 'needs_check', usable: false },
  ]);
  const questions = product_questions(product);
  assert.equal(questions.length, 1);
  assert.match(questions[0].title, /고명/);
  for (const answer of [undefined, 'unknown', 'yes'] as const) {
    assert.equal(animal_finding(product, { [questions[0].id]: answer }).status, '판정 대기');
  }
  assert.equal(animal_finding(product, { [questions[0].id]: 'no' }).status, '해당 없음');
});

test('원료 확인 상태와 구성품의 빈 목록으로 원료 부재를 추정하지 않는다', () => {
  for (const [status, usable] of [['not_applicable', true], ['on_hold', false], ['missing', false], ['confirmed', false]] as const) {
    const product = fixture([{ name: '고명', value: '없음', status, usable }]);
    assert.equal(product_questions(product).length, 1);
    assert.equal(animal_finding(product, {}).status, '판정 대기');
  }
  assert.equal(animal_finding(fixture([]), {}).status, '판정 대기');
  const confirmed = fixture([{ name: '고명', value: '없음' }]);
  assert.equal(product_questions(confirmed).length, 0);
  assert.equal(animal_finding(confirmed, { animal_0: 'yes' }).status, '해당 없음');
});

test('이름이 같은 구성품도 각각의 확인 상태를 적용한다', () => {
  const product = fixture([{ name: '고명', value: '없음' }, { name: '고명', value: null, status: 'missing', usable: false }]);
  assert.equal(product_questions(product).length, 1);
  assert.equal(animal_finding(product, {}).status, '판정 대기');
});

test('시연용 가공 후보는 지정한 테스트 제품의 확인된 HS 6자리에만 표시한다', () => {
  const cake = [{ name: '조랭이떡', value: '없음' }];
  const hs = { value: '1901.90', status: 'confirmed', status_label: '확인됨', usable: true, raw: '190190' };
  const example = fixture(cake, hs);
  assert.equal(product_questions(example)[0].id, 'steam');
  assert.match(classification(example, 'yes').title, /1개 · 증숙한 떡/);
  assert.match(classification(example, 'no').title, /1개 · 증숙하지 않은 떡/);
  assert.match(classification(example, 'unknown').title, /2개/);
  assert.equal(fixture(cake, hs, 'another-product').process_example, false);
  for (const change of [{ status: 'needs_check' }, { usable: false }, { raw: '1901900000' }, { value: null }]) {
    assert.equal(fixture(cake, { ...hs, ...change }).hs6, null);
  }
});

test('체크리스트는 데모 순서(추가 확인 → 기본 선적서류 → 국가별)로 나라마다 다시 만든다', () => {
  const product = fixture([{ name: '조랭이떡', value: '없음' }, { name: '고명', value: null, status: 'missing', usable: false }]);
  const sg = build_checklist({ code: 'sg', name: '싱가포르' }, product, {});
  assert.deepEqual(sg.map((group) => group.title), ['추가 확인', '기본 선적서류', '싱가포르 서류·절차']);
  assert.ok(sg[2].rows.some((row) => row.id === 'ccp'));
  const fr = build_checklist({ code: 'fr', name: '프랑스' }, product, {});
  const fr_ids = fr.flatMap((group) => group.rows.map((row) => row.id));
  assert.ok(['delta', 'ens', 'eori', 'rita'].every((id) => fr_ids.includes(id)));
  assert.ok(!fr_ids.includes('ccp'));
});

// PR #21 재검토: HS 값은 있으나 확인 전인 제품이 체크리스트에서 ‘미등록’으로 나오던 문제
test('HS 세 상태: ① 값 없음 → HS 6자리 미등록, ② 확인 전 → 등록값·확인 필요, ③ 확인됨 → 기존 후보 조회', () => {
  const make = (hs: { value: string | null; status: string }) => read_product({ code: 'hs-state-test', name_ko: '시험용 HS 상태 제품',
    components: [{ name: '쌀떡', amount: 1, unit: 'g', quantity: 1 }],
    fields: [{ key: 'export.hs6', value: hs.value, raw: hs.value, status: hs.status, status_label: hs.status === 'confirmed' ? '확인됨' : hs.status === 'needs_check' ? '확인 필요' : '미확인',
      usable: hs.status === 'confirmed', wait_label: null } as any] });
  const missing = make({ value: null, status: 'missing' });
  const pending = make({ value: '190190', status: 'needs_check' });
  const done = make({ value: '190190', status: 'confirmed' });
  assert.deepEqual([hs_stage(missing), hs_stage(pending), hs_stage(done)], ['missing', 'needs_check', 'confirmed']);
  assert.equal(pending.hs6, null); // 후보 조회 키 없음 → 싱가포르 후보 요청 0건
  const a = classification(missing), b = classification(pending), c = classification(done);
  assert.equal(a.title, 'HS 6자리 미등록');
  assert.match(a.follow_up!.action, /HS 6자리를 확인/);
  assert.equal(b.title, 'HS 190190 등록 · 확인 필요');
  assert.match(b.reason, /HS 190190가 등록돼 있지만 아직 확인된 코드가 아니어서\(확인 필요\)/);
  assert.doesNotMatch(`${b.title} ${b.reason} ${b.follow_up!.action}`, /미등록|등록되지/);
  assert.equal(b.follow_up!.action, '제품 관리에서 등록된 HS 6자리(190190)를 확인한 뒤, 수출국의 세부 품목 분류를 검토하세요.');
  // 국가 공통 문구: 자동 후보 조회를 예고하지 않는다(프랑스에는 자동 조회가 없음)
  assert.doesNotMatch(`${b.reason} ${b.follow_up!.action}`, /후보를 조회|조회합니다|조회할 수 있/);
  assert.equal(c.title, '현지 세부 분류 확인 필요');
  assert.match(c.reason, /HS 190190/);
});

// HS 미등록 안내 정리: 같은 HS 없는 제품을 두 나라에서 비교. 판정·조회 키는 같고 안내만 국가별로 다르다.
test('HS 미등록 안내: 공통 문구 + 싱가포르 후보 조회 조건 / 프랑스 CN 직접 입력, 조회 대기는 싱가포르 카드에만', async () => {
  const { hs_missing_notice, hs_country_notice } = await import('../src/features/regulations/hs6.ts');
  const { sg_hs_view } = await import('../src/features/regulations/sg_hs_view.ts');
  const product = fixture([{ name: '조랭이떡', value: '없음' }]);
  assert.equal(product.hs6, null); // 후보 조회 키 없음 → 두 나라 모두 싱가포르 후보 요청 0건
  assert.equal(hs_missing_notice, '제품 관리에 HS 6자리가 아직 등록되지 않았어요. 기본 서류와 원료 검토는 계속할 수 있어요.');
  const sg = classification(product, undefined, 'sg'), fr = classification(product, undefined, 'fr');
  assert.equal(sg.title, 'HS 6자리 미등록');
  assert.equal(fr.title, 'HS 6자리 미등록');
  assert.equal(sg.reason, `${hs_missing_notice} 확인된 HS 6자리가 있어야 싱가포르 8자리 후보를 조회할 수 있어요.`);
  assert.equal(fr.reason, `${hs_missing_notice} 필요한 경우 제품 특성 단계에서 CN 8자리와 대조 근거를 직접 입력할 수 있어요.`);
  assert.deepEqual(sg.follow_up, fr.follow_up); // 할 일·판정은 국가와 무관
  for (const text of [fr.title, fr.reason, fr.follow_up!.action]) {
    // 프랑스: 자동 조회를 예고하거나 HS 등록을 CN 검토의 선행 조건처럼 말하지 않는다
    assert.doesNotMatch(text, /조회|싱가포르|HS 6자리가 있어야|확인되면|확인·저장하면/, text);
  }
  for (const text of [sg.title, fr.title, sg.reason, fr.reason]) assert.doesNotMatch(text, /조회 대기/);
  // 싱가포르 HS 카드는 ‘조회 대기’와 후보 조회 조건을 유지한다
  assert.deepEqual(sg_hs_view(null, 'loading'), { kind: 'waiting', title: '조회 대기', note: hs_country_notice.sg });
});
