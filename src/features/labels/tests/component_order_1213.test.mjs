// 2026-12-13: 원재료 줄의 구성품(복합 원재료)은 들어간 무게가 많은 순서(EU 1169/2011 제18조 제1항·부속서 VII Part E 제1항, SG 식품규정 5(4)(b)). 가상 값만 쓴다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { component_order } from '../services/component_ref.ts';

const c = (amount, unit = 'g', quantity = 1) => ({ amount, unit, quantity });
test('무게 많은 순서 · 같은 무게는 등록 순서 · kg는 1000배 · 수량 반영', () => {
  assert.deepEqual(component_order([c(10), c(100)]), [1, 0], '분말 10 g이 먼저 등록돼도 떡 100 g이 앞');
  assert.deepEqual(component_order([c(20), c(20), c(5)]), [0, 1, 2]);
  assert.deepEqual(component_order([c(500), c(1, 'kg')]), [1, 0]);
  assert.deepEqual(component_order([c(30, 'g', 4), c(100)]), [0, 1], '30 g × 4 = 120 g');
  assert.deepEqual(component_order([c(50, 'mL'), c(1, 'L')]), [1, 0], '모두 부피면 부피로 정렬');
});
test('질량·부피가 섞였거나 값이 이상하면 등록 순서 그대로', () => {
  assert.deepEqual(component_order([c(10), c(100, 'mL')]), [0, 1]);
  assert.deepEqual(component_order([c(10), c(0)]), [0, 1]);
  assert.deepEqual(component_order([c(10), c(Number.NaN)]), [0, 1]);
  assert.deepEqual(component_order([]), []);
});
test('원재료 줄을 만드는 세 곳(한국어 원문·SG 등록 영문명·AI 번역)이 모두 같은 순서를 쓴다', () => {
  const src = f => readFileSync(new URL(f, import.meta.url), 'utf8');
  const fill = src('../services/source_fill.ts'), ai = src('../services/ai_translation.ts');
  assert.equal((fill.match(/component_order\(product\.components\)/g) ?? []).length, 2);
  assert.ok(ai.includes('for (const [n, i] of component_order(product.components).entries())'));
  assert.ok(ai.includes("const source = component_order(product.components).map(i => product.components[i].name).join(' / ');"));
});
