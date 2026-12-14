// 2026-12-13 최유진: 외박스(물류·수출용) 수량 네 줄을 미리보기·PDF에서 두 줄("Contents: 24 × 220 g", "G.W. 6.7 kg / N.W. 5.28 kg")로 합쳐 보인다.
// 초안·저장 데이터는 네 줄 그대로다(화면 표시만). 라벨 시트는 TSX라 소스로 확인한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { generate_draft } from '../services/label_generator.ts';
import { map_product } from '../adapters/product_mapper.ts';
import { validate_product } from '../adapters/product_validator.ts';

const sheet = readFileSync(new URL('../components/label_sheet.tsx', import.meta.url), 'utf8');

test('외박스 초안 데이터는 수량 네 줄 그대로(저장·엑셀 호환)', () => {
  const product = map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json', import.meta.url), 'utf8'))));
  for (const c of ['fr', 'sg']) {
    const keys = generate_draft(product, c, 'outer').rows.map(r => r.key);
    for (const k of ['count', 'unit_quantity', 'net_weight', 'gross']) assert.ok(keys.includes(k), `${c} ${k}`);
  }
});

test('미리보기: 네 줄이 다 있을 때만 두 줄로 합침 · 개별 내용량·순중량 줄은 따로 안 그림 · packs 안 씀 · FR은 Contenu', () => {
  assert.match(sheet, /export function outer_quantity_rows/);
  assert.match(sheet, /count && unit && net && gross \? \{ unit, net \} : null/);
  assert.match(sheet, /!\(outer_qty && \(row\.key === 'unit_quantity' \|\| row\.key === 'net_weight'\)\)/);
  assert.match(sheet, /country_code === 'fr' \? 'Contenu' : 'Contents'/);
  assert.match(sheet, /\{view\(row\)\} × \{view\(outer_qty\.unit\)\}/);
  assert.match(sheet, /'G\.W\.'[\s\S]*\{view\(row\)\} \/ [\s\S]*'N\.W\.'/);
  const line = sheet.split('\n').find(l => l.includes("'Contenu' : 'Contents'"));
  assert.doesNotMatch(line, /packs/i, '화면 줄에 packs 없음');
  for (const k of ['count', 'unit_quantity', 'gross', 'net_weight']) assert.match(sheet, new RegExp(`badges?\\([^)]*'${k}'`), `${k} [확인] 표시 유지`);
});
