// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/products_nutrition_import_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { apply_all } from '@/features/products/apply_changes';
import { extract_from_text, file_to_text, to_changes, type Catalog } from '@/features/products/extract';
import type { ProductDetail } from '@/features/products/data';
import * as sample from '@/features/products/sample';
import { new_comp, type ProductForm } from '@/features/products/form';
import { import_value_issue } from '@/features/products/import_validation';

test('새 성적서에 다시 적힌 동일 영양값은 유지하고 자료에 없는 값은 비운다', () => {
  const component = new_comp();
  component.name = '쌀떡';
  component.amount = '100';
  component.nutrition_source = '기존 성적서 (100g당)';
  component.nutrition.kcal = '260';
  component.nutrition.carb_g = '44.5';
  component.nutrition.sodium_mg = '100';
  const form = { comps: [component], answers: {} } as ProductForm;
  const catalog: Catalog = [
    { id: 'kcal', key: `component:${component.id}:nutrition.kcal`, scope: '쌀떡', label: '열량', current: '260' },
    { id: 'carb', key: `component:${component.id}:nutrition.carb_g`, scope: '쌀떡', label: '탄수화물', current: '44.5' },
  ];
  const changes = to_changes({
    mentioned_products: [], new_components: [],
    fields: [
      { id: 'kcal', value: '280', evidence: '열량 280 kcal' },
      { id: 'carb', value: '44.5', evidence: '탄수화물 44.5 g' },
    ],
  }, catalog, {}, '100g당\n열량 280 kcal\n탄수화물 44.5 g', '새 성적서');

  apply_all(form, changes);

  assert.equal(form.comps[0].nutrition.kcal, '280');
  assert.equal(form.comps[0].nutrition.carb_g, '44.5');
  assert.equal(form.comps[0].nutrition.sodium_mg, '');
  assert.equal(form.comps[0].nutrition_source, '새 성적서 (100g당)');
});

function fixture(name_en: string): ProductDetail {
  const product = { ...sample.sample_products[0], name_ko: '가상 떡볶이', name_en };
  return {
    product, ingredients: [], exportInfo: null, packaging: [], labelTexts: [], statuses: [],
    components: sample.sample_components.map((component) => ({
      component, nutrition: null, amount: 100, unit: 'g', quantity: 1, sort_order: 1,
    })),
  };
}

test('영문 CSV에서 선택한 행의 HS만 읽고 빈 HS를 다른 맛으로 채우지 않는다', async () => {
  const filename = 'products.csv';
  const bytes = new TextEncoder().encode('Product Name,HS Code\nOriginal Tteokbokki,\nSpicy Tteokbokki,190190').buffer;
  const { text } = await file_to_text(filename, bytes);
  const original = await extract_from_text(text, fixture('Original Tteokbokki'), [], {}, filename);
  const spicy = await extract_from_text(text, fixture('Spicy Tteokbokki'), [], {}, filename);
  assert.equal(original.changes.some((change) => change.key.endsWith(':hs6')), false);
  assert.equal(spicy.changes.find((change) => change.key.endsWith(':hs6'))?.value, '190190');
});

test('여러 시료의 결과를 해당 구성품에만 연결하고 미등록 시료는 건너뛴다', async () => {
  const detail = fixture('Original Tteokbokki');
  const report = '영양성분 분석 결과\n100g당\n시료명: 조랭이떡\n열량 280 kcal\n시료명: 대파 참깨 고명\n나트륨 400 mg\n시료명: 미등록 시료\n나트륨 900 mg';
  const result = await extract_from_text(report, detail, [], {}, '가상 성적서.txt');
  const sodium = result.changes.filter((change) => change.key.endsWith(':nutrition.sodium_mg'));
  assert.deepEqual(sodium.map(({ scope, value }) => [scope, value]), [['대파 참깨 고명', '400 mg']]);
  assert.ok(result.changes.some(({ scope, key }) => scope === '조랭이떡' && key.endsWith(':nutrition.kcal')));
  assert.ok(result.warnings.some((warning) => warning.includes('시료 1개')));
});

test('이름 없이 시료 번호만 여러 개 있으면 영양값을 자동 적용하지 않는다', async () => {
  const report = '영양성분 분석 결과\n100g당\n시료번호: A\n열량 280 kcal\n시료번호: B\n나트륨 400 mg';
  const result = await extract_from_text(report, fixture('Original Tteokbokki'));
  assert.deepEqual(result.changes, []);
  assert.ok(result.warnings.some((warning) => warning.includes('여러 시료 번호')));
});

test('공백으로 구분한 시료명도 구성품별로 나누고 빈 시료명에는 값을 적용하지 않는다', async () => {
  const report = '영양성분 분석 결과\n100g당\n시료명 조랭이떡\n열량 280 kcal\n검체 명 대파 참깨 고명\n나트륨 400 mg\n시료명:\n열량 900 kcal';
  const result = await extract_from_text(report, fixture('Original Tteokbokki'));
  const values = result.changes.filter(({ key }) => /nutrition\.(kcal|sodium_mg)$/.test(key));
  assert.deepEqual(values.map(({ scope, value }) => [scope, value]), [['조랭이떡', '280 kcal'], ['대파 참깨 고명', '400 mg']]);
  assert.ok(result.warnings.some((warning) => warning.includes('시료 1개')));
});

test('시료 번호를 공백으로 구분하고 하나에 이름이 빠졌으면 자료를 보류한다', async () => {
  const report = '영양성분 분석 결과\n100g당\n시료번호 A\n시료명 조랭이떡\n열량 280 kcal\n시료번호 B\n나트륨 400 mg';
  const result = await extract_from_text(report, fixture('Original Tteokbokki'));
  assert.deepEqual(result.changes, []);
  assert.match(result.excluded_reason ?? '', /여러 시료 번호/);
});

test('한글명과 영문명이 한 자료에 있으면 새 제품의 두 이름을 함께 읽는다', async () => {
  const detail = fixture('');
  detail.product.name_ko = '새 제품';
  detail.components = [];
  for (const english_label of ['영문 제품명', 'Product name']) {
    const filename = '가상 새 제품.txt';
    const bytes = new TextEncoder().encode(`제품명: 가상 떡볶이\n${english_label}: Test Tteokbokki\n구성품 양 개수\n떡 100 g 1`).buffer;
    const { text } = await file_to_text(filename, bytes);
    const result = await extract_from_text(text, detail, [], {}, filename);
    assert.equal(result.changes.find(({ key }) => key.endsWith(':name_ko'))?.value, '가상 떡볶이');
    assert.equal(result.changes.find(({ key }) => key.endsWith(':name_en'))?.value, 'Test Tteokbokki');
  }
});

test('각각 한글·영문명이 있는 다른 제품의 값은 섞지 않는다', async () => {
  const report = '제품명: 다른 떡볶이\n영문 제품명: Other Tteokbokki\nHS 코드: 190190\n제품명: 가상 떡볶이\n영문 제품명: Test Tteokbokki\nHS 코드: 190230';
  const current = await extract_from_text(report, fixture('Test Tteokbokki'));
  assert.equal(current.changes.find(({ key }) => key.endsWith(':hs6'))?.value, '190230');
  const fresh = fixture('');
  fresh.product.name_ko = '새 제품';
  const unselected = await extract_from_text(report, fresh);
  assert.deepEqual(unselected.changes, []);
  assert.match(unselected.excluded_reason ?? '', /행을 하나로 확인할 수 없어요/);
});

test('구분자나 값이 없는 시료명 줄의 뒤쪽 수치를 이전 시료에 연결하지 않는다', async () => {
  const prefix = '영양성분 분석 결과\n100g당\n시료명 조랭이떡\n열량 280 kcal';
  for (const heading of ['시료명', '시료 명 ', '검체명', 'Sample name']) {
    const result = await extract_from_text(`${prefix}\r\n${heading}\r\n나트륨 700 mg`, fixture(''));
    assert.ok(result.changes.some(({ key }) => key.endsWith(':nutrition.kcal')));
    assert.ok(!result.changes.some(({ key }) => key.endsWith(':nutrition.sodium_mg')));
    assert.ok(result.warnings.some((warning) => warning.includes('시료 1개')));
  }
});

test('제품명 뒤에 공백만 있는 문서에서 현재 제품 HS를 골라 읽는다', async () => {
  const text = '제품명 다른 떡볶이\nHS 코드: 190190\n제품명 가상 떡볶이\nHS 코드: 190230';
  const result = await extract_from_text(text, fixture(''), [], {}, '두 제품.txt');
  assert.equal(result.changes.find(({ key }) => key.endsWith(':hs6'))?.value, '190230');
});

test('엑셀에서 시료명 열이 맨 앞이 아니거나 비어 있어도 행별 영양값이 섞이지 않는다', async () => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('영양성분 분석');
  sheet.addRows([
    ['열량', '시료명', '기준', '나트륨'],
    ['280 kcal', '조랭이떡', '100g당', ''],
    ['', '', '100g당', '700 mg'],
    ['', '대파 참깨 고명', '100g당', '400 mg'],
  ]);
  const buffer = await book.xlsx.writeBuffer();
  const { text } = await file_to_text('가상 성적서.xlsx', Uint8Array.from(new Uint8Array(buffer)).buffer);
  const result = await extract_from_text(text, fixture(''), [], {}, '가상 성적서.xlsx');
  assert.deepEqual(result.changes.filter(({ key }) => /nutrition\.(kcal|sodium_mg)$/.test(key))
    .map(({ scope, value }) => [scope, value]), [['조랭이떡', '280 kcal'], ['대파 참깨 고명', '400 mg']]);
});

test('입수·중량 앞 통화 표기는 제외하고 단가 앞 통화 표기는 허용한다', () => {
  const base = { scope: '제품', label: '', current: null, answer: '', evidence: '' };
  assert.ok(import_value_issue({ ...base, key: 'product:id:units_per_ctn', value: 'USD 20' }));
  assert.ok(import_value_issue({ ...base, key: 'product:id:ctn_net_kg', value: 'USD 3.5 kg' }));
  assert.equal(import_value_issue({ ...base, key: 'product:id:unit_price', value: 'USD 3.5' }), undefined);
});
