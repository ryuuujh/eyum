// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr50_followup_1210_test.mts
// 12/10 PR #50 후속 5 · 6(정현님): 요청한 날이 빈 옛 '모름' 줄, 부호 · 부등호만 다른 값 (가상 값)
import assert from 'node:assert/strict';
import test from 'node:test';
for (const key of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'PRODUCT_WRITE_SERVICE_KEY']) delete process.env[key];
process.env.PRODUCT_SAMPLE_MODE = '1';
const { mark_differences } = await import('@/features/products/value_diff');
const { group_todos } = await import('@/features/products/todo');
const { to_form, next_statuses } = await import('@/features/products/form');
const { get_product_detail } = await import('@/features/products/data');
const detail = await get_product_detail('demo-tteokbokki');
const ref = { entity_type: 'product', entity_id: detail.product.id, field_key: 'name_en', value: '' };
const status = { ...ref, id: 'sample-field', status: 'missing', wait_reason: 'unknown', wait_who: null, requested_at: null, source_doc_id: null, note: null, updated_by: null, updated_at: '2026-12-01T00:00:00Z' };

test('부호 · 부등호만 다른 값은 다른 값으로 표시하고, 범위 · 머리 기호 · 같은 값은 그대로다', () => {
  for (const [a, b] of [['-18 °C', '18 °C'], ['-18 °C', '-12 °C'], ['나트륨 <5 mg', '나트륨 >5 mg'], ['−18℃ 이하', '18℃ 이하'], ['5 mg 미만', '<5 mg']]) assert.ok(mark_differences(a, b).count > 0, `${a} ⇄ ${b}`);
  for (const [a, b] of [['-18 °C', '−18 °C'], ['< 5 mg', '<5 mg'], ['10-18 ℃', '10-18℃'], ['16', '- 16팩'.replace('팩', '')], ['0~10℃', '0~10 ℃']]) assert.equal(mark_differences(a, b).count, 0, `${a} ⇄ ${b}`);
});

test("요청한 날이 빈 옛 '모름' 줄은 마지막으로 고친 날부터 세어 7일 뒤 지금 할 일로 돌아오고, 다시 저장하면 날짜가 남는다", () => {
  const groups = (requested_at: string | null, today: string) => group_todos([ref] as never, [{ ...status, requested_at }] as never, new Date(today));
  assert.equal(groups(null, '2026-12-05T12:00:00Z').waiting.length, 1);
  assert.equal(groups(null, '2027-01-01T12:00:00Z').doNow.length, 1);
  assert.equal(groups('2026-12-01', '2026-12-06T12:00:00Z').waiting.length, 1);
  assert.equal(groups('2026-12-01', '2026-12-09T12:00:00Z').doNow.length, 1);
  const original = structuredClone(detail);
  original.product.name_en = null;
  original.statuses = [...original.statuses.filter((s: { entity_id: string; field_key: string }) => !(s.entity_id === ref.entity_id && s.field_key === ref.field_key)), status as never];
  const row = next_statuses(to_form(original), original, new Date('2026-12-10T12:00:00Z')).find((s: { entity_id: string; field_key: string }) => s.entity_id === ref.entity_id && s.field_key === ref.field_key);
  assert.equal(row?.wait_reason, 'unknown');
  assert.equal(row?.requested_at, '2026-12-01');
});
