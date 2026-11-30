// 규제 탭 3단계 화면의 제품 질문·시연 판단 시험 (초안 시험을 현재 HS 규칙에 맞게 옮김)
// node --test tests/regulations_screening_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { animal_finding, classification, product_questions, read_product } from '../src/features/regulations/screening.ts';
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

test('테스트 떡볶이처럼 HS가 비어 있으면 미등록 · 조회 대기', () => {
  const product = fixture([{ name: '조랭이떡', value: '없음' }]);
  assert.equal(product.hs6, null);
  assert.equal(product.hs.kind, 'not_registered');
  assert.equal(classification(product).title, 'HS 미등록 · 조회 대기');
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
