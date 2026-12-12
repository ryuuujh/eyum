// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/products_nutrition_import_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { apply_all, nutrient_value } from '@/features/products/apply_changes';
import { extract_from_text, file_to_text, to_changes, type Catalog } from '@/features/products/extract';
import type { ProductDetail } from '@/features/products/data';
import * as sample from '@/features/products/sample';
import { new_comp, type ProductForm } from '@/features/products/form';
import { import_exclusions, import_value_issue, validate_import_selection } from '@/features/products/import_validation';
import { can_confirm_with_source, review_evidence_display, review_source, review_value } from '@/features/products/check_sources';
import type { TodoItem } from '@/features/products/view';
import { form_issues, next_statuses, parse_label_nutrition, to_form, to_rows } from '@/features/products/form';
import { keep_changed_components } from '@/features/products/component_edit_payload';
import { merge_product_edits } from '@/features/products/merge_product_edits';
import { IMAGE_GUIDANCE, MAX_UPLOAD_BYTES, TOO_BIG, material_file_issue } from '@/features/products/components/upload_limits';
import { write_zip } from '@/features/certificates/coa_zip';
import { extra_nutrition_totals, type ExtraNutrient } from '@/features/products/extra_nutrition';
import { split_by_product } from '@/features/products/product_split';
import { summary_workbook } from '@/features/products/excel';
import { request_home_notice } from '@/features/home/notice_request';
import { to_shared } from '@/features/products/share';
import { accessory_lines, consignee_address } from '@/features/export_documents/calc';
import { normalize_doc } from '@/features/export_documents/storage';
import { map_product } from '@/features/labels/adapters/product_mapper';
import { validate_product } from '@/features/labels/adapters/product_validator';

test('음수나 퍼센트는 영양 수치로 반영하지 않고 0과 명시 단위를 보존한다', () => {
  assert.equal(nutrient_value('sodium_mg', '-21 mg'), '');
  assert.equal(nutrient_value('sodium_mg', '21%'), '');
  assert.equal(nutrient_value('sodium_mg', '0 mg'), '0');
  assert.equal(nutrient_value('sodium_mg', '1,050 µg'), '1.05');
  assert.equal(nutrient_value('sodium_mg', '1.050 mg'), '1.05');
  assert.equal(parse_label_nutrition('100g당 열량 −25 kcal').values.kcal, '');
});

test('100g당 열량과 1회 제공량당 나트륨은 같은 표시 영양표로 저장하지 않는다', () => {
  const value = '100g당 열량 240 kcal\n1회 제공량당 나트륨 500 mg';
  assert.equal(parse_label_nutrition(value).values.sodium_mg, '');
  assert.match(import_value_issue({ key: 'product:x:label_nutrition', label: '', scope: '', current: null, value, answer: '' }) ?? '', /기준이 섞여/);
});

test('거절된 100mL당 성적서가 양이 빈 구성품의 단위를 바꾸거나 구성품을 만들지 않는다', () => {
  const component = new_comp();
  component.name = '가상 소스';
  const form = { comps: [component], answers: {} } as ProductForm;
  const invalid = (id: string) => ({
    key: `component:${id}:nutrition.sodium_mg`, scope: '', label: '',
    current: null, value: '21%', answer: '', material_nutrition_bases: ['mL'] as ['mL'],
  });
  assert.equal(apply_all(form, [invalid(component.id), invalid('new~가상 고명')]).size, 2);
  assert.equal(component.unit, 'g');
  assert.deepEqual(form.comps, [component]);
});

test('구성품 없는 제품의 외부 영양 엑셀에 자기 참조 합계가 없다', async () => {
  const detail = { ...fixture(''), components: [] };
  const result = await summary_workbook(detail, true, ['nutrition']);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(result.buffer);
  assert.equal(workbook.worksheets[0].getCell('C5').value, '—');
});

test('HOME 제품 알림에는 현재 계정 토큰만 보내고 로그아웃 뒤에는 제거한다', async () => {
  const headers: (string | null)[] = [];
  const fetcher: typeof fetch = async (_, init) => {
    headers.push(new Headers(init?.headers).get('authorization'));
    return new Response(null, { status: 204 });
  };
  for (const token of ['writer-a', 'reader-b', undefined]) {
    await request_home_notice('/api/products/notices', async () => token, fetcher);
  }
  await request_home_notice('/api/labels/notices', async () => 'reader-b', fetcher);
  assert.deepEqual(headers, ['Bearer writer-a', 'Bearer reader-b', null, null]);
});

test('외부 API와 엑셀에 내부 가액을 넣지 않고 라벨에는 확인된 이름만 넘긴다', async () => {
  const detail = fixture('Review Cup Tteok 42');
  detail.exportInfo = { unit_price: 4321.25, currency: 'EUR' } as ProductDetail['exportInfo'];
  detail.statuses = [{ entity_type: 'product', entity_id: detail.product.id, field_key: 'name_en', status: 'confirmed' }] as ProductDetail['statuses'];
  const external = to_shared(detail, { for: '서류', external: true });
  assert.equal(external.fields.some((field) => field.field === 'unit_price'), false);
  const label = map_product(validate_product(to_shared(detail, { for: '라벨', external: true })));
  assert.equal(label.product_name.en, 'Review Cup Tteok 42');
  const result = await summary_workbook(detail, true, ['export']);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(result.buffer);
  assert.doesNotMatch(JSON.stringify(workbook.worksheets[0].getSheetValues()), /4321\.25|단가/);
});

test('부속물품의 다른 통화 기본가를 쓰지 않고 명시한 무상 0과 프랑스 주소를 유지한다', () => {
  const doc = normalize_doc({ currency: 'EUR' });
  // 12/07부터 부속물품 중량은 직접 입력하지 않고 제품 관리 CTN 값으로 계산한다 (N.W = CTN 순중량 × 개 수 ÷ CTN 입수, G.W = CTN 총중량 × 개 수 ÷ CTN 입수)
  const accessory = { option_id: 'sample-b', name_ko: '컵', option_name: '무광', name_en: 'Cup', hs6: null, hsk10: null, units_per_ctn: 10, ctn_net_kg: 3.125, ctn_gross_kg: 3.75, ctn_size_cm: null, unit_price: 3.75, currency: 'SGD' };
  assert.equal(accessory_lines([accessory], doc)[0].price_pending, true);
  doc.accessories[accessory.option_id] = { qty: 4, price: 0 };
  const [line] = accessory_lines([accessory], doc);
  assert.deepEqual([line.price_pending, line.amt, line.nw, line.gw], [false, 0, 1.25, 1.5]);
  assert.equal(consignee_address({ ...doc.buyer, line1: '12 bis rue des Fleurs', line2: 'Bâtiment C', postal: '69003', city: 'Lyon' }, 'fr'),
    '12 bis rue des Fleurs, Bâtiment C, 69003 Lyon, FRANCE');
});

test('업로드 한도 경계에서 가상 파일 크기를 구분한다', () => {
  const file = { name: 'fixture.eml', type: 'message/rfc822' };
  assert.equal(material_file_issue({ ...file, size: 9_999_997 }), undefined);
  assert.equal(material_file_issue({ ...file, size: 10_000_001 }), TOO_BIG);
  assert.ok(material_file_issue({ ...file, size: 0 }));
  assert.equal(material_file_issue({ name: 'fixture.heic', type: 'image/heic', size: 1024 }), IMAGE_GUIDANCE);
});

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

test('추가 영양성분은 원문이 일치할 때 미리보기, 적용, 저장 데이터에 수치·단위·기준·출처가 남는다', () => {
  const detail = fixture('');
  const form = to_form(detail);
  const catalog: Catalog = [{ key: `component:${form.comps[0].id}:amount`, id: 'f1', scope: form.comps[0].name, label: '양', current: '100 g' }];
  const material = '100g당\n칼슘 120 mg\n비타민 C 35 mg';
  const response = { fields: [], mentioned_products: [], new_components: [], extra_nutrients: [
    { component: form.comps[0].name, name: '칼슘', value: 120, unit: 'mg' as const, evidence: '칼슘 120 mg' },
    { component: form.comps[0].name, name: '비타민 C', value: 350, unit: 'mg' as const, evidence: '비타민 C 35 mg' },
  ] };
  const result = to_changes(response, catalog, {}, material, '성적서.txt');
  assert.equal(result.length, 1);
  const plan = validate_import_selection(form, [result]);
  assert.equal(plan.accepted[0].length, 1);
  apply_all(form, plan.accepted[0]);
  const stored = to_rows(form, detail).components[0].extra_nutrition;
  assert.deepEqual(stored, [{ name: '칼슘', value: 120, unit: 'mg', basis: '100g', source: '성적서.txt' }]);
  assert.deepEqual(to_changes(response, catalog, {}, `${material}\n100mL당`, '성적서.txt'), []);
});

test('추가 성분 합산은 단위를 환산하고 미측정 구성품 또는 실중량이 없으면 보류한다', () => {
  const items = fixture('').components.slice(0, 2);
  const calcium: ExtraNutrient = { name: '칼슘', value: 120, unit: 'mg', basis: '100g', source: '성적서' };
  items[0] = { ...items[0], amount: 50, component: { ...items[0].component, extra_nutrition: [calcium] } };
  items[1] = { ...items[1], amount: 25, unit: 'mL', component: { ...items[1].component, extra_nutrition: [{ ...calcium, name: 'Calcium', value: 0.2, unit: 'g' }] } };
  assert.equal(extra_nutrition_totals(items, 1, null)[0].total, null);
  items[1].component.unit_weight_g = 20;
  assert.deepEqual(extra_nutrition_totals(items, 1, 70)[0], { name: '칼슘', unit: 'mg', total: 100, held: null, per_serving: 100, per_100g: 142.8571429 });
  items[1].component.extra_nutrition = [];
  assert.equal(extra_nutrition_totals(items, 1, 70)[0].total, null);
  assert.equal(extra_nutrition_totals(items, 1, 70)[0].held, `${items[1].component.name} 값 없음`);
});

test('다중 제품 자료에서 선택한 영문 제품의 구간만 읽는다', async () => {
  const text = 'Net weight: 999 g\nProduct name: CUP TOTTEOK\nNet weight: 110 g\nProduct name: Kool TobiS\nNet weight: 240 g';
  const sections = split_by_product(text, false, false);
  assert.deepEqual(sections.map(({ product }) => product), ['CUP TOTTEOK', 'Kool TobiS']);
  assert.doesNotMatch(sections[1].text, /CUP TOTTEOK|110|999/);
  assert.match(sections[1].text, /Net weight: 240 g/);
  const detail = fixture('');
  detail.product.name_ko = '새 제품';
  const result = await extract_from_text(sections[1].text, detail, [], {}, 'labels.docx');
  assert.equal(result.changes.find(({ key }) => key.endsWith(':name_en'))?.value, 'Kool TobiS');
});

test('HTML 표의 행 소속과 빈 제품명을 구분하고 스크립트와 배합비 열은 읽지 않는다', async () => {
  const raw = `<html><head><title>다른 제품</title></head><body>
    <script>HS 코드: 999999</script>
    <table><tr><th>제품명</th><th>HS 코드</th><th>CTN 순중량</th><th>배합비</th></tr>
    <tr><td>가상 떡볶이</td><td></td><td>3.0&nbsp;kg</td><td>75%</td></tr>
    <tr><td></td><td>190230</td><td></td><td></td></tr>
    <tr><td>다른 떡볶이</td><td>190190</td><td>3.5 kg</td><td></td></tr></table></body></html>`;
  const { text, dropped } = await file_to_text('포장.HTML', new TextEncoder().encode(raw).buffer);
  assert.ok(dropped.includes('배합비'));
  assert.doesNotMatch(text, /75%|999999|<table>/);
  const result = await extract_from_text(text, fixture(''), [], {}, '포장.HTML');
  assert.equal(result.changes.find(({ key }) => key.endsWith(':ctn_net_kg'))?.value, '3.0 kg');
  assert.ok(!result.changes.some(({ key }) => key.endsWith(':hs6')));
  assert.ok(result.warnings.some((warning) => warning.includes('제품명이 비어 있는 행')));
});

test('파일당 4MB·HTML 허용과 이미지 안내를 같은 기준으로 확인한다', () => {
  assert.equal(material_file_issue({ name: '사양.HTM', size: MAX_UPLOAD_BYTES, type: '' }), undefined);
  assert.equal(material_file_issue({ name: '사양.html', size: MAX_UPLOAD_BYTES + 1, type: 'text/html' }), TOO_BIG);
  assert.equal(material_file_issue({ name: '사진.heic', size: 4, type: '' }), IMAGE_GUIDANCE);
  assert.equal(material_file_issue({ name: '사진.txt', size: 4, type: 'image/png' }), IMAGE_GUIDANCE);
});

test('HTML 사양서의 항목·값 표를 읽고 가릴 열은 뺀다', async () => {
  const html = '<table><tr><th>제품명</th><td>가상 떡볶이</td></tr><tr><th>입수</th><td>24개</td></tr><tr><th>배합비</th><td>75%</td></tr></table>';
  const { text, dropped } = await file_to_text('사양.htm', new TextEncoder().encode(html).buffer);
  assert.equal(text, '제품명: 가상 떡볶이\n입수: 24개');
  assert.deepEqual(dropped, ['배합비']);
});

test('Word 파일을 읽고 제품명이 빈 표의 행을 섞지 않는다', async () => {
  const name = 'LABEL_HYEYUM ENG 10.14 (1).docx';
  const rows = [['제품명', 'HS 코드', 'CTN 순중량', '배합비'], ['가상 떡볶이', '', '3.0 kg', '75%'], ['', '190230', '', '']];
  const paragraph = (value: string) => `<w:p><w:r><w:t>${value}</w:t></w:r></w:p>`;
  const table = rows.map((row) => `<w:tr>${row.map((value) => `<w:tc>${paragraph(value)}</w:tc>`).join('')}</w:tr>`).join('');
  const bytes = await write_zip([{ name: 'word/document.xml', text: `<w:document><w:body>${paragraph('포장 사양')}<w:tbl>${table}</w:tbl></w:body></w:document>` }]).arrayBuffer();
  assert.equal(material_file_issue({ name, size: bytes.byteLength, type: '' }), undefined);
  const { text, dropped } = await file_to_text(name, bytes);
  assert.match(text, /포장 사양/);
  assert.equal(dropped[0], '배합비');
  assert.doesNotMatch(text, /190230|75%/);
  const result = await extract_from_text(text, fixture(''), [], {}, name);
  assert.equal(result.changes.find(({ key }) => key.endsWith(':ctn_net_kg'))?.value, '3.0 kg');
  assert.ok(result.warnings.some((warning) => warning.includes('제품명이 비어 있는 행')));
  await assert.rejects(file_to_text(name, new ArrayBuffer(0)), /Word 파일을 열 수 없음/);
});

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
  assert.match(unselected.excluded_reason ?? '', /행을 하나로 확인 불가/);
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

test('출처와 근거가 남은 확인 필요 값만 파일별 확정 대상으로 삼는다', () => {
  const item = {
    def: { key: 'name_en' }, value: 'Demo Tteokbokki',
    row: { status: 'needs_check', updated_at: '2026-12-04T10:31:20.123Z', note: 'AI가 자료에서 읽음 (제품 사양 (새판).pdf): "English name: Demo Tteokbokki"' },
  } as TodoItem;
  assert.deepEqual(review_source(item), { file: '제품 사양 (새판).pdf', evidence: 'English name: Demo Tteokbokki', group: '제품 사양 (새판).pdf · 2026-12-04 10:31' });
  // 같은 파일 이름이라도 다른 시각에 읽은 값은 다른 묶음
  assert.notEqual(review_source(item)!.group, review_source({ ...item, row: { ...item.row!, updated_at: '2026-12-05T09:00:00Z' } })!.group);
  assert.equal(review_source({ ...item, def: { ...item.def, key: 'hs6' } }), null);
  assert.equal(review_source({ ...item, row: { ...item.row!, note: 'AI가 자료에서 읽음 (제품 사양.pdf): ""' } }), null);
  assert.equal(review_source({ ...item, row: { ...item.row!, status: 'on_hold' } }), null);
  assert.equal(can_confirm_with_source(item), true);
  assert.equal(can_confirm_with_source({ ...item, row: { ...item.row!, note: 'AI가 자료에서 읽음 (포장.eml): "단가: [금액1]"' } }), false);
  assert.equal(review_value({ ...item, def: { ...item.def, key: 'ctn_net_kg' }, value: '3.6', raw: 3.6 }), '3.6 kg');
  const price = { ...item, def: { ...item.def, key: 'unit_price' }, value: '2.4', raw: 2.4,
    row: { ...item.row!, note: 'AI가 자료에서 읽음 (포장.eml): "단가: [금액1]"' } };
  assert.equal(review_evidence_display(price).needs_original, true);
  assert.deepEqual(review_evidence_display({ ...price, row: { ...price.row, note: 'AI가 자료에서 읽음 (포장.eml): "자료 원문 단가: 2.40 USD"' } }),
    { evidence: '2.40 USD', needs_original: false });
});

test('내부 단가의 원문 표기는 가림 토큰 원값에서만 가져온다', () => {
  const catalog: Catalog = [{ id: 'price', key: 'product:id:unit_price', scope: '제품', label: '단가', current: '2.4', internal: true }];
  const result = { mentioned_products: [], new_components: [], fields: [
    { id: 'price', value: '[금액1]', evidence: '단가: [금액1] / 주소 [주소1]' },
  ] };
  const [change] = to_changes(result, catalog, { '[금액1]': '2.40 USD', '[주소1]': '비공개 주소' });
  assert.equal(change.evidence, '자료 원문 단가: 2.40 USD');
  assert.deepEqual(to_changes(result, catalog, {}), []);
});

test('잘못된 TXT 수출 항목은 미리보기에 남고 빈 칸에는 제외 사유를 저장한다', async () => {
  const detail = fixture('');
  const form = to_form(detail);
  const text = '제품명: 가상 떡볶이\nHS 코드: 19023\nCTN 순중량: 미정\nCTN 크기: 52 × 38';
  const result = await extract_from_text(text, detail, [], {}, '오류.txt');
  const plan = validate_import_selection(form, [result.changes]);
  const excluded = import_exclusions(result.changes, plan.blocked);
  assert.deepEqual(excluded.map(({ key }) => key.split(':').at(-1)).sort(), ['ctn_net_kg', 'ctn_size', 'hs6']);
  assert.equal(plan.accepted[0].length, 0);
  form.import_exclusions = Object.fromEntries(excluded.map(({ key, reason }) => [key, reason]));
  form.exp.hs6 = '190230';
  const statuses = next_statuses(form, detail);
  assert.match(statuses.find(({ field_key }) => field_key === 'ctn_net_kg')?.note ?? '', /자료에 있었으나 제외/);
  assert.equal(statuses.find(({ field_key }) => field_key === 'hs6')?.note, null);
});

test('점이 있는 HS와 복합 팔레트 문구에서 올바른 값을 읽고 저장한다', async () => {
  const detail = fixture('');
  const form = to_form(detail);
  const original_dimensions = form.exp.pallet_l_cm;
  const source = '제품명: 가상 떡볶이\nHS 코드: 1902.30 (확인 필요)\n팔레트 적재: 1100×1100 팔레트 5단, 40 CTN';
  const { changes } = await extract_from_text(source, detail, [], {}, '포장사양.txt');
  const plan = validate_import_selection(form, [changes]);
  assert.equal(plan.accepted[0].filter(({ key }) => /:(hs6|pallet_ctn_count)$/.test(key)).length, 2);
  apply_all(form, plan.accepted[0]);
  const applied = form;
  assert.equal(applied.exp.hs6, '190230');
  assert.equal(applied.exp.pallet_ctn_count, '40');
  assert.equal(applied.exp.pallet_l_cm, original_dimensions);

  applied.exp.hs6 = '1902.30';
  applied.exp.hsk10 = '1902.30-9000';
  assert.equal(form_issues(applied).some(({ field }) => field === 'hs6' || field === 'hsk10'), false);
  assert.equal(to_rows(applied, detail).exportInfo?.hs6, '190230');
  for (const [key, value] of [
    ['hs6', '1902.3000'],
    ['hs6', '19023'],
    ['pallet_ctn_count', '20~40 CTN'],
    ['pallet_ctn_count', '1100×1100 팔레트 5단'],
  ]) {
    const change = changes.find((item) => item.key.endsWith(`:${key}`));
    assert.ok(change);
    assert.ok(import_value_issue({ ...change, value }));
  }
});

test('동명 구성품의 개당 양 오류는 이름과 순서가 아닌 구성품 ID로 연결한다', () => {
  const form = to_form(null);
  form.p.name_ko = '가상 떡볶이';
  const first = { ...new_comp(), name: '분말소스 치즈맛', amount: '20' };
  const second = { ...new_comp(), name: first.name, amount: '0' };
  for (const components of [[first, second], [second, first]]) {
    form.comps = components;
    assert.deepEqual(form_issues(form).map(({ tab, field, component_id }) => [tab, field, component_id]), [['comps', 'amount', second.id]]);
  }
});

test('같은 포장 항목의 값이 충돌하면 올린 순서와 관계없이 둘 다 보류한다', () => {
  const form = to_form(null);
  const base = { key: `product:${form.id}:units_per_ctn`, scope: '제품', label: '입수', current: null, answer: '' as const };
  const a = { ...base, value: '20개', material_source: 'A.txt' };
  const b = { ...base, value: '24개', material_source: 'B.txt' };
  for (const groups of [[[a], [b]], [[b], [a]]]) {
    const { accepted, blocked } = validate_import_selection(form, groups);
    assert.deepEqual(accepted, [[], []]);
    assert.equal(blocked.size, 2);
  }
  assert.deepEqual(validate_import_selection(form, [[a]]).accepted, [[a]]);
});

test('이름만 적힌 성적서는 동명 구성품의 순서를 바꿔도 어느 쪽에도 넣지 않는다', async () => {
  const detail = fixture('');
  const original = detail.components[0];
  const first = { ...original, component: { ...original.component, id: 'component-a', name: '시험용 소스' }, amount: 25 };
  const second = { ...first, component: { ...first.component, id: 'component-b' }, amount: 30 };
  const report = '시료명: 시험용 소스\n영양성분 분석 결과\n100g당\n열량 57 kcal';
  for (const components of [[first, second], [second, first]]) {
    const result = await extract_from_text(report, { ...detail, components }, [], {}, '가상 성적서.txt');
    assert.deepEqual(result.changes, []);
    assert.match(result.excluded_reason ?? '', /이름이 같은 구성품/);
  }
  const result = await extract_from_text(report, { ...detail, components: [first] }, [], {}, '가상 성적서.txt');
  assert.equal(result.changes.find(({ key }) => key.endsWith(':nutrition.kcal'))?.key, 'component:component-a:nutrition.kcal');
});

test('시료를 나누기 전에 현재 제품과 성적서의 완제품명을 대조한다', async () => {
  const report = '영양성분 분석 결과\n완제품명: 다른 떡볶이\n100g당\n시료명: 조랭이떡\n열량 280 kcal\n시료명: 대파 참깨 고명\n나트륨 400 mg';
  const detail = fixture('');
  const rejected = await extract_from_text(report, detail, [], {}, '가상 성적서.txt');
  assert.deepEqual(rejected.changes, []);
  assert.match(rejected.excluded_reason ?? '', /완제품명/);
  const accepted = await extract_from_text(report.replace('다른 떡볶이', '가상 떡볶이'), detail, [], {}, '가상 성적서.txt');
  assert.ok(accepted.changes.some(({ key }) => key.endsWith(':nutrition.kcal')));
  assert.ok(accepted.changes.some(({ key }) => key.endsWith(':nutrition.sodium_mg')));
});

test('엑셀에서 제품명이 빈 행은 앞 제품의 HS나 입수에 섞이지 않는다', async () => {
  const book = new ExcelJS.Workbook();
  book.addWorksheet('포장 사양').addRows([
    ['제품명', 'HS 코드', '입수', 'CTN 순중량'],
    ['가상 떡볶이', '', '', '3.0 kg'],
    ['', '190230', '24', ''],
    ['다른 떡볶이', '190190', '30', '3.5 kg'],
  ]);
  const bytes = Uint8Array.from(new Uint8Array(await book.xlsx.writeBuffer())).buffer;
  const filename = '가상 포장사양.xlsx';
  const { text } = await file_to_text(filename, bytes);
  const result = await extract_from_text(text, fixture(''), [], {}, filename);
  assert.ok(result.changes.some(({ key }) => key.endsWith(':ctn_net_kg')));
  assert.ok(!result.changes.some(({ key }) => /:(hs6|units_per_ctn)$/.test(key)));
  assert.ok(result.warnings.some((warning) => warning.includes('제품명이 비어 있는 행')));
});

test('독립적인 편집은 병합하고 같은 칸의 서로 다른 편집은 충돌로 본다', () => {
  const base = to_form(fixture(''));
  base.p.net_content_value = '180';
  base.exp.units_per_ctn = '24';
  const a = structuredClone(base);
  const b = structuredClone(base);
  a.p.net_content_value = '200';
  b.exp.units_per_ctn = '30';
  for (const [edited, latest] of [[a, b], [b, a]]) {
    const { form, conflicts } = merge_product_edits(base, edited, latest);
    assert.deepEqual(conflicts, []);
    assert.equal(form.p.net_content_value, '200');
    assert.equal(form.exp.units_per_ctn, '30');
  }
  b.p.net_content_value = '220';
  const conflict = merge_product_edits(base, a, b);
  assert.equal(conflict.conflicts.length, 1);
  assert.match(conflict.conflict_details[0], /내용량.*200.*220/);
});

test('입수와 연결 수량만 저장하면 기존 공유 구성품 데이터를 다시 쓰지 않는다', () => {
  const detail = fixture('');
  const base = to_form(detail);
  const edited = structuredClone(base);
  edited.exp.units_per_ctn = '15';
  edited.comps[0].amount = '45';
  const rows = keep_changed_components(to_rows(edited, detail), edited, base);
  assert.equal(rows.exportInfo?.units_per_ctn, 15);
  assert.equal(rows.links[0].amount, 45);
  assert.deepEqual([rows.components, rows.ingredients, rows.nutrition], [[], [], []]);
  edited.comps[0].nutrition_source = '새 성적서';
  const changed = keep_changed_components(to_rows(edited, detail), edited, base);
  assert.equal(changed.components[0].nutrition_source, '새 성적서');
});

test('서로 다른 포장 행은 병합하고 같은 숫자의 소수점 표기는 충돌하지 않는다', () => {
  const base = to_form(fixture(''));
  base.packaging = [{ part: '봉지', material: 'PP', separable: '' }, { part: '외박스', material: '종이', separable: '' }];
  const a = structuredClone(base);
  const b = structuredClone(base);
  a.packaging[0].material = 'PE';
  b.packaging[1].separable = '분리됨';
  a.exp.ctn_net_kg = '200';
  b.exp.ctn_net_kg = '200.0';
  const merged = merge_product_edits(base, a, b);
  assert.deepEqual(merged.conflicts, []);
  assert.equal(merged.form.packaging[0].material, 'PE');
  assert.equal(merged.form.packaging[1].separable, '분리됨');
  b.packaging[0].material = 'PET';
  assert.match(merge_product_edits(base, a, b).conflict_details[0], /봉지.*재질.*PE.*PET/);
});

test('구성품 단위와 양을 서로 다른 편집에서 변경하면 기준을 뒤섞지 않는다', () => {
  const base = to_form(fixture(''));
  const a = structuredClone(base);
  const b = structuredClone(base);
  a.comps[0].unit = 'mL';
  b.comps[0].amount = '20';
  const { conflicts, conflict_details } = merge_product_edits(base, a, b);
  assert.deepEqual(conflicts, [`unit:${base.comps[0].id}`]);
  assert.ok(conflict_details.some((label) => label.includes('양·영양 기준')));
});

test('시료명이 있는 성적서의 제품명이 현재 제품과 다르면 구성품 이름이 같아도 영양값을 적용하지 않는다', async () => {
  const report = '영양성분 분석 결과\n제품명: 다른 수출과자\n100g당\n시료명: 조랭이떡\n열량 280 kcal';
  const detail = fixture('');
  const rejected = await extract_from_text(report, detail, [], {}, '가상 성적서.txt');
  assert.deepEqual(rejected.changes, []);
  assert.match(rejected.excluded_reason ?? '', /완제품명/);
  const accepted = await extract_from_text(report.replace('다른 수출과자', '가상 떡볶이'), detail, [], {}, '가상 성적서.txt');
  assert.ok(accepted.changes.some(({ key }) => key.endsWith(':nutrition.kcal')));
});

test('같은 표를 CSV로 올려도 제품명이 빈 행은 앞 제품에 섞이지 않는다', async () => {
  const csv = '제품명,HS 코드,입수,CTN 순중량\n가상 떡볶이,,,3.0 kg\n,190230,24,\n다른 떡볶이,190190,30,3.5 kg\n';
  const filename = '가상 포장사양.csv';
  const { text } = await file_to_text(filename, new TextEncoder().encode(csv).buffer as ArrayBuffer);
  const result = await extract_from_text(text, fixture(''), [], {}, filename);
  assert.ok(result.changes.some(({ key }) => key.endsWith(':ctn_net_kg')));
  assert.ok(!result.changes.some(({ key }) => /:(hs6|units_per_ctn)$/.test(key)));
  assert.ok(result.warnings.some((warning) => warning.includes('제품명이 비어 있는 행')));
});

test('확인하는 사이 다른 사람이 값을 바꿨으면 바뀐 값을 확정하지 않는다', () => {
  const base = to_form(fixture(''));
  base.p.net_content_value = '166';
  const edited = structuredClone(base);
  const latest = structuredClone(base);
  latest.p.net_content_value = '200';
  const key = `product:${base.id}:net_content_value`;
  edited.answers[key] = 'confirm';
  const stale = merge_product_edits(base, edited, latest);
  assert.equal(stale.conflicts.length, 1);
  assert.match(stale.conflict_details[0], /166.*200/);
  const fresh = merge_product_edits(base, edited, structuredClone(base));
  assert.deepEqual(fresh.conflicts, []);
});

test('같은 구성품의 확인 상태를 서로 다르게 저장하면 충돌로 안내한다', () => {
  const base = to_form(fixture(''));
  const key = `component:${base.comps[0].id}:manufacturer_name`;
  const edited = structuredClone(base);
  const latest = structuredClone(base);
  edited.answers[key] = 'undecided';
  latest.answers[key] = 'asking_supplier';
  const merged = merge_product_edits(base, edited, latest);
  assert.equal(merged.conflicts.length, 1);
  assert.match(merged.conflict_details[0], /항목 확인 상태/);
});

// 12/4 리뷰: 구성품 목록을 통째로 충돌로 막지 않고 구성품(id)별로 합친다
function with_two_components() {
  const base = to_form(fixture(''));
  const first = { ...new_comp(), name: '가상 떡', amount: '100' };
  const second = { ...new_comp(), name: '가상 소스', amount: '20' };
  base.comps = [first, second];
  return { base, first, second };
}

test('한 명이 구성품을 추가해도 다른 구성품의 값 수정은 그대로 합쳐진다', () => {
  const { base } = with_two_components();
  const edited = structuredClone(base);
  edited.comps[0].amount = '120';
  const latest = structuredClone(base);
  latest.comps.push({ ...new_comp(), name: '가상 고명', amount: '5' });
  const merged = merge_product_edits(base, edited, latest);
  assert.deepEqual(merged.conflicts, []);
  assert.deepEqual(merged.form.comps.map((c) => c.name), ['가상 떡', '가상 소스', '가상 고명']);
  assert.equal(merged.form.comps[0].amount, '120');
});

test('내가 구성품을 추가하는 사이 다른 사람이 다른 구성품 값을 고쳐도 둘 다 반영된다', () => {
  const { base } = with_two_components();
  const edited = structuredClone(base);
  edited.comps.push({ ...new_comp(), name: '가상 고명', amount: '5' });
  const latest = structuredClone(base);
  latest.comps[1].amount = '25';
  const merged = merge_product_edits(base, edited, latest);
  assert.deepEqual(merged.conflicts, []);
  assert.equal(merged.form.comps.length, 3);
  assert.equal(merged.form.comps[1].amount, '25');
});

test('다른 사람이 삭제한 구성품을 내가 고쳤거나 같은 이름을 동시에 추가하면 충돌', () => {
  const { base } = with_two_components();
  const edited = structuredClone(base);
  edited.comps[1].amount = '30';
  const latest = structuredClone(base);
  latest.comps.splice(1, 1);
  const removed = merge_product_edits(base, edited, latest);
  assert.match(removed.conflict_details.join(' '), /가상 소스.*삭제한 구성품을 내가 수정/);
  // 고치지 않은 구성품을 다른 사람이 삭제한 것은 그대로 삭제
  const untouched = merge_product_edits(base, structuredClone(base), latest);
  assert.deepEqual(untouched.conflicts, []);
  assert.deepEqual(untouched.form.comps.map((c) => c.name), ['가상 떡']);
  const a = structuredClone(base), b = structuredClone(base);
  a.comps.push({ ...new_comp(), name: '가상 고명' });
  b.comps.push({ ...new_comp(), name: '가상 고명' });
  assert.match(merge_product_edits(base, a, b).conflict_details.join(' '), /같은 이름의 구성품을 다른 담당자도 추가/);
});

test('다른 사람이 바꾼 칸에는 내가 붙인 AI 근거 메모를 붙이지 않는다', () => {
  const base = to_form(fixture(''));
  base.p.net_content_value = '166';
  const edited = structuredClone(base);
  const latest = structuredClone(base);
  latest.p.net_content_value = '200';
  const key = `product:${base.id}:net_content_value`;
  edited.aiNotes = { [key]: 'AI가 자료에서 읽음: "166g"', [`product:${base.id}:name_en`]: 'AI가 자료에서 읽음: "x"' };
  const merged = merge_product_edits(base, edited, latest);
  assert.equal(merged.form.aiNotes?.[key], undefined);
  assert.ok(merged.form.aiNotes?.[`product:${base.id}:name_en`]);
});

test('양이 없는 성적서의 새 구성품도 자료 기준(/100g)으로 영양값을 받는다 (12/8)', () => {
  const form = { comps: [], answers: {} } as unknown as ProductForm;
  const material = '시험항목 단위 결과\n열량(kcal/100g) 기준없음 218.32\n나트륨(mg/100g) 기준없음 173.21';
  const changes = to_changes({
    mentioned_products: [], fields: [],
    new_components: [{ name: '떡볶이떡-S', fields: [
      { key: 'nutrition.kcal', value: '218.32 kcal', evidence: '열량(kcal/100g) 기준없음 218.32' },
      { key: 'nutrition.sodium_mg', value: '173.21 mg', evidence: '나트륨(mg/100g) 기준없음 173.21' },
    ] }],
  } as never, [], {}, material, '떡볶이떡-s 분석.pdf');
  assert.ok(changes.length >= 2);
  const blocked = apply_all(form, changes);
  assert.equal([...(blocked instanceof Map ? blocked.values() : [])].length, 0);
  assert.equal(form.comps.length, 1);
  assert.equal(form.comps[0].unit, 'g');
  assert.equal(form.comps[0].amount, '');
  assert.equal(form.comps[0].nutrition.kcal, '218.32');
  assert.equal(form.comps[0].nutrition.sodium_mg, '173.21');
});

test('표시 영양정보: kJ · µg 단위를 바꿔 읽고, 기준이 바뀌면 이전 값을 비운다 (12/8 PR #42 리뷰)', () => {
  const read = parse_label_nutrition('1회 제공량(110g)당 열량 840 kJ / 200 kcal, 나트륨 500 µg, 탄수화물 40 g(당류 5 g)');
  assert.equal(read.values.kcal, '200');
  assert.equal(read.values.sodium_mg, '0.5');
  assert.equal(read.values.carb_g, '40');
  assert.equal(read.values.sugar_g, '5');
  assert.equal(parse_label_nutrition('Energy 1046 kJ').values.kcal, '250');
  assert.equal(parse_label_nutrition('나트륨 21%').values.sodium_mg, '');
  const form = { comps: [], answers: {}, p: {}, exp: {}, label_nut: { basis: '100g당', values: { ...parse_label_nutrition('').values, kcal: '230', sodium_mg: '370' } } } as unknown as ProductForm;
  apply_all(form, [{ key: `product:p1:label_nutrition`, scope: '', label: '표시 영양정보', current: null, value: '1컵(110g)당 250 kcal', answer: '' }]);
  assert.equal(form.label_nut.basis, '1컵(110g)당');
  assert.equal(form.label_nut.values.kcal, '250');
  assert.equal(form.label_nut.values.sodium_mg, '');
});

test('동시 편집 합치기: 내가 고친 표시 영양정보 열량이 유지된다 (12/8 PR #42 리뷰)', () => {
  const base = to_form(null);
  base.label_nut = { basis: '1컵(110g)당', values: { ...base.label_nut.values, kcal: '250', sodium_mg: '410' } };
  const mine = structuredClone(base); mine.label_nut.values.kcal = '300';
  const other = structuredClone(base); other.p.name_en = 'Other edit';
  const { form, conflicts } = merge_product_edits(base, mine, other);
  assert.equal(form.label_nut.values.kcal, '300');
  assert.equal(form.p.name_en, 'Other edit');
  assert.deepEqual(conflicts, []);
});

test('사진에서 못 읽은 [판독 불가] 값은 적용하지 않는다 (12/8 PR #42 리뷰)', () => {
  assert.match(import_value_issue({ key: 'product:p1:manufacturer_name', scope: '', label: '제조원', current: null, value: '[판독 불가]', answer: '' }) ?? '', /읽지 못한/);
});

test('표 머리에 단위 · 기준이 있는 값: 나트륨(mg/100g) 173.21은 173.21 mg (12/8 PR #42 2차 리뷰)', () => {
  const read = parse_label_nutrition('열량(kcal/100g) 250 나트륨(mg/100g) 173.21 탄수화물(g/100g) 40');
  assert.equal(read.basis, '100g당');
  assert.equal(read.values.sodium_mg, '173.21');
  assert.equal(read.values.kcal, '250');
  assert.equal(read.values.carb_g, '40');
  // 구성품 성적서 칸도 같은 규칙
  assert.equal(nutrient_value('sodium_mg', '나트륨(mg/100g) 173.21'), '173.21');
  assert.equal(nutrient_value('sodium_mg', '173.21'), '173.21');
  assert.equal(nutrient_value('kcal', '100g당 57kcal'), '57');
  assert.equal(nutrient_value('sodium_mg', '1.2 g'), '1200');
});

test('표시 영양정보: 1회 제공량(110g)당 기준을 읽고, 이전 100g당 값을 남기지 않는다 (12/8 PR #42 2차 리뷰)', () => {
  assert.equal(parse_label_nutrition('1회 제공량(110g)당 열량 300 kcal').basis, '1회 제공량(110g)당');
  const make = () => ({ comps: [], answers: {}, p: {}, exp: {}, label_nut: { basis: '100g당', values: { ...parse_label_nutrition('').values, kcal: '230', sodium_mg: '370' } } } as unknown as ProductForm);
  const form = make();
  apply_all(form, [{ key: 'product:p1:label_nutrition', scope: '', label: '표시 영양정보', current: null, value: '1회 제공량(110g)당 열량 300 kcal', answer: '' }]);
  assert.equal(form.label_nut.values.kcal, '300');
  assert.equal(form.label_nut.values.sodium_mg, '');
  // 기준을 못 읽으면 이전 기준 값과 섞지 않고 기준 칸을 비워 사람이 적게 한다
  const unknown = to_form(null);
  unknown.label_nut = { basis: '100g당', values: { ...unknown.label_nut.values, kcal: '230', sodium_mg: '370' } };
  apply_all(unknown, [{ key: 'product:p1:label_nutrition', scope: '', label: '표시 영양정보', current: null, value: '열량 300 kcal', answer: '' }]);
  assert.equal(unknown.label_nut.basis, '');
  assert.equal(unknown.label_nut.values.sodium_mg, '');
  assert.ok(form_issues(unknown).some((e) => /기준/.test(typeof e === 'string' ? e : e.message)));
});

test('[판독 불가]가 섞인 구성품 이름으로는 새 구성품을 만들지 않는다 (12/8 PR #42 2차 리뷰)', () => {
  const change = { key: 'component:new~토핑 [판독 불가]:amount', scope: '토핑 [판독 불가] (새 구성품)', label: '양', current: null, value: '25 g', answer: '' as const };
  assert.match(import_value_issue(change) ?? '', /구성품 이름/);
  const form = { comps: [], answers: {}, p: {}, exp: {}, label_nut: { basis: '', values: parse_label_nutrition('').values } } as unknown as ProductForm;
  apply_all(form, [change]);
  assert.equal(form.comps.length, 0);
});
