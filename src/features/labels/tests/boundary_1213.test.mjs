// 2026-12-13 최유진(담당자 "응 추가해"): 번역문에서 이하·이상(경계값 포함)이 below·above(경계값 제외)처럼 바뀌면 확인 필요.
// 실제 OpenAI(gpt-4o-mini)가 value_ko "-18℃ 이하에서 냉동 보관하세요."를 "Store in the freezer below -18℃."로 옮긴 사례(validation.md 2026-12-13).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { boundary_problems, temperature_problems } from '../services/ai_checks.ts';
import { meaning_problems, validate_ai_response } from '../services/ai_translation.ts';

const KO_LE = '-18℃ 이하에서 냉동 보관하세요.';
const has = (list, re) => list.some(p => re.test(p));

test('이하 → below·en dessous de·inférieure à 는 확인 필요(경계값 제외로 바뀜)', () => {
  for (const t of ['Store in the freezer below -18℃.', 'Keep frozen under -18°C.', 'Store at less than -18°C.', 'À conserver en dessous de -18 °C.', 'À conserver à une température inférieure à -18 °C.', 'Store at < -18°C.'])
    assert.ok(has(boundary_problems(KO_LE, t), /경계값 포함\)이 미만·초과/), t);
});

test('이하 → or below·at or below·at most·ou moins·inférieure ou égale·au plus 는 통과', () => {
  for (const t of ['Keep frozen at -18℃ or below.', 'Keep frozen at or below -18°C.', 'Keep frozen at -18°C or lower.', 'Store at a maximum of -18°C.', 'À conserver à -18 °C ou moins.', 'À conserver à une température inférieure ou égale à -18 °C.', 'À conserver au plus à -18 °C.', 'Store at ≤ -18°C.'])
    assert.deepEqual(boundary_problems(KO_LE, t), [], t);
});

test('이상 → above·over 는 확인 필요, or above·at least 는 통과', () => {
  const src = '75℃ 이상으로 가열하세요.';
  assert.ok(has(boundary_problems(src, 'Heat above 75°C.'), /경계값 포함/));
  assert.ok(has(boundary_problems(src, 'Chauffer au-dessus de 75 °C.'), /경계값 포함/));
  assert.deepEqual(boundary_problems(src, 'Heat to 75°C or above.'), []);
  assert.deepEqual(boundary_problems(src, 'Heat to at least 75°C.'), []);
  assert.deepEqual(boundary_problems(src, 'Chauffer à 75 °C ou plus.'), []);
});

test('미만·초과 → or below·at least 는 반대 방향 확인 필요, below 는 통과', () => {
  assert.ok(has(boundary_problems('10℃ 미만에서 보관', 'Store at 10°C or below.'), /경계값 제외\)가 이하·이상/));
  assert.deepEqual(boundary_problems('10℃ 미만에서 보관', 'Store below 10°C.'), []);
  assert.deepEqual(boundary_problems('10℃ 미만에서 보관', 'À conserver en dessous de 10 °C.'), []);
});

test('판정하지 않는 경우: 원문에 이하·미만이 섞임 · 원문에 경계 표현 없음 · 영하를 뜻하는 below zero', () => {
  assert.deepEqual(boundary_problems('냉장 10℃ 미만, 냉동 -18℃ 이하', 'Refrigerate below 10°C, freeze below -18°C.'), []);
  assert.deepEqual(boundary_problems('-18℃에서 냉동 보관', 'Keep frozen at -18°C.'), []);
  assert.deepEqual(boundary_problems('영하 18도 이하 냉동', 'Keep frozen at 18 degrees below zero or lower.'), [], 'below zero는 부호');
});

test('방향이 같을 때만 경계 검사 — 방향이 바뀌면 기존 "이상·이하 의미 변경"만', () => {
  assert.ok(has(temperature_problems(KO_LE, 'Store in the freezer below -18℃.'), /경계값 포함/));
  const flipped = temperature_problems(KO_LE, 'Keep frozen at -18°C or above.');
  assert.ok(has(flipped, /이상·이하 의미 변경/)); assert.ok(!has(flipped, /경계값/));
});

test('번역 검사 경로: meaning_problems에 들어가고, AI 결과가 uncertain=false여도 충돌(conflict)로 원문 보존', () => {
  assert.ok(has(meaning_problems(KO_LE, 'Store in the freezer below -18℃.', 'en'), /경계값 포함/));
  assert.deepEqual(meaning_problems(KO_LE, 'Keep frozen at -18℃ or below.', 'en'), []);
  const req = { country: 'sg', target_lang: 'en', texts: [{ id: 'precaution', source: KO_LE, source_lang: 'ko' }], components: [] };
  const bad = validate_ai_response(req, { texts: [{ id: 'precaution', text: 'Store in the freezer below -18℃.', back_ko: KO_LE, uncertain: false, note: '' }], components: [] }, 'm');
  assert.equal(bad.texts[0].conflict, true);
  assert.match(bad.texts[0].note, /경계값 포함/);
  const good = validate_ai_response(req, { texts: [{ id: 'precaution', text: 'Keep frozen at -18℃ or below.', back_ko: KO_LE, uncertain: false, note: '' }], components: [] }, 'm');
  assert.equal(good.texts[0].conflict, false);
});

test('번역 지시문 v6: 경계값 규칙(이하 = or below, 미만 = below)', () => {
  const server = readFileSync(new URL('../server/ai_translate_server.ts', import.meta.url), 'utf8');
  assert.ok(server.includes('Never translate 이하 as a plain "below"'));
  assert.ok(server.includes('"-18℃ 이하" = "at or below -18℃"'));
  assert.ok(readFileSync(new URL('../services/ai_translation.ts', import.meta.url), 'utf8').includes("ai_prompt_version = 'labels-ai-prompt-v6'"));
});
