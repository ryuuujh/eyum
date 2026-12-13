// 2026-12-13 최유진(담당자 결정): 혜윰은 수출자 = 제조원이다. 예전 [수출자 (선택)] 입력 칸을 [제조원 (선택)]으로 바꾸고,
// 그 값을 라벨 4종의 제조원 줄(Manufacturer·Fabricant, 원산지 바로 아래)에 낸다. 비어 있으면 줄을 뺀다(법정 필수 아님).
// 예전 방식(서버 환경변수 LABEL_MANUFACTURER로 4종에 자동 표기)은 없앴다. 저장 칸 이름은 예전 저장본과 맞추려고 exporter 그대로다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { review_production, apply_production } from '../services/label_output.ts';
import { generate_draft } from '../services/label_generator.ts';
import { empty_production, product_date_type } from '../services/workspace_state.ts';
import { optional_row_keys } from '../services/review_display.ts';
import { map_product } from '../adapters/product_mapper.ts';
import { validate_product } from '../adapters/product_validator.ts';

const product = map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json', import.meta.url), 'utf8'))));
const entry = (value) => ({ value, confirmed: true });
const maker = { name: entry('ACME'), address: entry('1 Sample-ro, Sample-si, Republic of Korea'), country: 'KR' };   // 시험용 가상 값
const input = (c, pack, over = {}) => ({ ...empty_production(product, c, pack), output_checks: { fr_date_ddm: true }, batch_id: 'B', export_id: 'E', date_type: product_date_type(product) ?? 'use_by', ...over });

test('4종 모두: [제조원 (선택)] 값이 원산지 바로 아래 제조원 줄(Manufacturer/Fabricant)에 나오고 수출자 줄은 비움 · FR은 끝의 국가명만 프랑스어', () => {
  for (const c of ['fr', 'sg']) for (const pack of ['unit', 'outer']) {
    const pr = review_production(product, c, pack, input(c, pack, { exporter: maker }));
    const d = apply_production(generate_draft(product, c, pack), pr);
    const keys = d.rows.map(r => r.key);
    assert.equal(keys[keys.indexOf('origin') + 1], 'manufacturer', `${c} ${pack} 원산지 다음`);
    const row = d.rows.find(r => r.key === 'manufacturer');
    assert.equal(row.title, c === 'fr' ? 'Fabricant' : 'Manufacturer');
    assert.equal(row.text, c === 'fr' ? 'ACME\n1 Sample-ro, Sample-si, Corée du Sud' : 'ACME\n1 Sample-ro, Sample-si, Republic of Korea');
    assert.equal(d.rows.find(r => r.key === 'exporter').text, '', '수출자 줄은 더 채우지 않음');
  }
});

test('선택 항목: 체크하지 않으면 빈 줄(라벨에서 빠짐)이고 사유도 없음 · 체크했는데 이름·주소가 없으면 사유', () => {
  assert.ok(optional_row_keys.includes('manufacturer'));
  for (const c of ['fr', 'sg']) {
    const none = review_production(product, c, 'unit', input(c, 'unit'));
    assert.equal(none.values.manufacturer, ''); assert.ok(!none.reasons.some(x => x.includes('제조원')));
    const half = review_production(product, c, 'unit', input(c, 'unit', { exporter: { ...maker, address: entry('') } }));
    assert.equal(half.values.manufacturer, ''); assert.ok(half.reasons.includes('제조원 이름·주소 확인 필요'));
  }
});

test('연결: 배포 설정 제조원 줄 삭제 · 입력 칸 이름 제조원 · 실제 주소를 코드에 두지 않음', () => {
  const page = readFileSync(new URL('../../../app/labels/page.tsx', import.meta.url), 'utf8');
  assert.ok(!page.includes('manufacturer={process.env.LABEL_MANUFACTURER}'));
  const ws = readFileSync(new URL('../components/label_workspace.tsx', import.meta.url), 'utf8');
  assert.ok(!ws.includes('with_manufacturer') && !ws.includes('manufacturer_line'));
  const form = readFileSync(new URL('../components/production_form.tsx', import.meta.url), 'utf8');
  assert.ok(form.includes('/>제조원 (선택)</label>') && !form.includes('수출자 (선택)</label>'));
  // 로컬 .env(Git 제외)에 예전 값이 남아 있으면 그 주소 조각이 코드에 없는지 본다(값이 없는 환경에서는 건너뜀).
  let real;
  try { real = readFileSync(new URL('../../../../.env', import.meta.url), 'utf8').match(/^LABEL_MANUFACTURER=(.+)$/m)?.[1]; } catch { real = undefined; }
  real = (real ?? process.env.LABEL_MANUFACTURER ?? '').trim();
  const pieces = real.split(/[/,]/).map(x => x.trim()).filter(x => x.length >= 6 && !/^(Republic of Korea|HYEYUM)$/i.test(x));   // 국가명·회사명은 공개 낱말이라 제외
  for (const f of ['../components/label_workspace.tsx', '../services/label_output.ts', '../../../app/labels/page.tsx', './manufacturer_line_1213.test.mjs']) {
    const code = readFileSync(new URL(f, import.meta.url), 'utf8');
    for (const x of pieces) assert.ok(!code.includes(x), `${f}에 실제 주소 조각 없음`);
  }
});
