import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { countries } from "../src/lib/workspace_navigation.ts";
import { ComparisonResult } from "../src/features/regulations/hs_comparison_panel.tsx";
import { ChecklistResult } from "../src/features/regulations/checklist_result.tsx";
import { SavedResult } from "../src/features/regulations/review_history.tsx";
import { update_hs_notes, type HsReviewNote } from "../src/features/regulations/hs_review_notes.ts";
import { changed_drafts, remember_loaded, restore_drafts } from "../src/features/regulations/review_draft.ts";
import { build_snapshot, parse_snapshot } from "../src/features/regulations/review_snapshot.ts";
import { result_state_key, send_result_save } from "../src/features/regulations/result_save.ts";
import { setup } from "./ready_sim_helpers.mts";
import { virtual_product } from "./screen_sim_helpers.mts";

const product = { ...virtual_product("note-test", "가상 컵떡", []), hs6: "190190" };
const input = { answers: {}, texts: {} };
const filter_props = { filter: "전체" as const, set_filter: () => {} };
for (const country of countries) test(country.name + " · 여러 후보 선택 → ③ 체크와 메모 저장 → 보관함 재열기", async () => {
  const { store } = setup();
  const first = "19019099", other = country.code === "sg" ? "19019020" : "19019095";
  let notes: HsReviewNote[] = [];
  notes = update_hs_notes(notes, first, "");
  notes = update_hs_notes(notes, other, "");
  const memo = country.name + " 규격서 대조\n함량 <확인>";
  notes = update_hs_notes(notes, first, memo);
  const comparison = renderToStaticMarkup(createElement(ComparisonResult, {
    result: { unavailable: false, rows: [first, other].map(code => ({
      code, official: "Other", status: "추가 확인 필요", reason: "조건 확인", evidence: null, ingredient: null,
      first_reason: code === first ? "대조" : undefined,
    })) }, selection: { notes, change: () => {} },
  }));
  const [expanded, collapsed] = comparison.split('<details class="hs_remaining"');
  for (const section of [expanded, collapsed]) {
    assert.match(section, /type="checkbox"[^>]*checked=""/);
    assert.match(section, /<textarea/);
  }
  const ready = ["ci"];
  const current = renderToStaticMarkup(createElement(ChecklistResult, { country, product, ...input, ...filter_props,
    actions: null, ready, set_ready: () => {}, hs_notes: notes }));
  assert.match(current, /검토 중인 HS 후보 2개/);
  const key = () => result_state_key(product.code, country.code, input, ready, new Map(), notes);
  async function save() {
    const saved = await send_result_save({ store, country: country.code, key: key(), evidence_load: "ready",
      save: { status: "idle" }, on_state: () => {}, build: () => build_snapshot(country, product, {}, {}, undefined, undefined, ready, undefined, notes) });
    assert.ok(saved?.status === "saved");
    return saved.summary.id;
  }
  const original_key = key();
  const a = await save();
  notes = update_hs_notes(notes, first, "새 메모");
  assert.notEqual(key(), original_key);
  notes = update_hs_notes(notes, other, null);
  const b = await save();
  async function reopen(id: string) {
    const snapshot = parse_snapshot((await store.get_result(id))?.snapshot);
    assert.ok(snapshot);
    assert.equal(snapshot.groups.flatMap(g => g.rows).find(row => row.id === "ci")?.ready, true);
    return { snapshot, html: renderToStaticMarkup(createElement(SavedResult, { snapshot, ...filter_props })) };
  }
  const original = await reopen(a);
  assert.deepEqual(original.snapshot.hs_notes, [{ code: first, memo }, { code: other, memo: "" }]);
  assert.match(original.html, /검토 중인 HS 후보 2개/);
  assert.match(original.html, /규격서 대조\n함량 &lt;확인&gt;/);
  assert.match(original.html, /메모 없음/);
  const revised = await reopen(b);
  assert.deepEqual(revised.snapshot.hs_notes, [{ code: first, memo: "새 메모" }]);
  assert.match(revised.html, /검토 중인 HS 후보 1개/);
  assert.doesNotMatch(revised.html, /규격서 대조/);
  notes = [];
  const empty = await reopen(await save());
  assert.equal(empty.snapshot.hs_notes, undefined);
  assert.doesNotMatch(empty.html, /검토 중인 HS 후보/);
  assert.deepEqual(empty.snapshot.groups, original.snapshot.groups);
});

test("제품·국가별 초안 복원, HS 변경 시 옛 후보 정리", async () => {
  const { store } = setup();
  const sg = [{ code: "19019099", memo: "SG 메모" }], fr = [{ code: "19019099", memo: "FR 메모" }];
  for (const { country, payload } of changed_drafts(product, input, {}, new Map(), {}, { sg, fr })) {
    await store.save_draft(product.code, country, payload);
  }
  const loaded = await store.load_drafts(product.code);
  const restored = restore_drafts(product, loaded);
  assert.deepEqual(restored.hs_notes, { sg, fr });
  assert.equal((await store.load_drafts("another-product")).length, 0);
  const known = new Map();
  remember_loaded(product, loaded, restored, known);
  assert.deepEqual(changed_drafts(product, input, restored.flows, known, {}, restored.hs_notes), []);
  assert.deepEqual(changed_drafts(product, input, restored.flows, known, {}, { fr }).map(x => x.country), ["sg"]);
  const changed = { ...product, hs6: "210690" };
  const fresh = restore_drafts(changed, loaded);
  assert.equal(fresh.hs_notes, undefined);
  remember_loaded(changed, loaded, fresh, known);
  assert.equal(changed_drafts(changed, input, fresh.flows, known, {}, fresh.hs_notes).length, 2);
});
