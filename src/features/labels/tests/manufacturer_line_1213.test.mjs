// 2026-12-13 최유진(담당자 결정): 라벨 4종 모두 원산지 아래에 혜윰 제조원 줄. 값은 서버 환경변수 LABEL_MANUFACTURER(공개 저장소에 두지 않음).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { manufacturer_text, with_manufacturer } from '../services/label_output.ts';
import { generate_draft } from '../services/label_generator.ts';
import { map_product } from '../adapters/product_mapper.ts';
import { validate_product } from '../adapters/product_validator.ts';

const line = 'ACME / 1 Sample-ro, Sample-si, Republic of Korea';   // 시험용 가상 값
const product = map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json', import.meta.url), 'utf8'))));

test('값 정리: 공백 정리·300자 · 없으면 빈 값 · FR은 끝의 국가명만 원산지 줄과 같은 프랑스어', () => {
  assert.equal(manufacturer_text(`  ${line}  `, 'sg'), line);
  assert.equal(manufacturer_text(line, 'fr'), 'ACME / 1 Sample-ro, Sample-si, Corée du Sud');
  assert.equal(manufacturer_text(undefined, 'sg'), '');
  assert.equal(manufacturer_text('x'.repeat(400), 'sg').length, 300);
});

test('4종 모두 원산지 바로 아래 제조원 줄 · 제목 Manufacturer/Fabricant · 직접 고친 줄은 그대로 · 값 없으면 초안 그대로', () => {
  for (const c of ['fr', 'sg']) for (const pack of ['unit', 'outer']) {
    const d = with_manufacturer(generate_draft(product, c, pack), manufacturer_text(line, c));
    const keys = d.rows.map(r => r.key);
    assert.equal(keys[keys.indexOf('origin') + 1], 'manufacturer', `${c} ${pack} 원산지 다음`);
    const row = d.rows.find(r => r.key === 'manufacturer');
    assert.equal(row.title, c === 'fr' ? 'Fabricant' : 'Manufacturer');
    assert.match(row.text, /^ACME \//); assert.equal(row.status, 'candidate');
  }
  const base = generate_draft(product, 'sg', 'unit');
  const edited = { ...base, rows: base.rows.map(r => r.key === 'manufacturer' ? { ...r, text: 'typed', status: 'edited' } : r) };
  assert.equal(with_manufacturer(edited, line).rows.find(r => r.key === 'manufacturer').text, 'typed');
  assert.equal(with_manufacturer(base, ''), base);
});

test('연결: 서버 환경변수에서 읽어 넘김 · 주소를 코드에 두지 않음 · 미리보기·저장 초안 모두 적용', () => {
  const page = readFileSync(new URL('../../../app/labels/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /manufacturer=\{process\.env\.LABEL_MANUFACTURER\}/);
  const ws = readFileSync(new URL('../components/label_workspace.tsx', import.meta.url), 'utf8');
  assert.equal((ws.match(/with_manufacturer\(apply_production\(/g) ?? []).length, 3, '미리보기·저장 비교·저장');
  // 실제 값은 로컬 .env(Git 제외) 또는 환경변수에서만 읽어, 그 주소 조각이 코드에 없는지 본다(값이 없는 환경에서는 건너뜀).
  let real;
  try { real = readFileSync(new URL('../../../../.env', import.meta.url), 'utf8').match(/^LABEL_MANUFACTURER=(.+)$/m)?.[1]; } catch { real = undefined; }
  real = (real ?? process.env.LABEL_MANUFACTURER ?? '').trim();
  const pieces = real.split(/[/,]/).map(x => x.trim()).filter(x => x.length >= 6 && !/^(Republic of Korea|HYEYUM)$/i.test(x));   // 국가명·회사명은 공개 낱말이라 제외
  for (const f of ['../components/label_workspace.tsx', '../services/label_output.ts', '../../../app/labels/page.tsx', './manufacturer_line_1213.test.mjs']) {
    const code = readFileSync(new URL(f, import.meta.url), 'utf8');
    for (const x of pieces) assert.ok(!code.includes(x), `${f}에 실제 주소 조각 없음`);
  }
});
