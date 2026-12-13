// 12/13 부속물품 개당 순중량 입력 규칙: 아는 모양(0보다 큰 숫자)만 통과, 그 밖은 저장하지 않는다. 가상 값만 쓴다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { UNIT_WEIGHT_PATTERN, normalize_unit_weight, unit_weight_issue } from '../src/features/accessories/unit_weight.ts';

const PASS = ['45', '45.5', '0.5', '.5', '1000', '00045', '9999999', '45.123', '0.001', '1', '45.0'];
const HOLD = ['0', '0.0', '.0', '-5', '-0', '+45', '45.', '45g', '45 g', '45그램', '0.045kg', '1 000', '1,00', '1,0000', ',000', '1,,000', '1,000,', '0,000', '10,000,000', '약 45', '45쯤', '45~50', '45-50', '45 ± 2', '45 이하', '<45',
  '４５', '٤٥', '1e3', '4.5e1', '1e400', '1e-7', '0x10', 'NaN', 'Infinity', '-Infinity', 'null', 'true', 'abc', '45 46', '45/50', '45\n46', '−18',
  '45.1234', '12345678', '99999999999999999999', '45,5', '미정', 'TBD', '.', ' '];

test('개당 순중량: 통과돼야 하는 값과 막혀야 하는 값', () => {
  const leak = HOLD.filter((v) => unit_weight_issue(v) === null);
  const false_hold = PASS.filter((v) => unit_weight_issue(v) !== null);
  assert.deepEqual({ leak, false_hold }, { leak: [], false_hold: [] });
  assert.equal(unit_weight_issue(''), null);   // 빈 값 = 비움
});

test('개당 순중량: 쉼표는 세 자리마다 찍힌 천 단위만 뗀다', () => {
  const ok: [string, string][] = [['1,000', '1000'], ['12,345.5', '12345.5'], ['1,234,567', '1234567'], ['999', '999'], ['1000', '1000']];
  for (const [typed, saved] of ok) { assert.equal(normalize_unit_weight(typed), saved); assert.equal(unit_weight_issue(normalize_unit_weight(typed)), null, typed); }
  for (const typed of HOLD) assert.notEqual(unit_weight_issue(normalize_unit_weight(typed)), null, typed);
  for (const typed of PASS) assert.equal(unit_weight_issue(normalize_unit_weight(typed)), null, typed);
});

test('개당 순중량: DB 함수가 화면과 같은 규칙으로 거른다', () => {
  const sql = fs.readFileSync(new URL('../supabase/migrations/20261213000300_accessory_unit_net_weight.sql', import.meta.url), 'utf8');
  const m = sql.match(/unit_text !~ '([^']+)'/);
  assert.ok(m, 'DB 함수에 모양 검사가 있어야 함');
  const db = new RegExp(m![1].replace(/\[0-9\]/g, '\\d'));
  for (const v of [...PASS, ...HOLD.filter((x) => x.trim() !== '')]) assert.equal(db.test(v), UNIT_WEIGHT_PATTERN.test(v), v);
  assert.match(sql, /unit_g <= 0/);
});

test('부속물품 저장: 값이 바뀐 칸만 상태 · 메모를 고친다 (정현님 재검토)', () => {
  const sql = fs.readFileSync(new URL('../supabase/migrations/20261213000300_accessory_unit_net_weight.sql', import.meta.url), 'utf8');
  const body = sql.slice(sql.indexOf('function public.accessory_weights'), sql.indexOf('function public.accessory_save_info'));
  // 고치기 전 줄을 잠그고 읽은 뒤, 같은 값이면 상태 줄을 건드리지 않는다
  assert.match(body, /select \* into old_row from public\.accessory_options[^;]+for update;/);
  assert.match(body, /if v is not distinct from was then continue; end if;/);
  assert.match(body, /p \? 'unitWeightG' and unit_g is distinct from old_row\.unit_weight_g/);
  assert.ok(body.indexOf('into old_row') < body.indexOf('update public.accessory_options set'), '읽기가 고치기보다 먼저');
});
