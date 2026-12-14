// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/trash_history_1209_test.mts
// 12/9 채채 결정(백업 1 · 2): 휴지통 · 변경 기록. 예시 데이터 모드(DB 없음)에서 같은 규칙 확인 (가상 값만)
import assert from 'node:assert/strict';
import test from 'node:test';
import { get_product_detail, get_products } from '@/features/products/data';
import { get_trashed_products, get_history_snapshot, list_history, record_history, restore_trashed, trash_product } from '@/features/products/history';
import { history_diff, rows_from_snapshot } from '@/features/products/history_view';
import { persist } from '@/features/products/persist';
import { allergen_key, allergen_line, to_form, to_rows } from '@/features/products/form';
import * as S from '@/features/products/sample';

const code = S.sample_products[0].code;

test('삭제하면 목록 · 상세 · 다른 탭 통로에서 빠지고 휴지통에 보이며, 되살리면 그대로 돌아온다', async () => {
  const before = await get_product_detail(code);
  assert.ok(before);
  S.sample_products[0].export_selected = true;
  await trash_product(code, '가상 담당자', null);
  assert.equal((await get_products()).some((p) => p.code === code), false);
  assert.equal(await get_product_detail(code), null);
  const trash = await get_trashed_products();
  assert.equal(trash[0].code, code);
  assert.equal(trash[0].days_left, 30);
  assert.equal(trash[0].trashed_by, '가상 담당자');
  await restore_trashed(code, null);
  const back = await get_product_detail(code);
  assert.ok(back);
  assert.equal(back!.product.status, before!.product.status);
  assert.equal(back!.product.export_selected, false);   // 수출 체크는 풀린 채로
  assert.deepEqual(back!.components.map((c) => c.component.id), before!.components.map((c) => c.component.id));
  assert.equal((await get_trashed_products()).length, 0);
  await assert.rejects(restore_trashed(code, null));
});

test('저장 전 값을 남기고, 예전 값으로 되돌리면 값 · 확인 상태가 그때로 돌아온다', async () => {
  const then = (await get_product_detail(code))!;
  // 제품명 영문 · 첫 구성품 원재료 알레르기를 바꿔 저장
  const f = to_form(then);
  f.p.name_en = 'Virtual New Name';
  const c = f.comps[0];
  const first = c.ingredients.split('\n')[0].split(/[([·/]/)[0].trim();
  const stored = then.ingredients.find((i) => i.component_id === c.id && !i.parent_id && i.name === first)!;
  c.allergen_checks = { ...c.allergen_checks, [allergen_key(null, first)]: { allergens: '가상알레르기', none: false, confirmed_line: allergen_line(stored) } };
  await persist(to_rows(f, then), then.product.id, null);
  await record_history(then, 'save', '가상 담당자', null);
  const now = (await get_product_detail(code))!;
  assert.equal(now.product.name_en, 'Virtual New Name');
  const ing = now.ingredients.find((i) => i.component_id === c.id && i.name === first)!;
  assert.deepEqual(ing.allergens, ['가상알레르기']);
  assert.equal(now.statuses.find((s) => s.entity_type === 'ingredient' && s.entity_id === ing.id)?.status, 'confirmed');

  const rows = await list_history(then.product.id);
  assert.equal(rows!.length, 1);
  const h = (await get_history_snapshot(then.product.id, rows![0].id))!;
  const diff = history_diff(h.snapshot, now);
  assert.ok(diff.some((x) => x.label.includes('영문') && x.now === 'Virtual New Name'));
  assert.ok(diff.some((x) => x.label === '원재료별 알레르기'));

  await persist(rows_from_snapshot(h.snapshot, now), now.product.id, null, now.product.updated_at);
  await record_history(now, 'restore', null, null);
  const restored = (await get_product_detail(code))!;
  assert.equal(restored.product.name_en, then.product.name_en);
  assert.deepEqual(restored.ingredients.find((i) => i.id === ing.id)!.allergens, then.ingredients.find((i) => i.id === ing.id)!.allergens);
  // 예전엔 없던 알레르기 '확인됨' 줄이 남지 않음 (원재료 행을 다시 넣으며 지워짐)
  assert.equal(restored.statuses.some((s) => s.entity_type === 'ingredient' && s.entity_id === ing.id && s.status === 'confirmed'), false);
  assert.equal(history_diff(h.snapshot, restored).length, 0);
  assert.equal((await list_history(then.product.id))!.length, 2);
});
