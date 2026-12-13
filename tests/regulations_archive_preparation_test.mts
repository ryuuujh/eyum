import assert from "node:assert/strict";
import test from "node:test";
import { archive_item, prepare_archive_copy, with_archive_checks } from "../src/features/regulations/archive_preparation.ts";
import { build_snapshot } from "../src/features/regulations/review_snapshot.ts";
import { countries, setup } from "./ready_sim_helpers.mts";
import { virtual_product } from "./screen_sim_helpers.mts";

for (const country of Object.values(countries)) test(country.name + " · 여러 체크만 새 이력에 반영", async () => {
  const { store } = setup();
  const product = { ...virtual_product("archive-ready", "가상 제품", []), hs6: "190190" };
  const built = build_snapshot(country, product, {}, {}, undefined, undefined, ["pl"],
    new Map([["ci", { id: "file-a", name: "CI.pdf" }]]));
  // 메모 입력을 지원하던 버전에서 저장한 이력.
  built.hs_notes = [{ code: "19019099", memo: "검토 메모" }];
  const original = await store.save_result("first", built, "검토");
  const saved = (await store.get_result(original.id))!;
  const before = saved.snapshot as typeof built;
  assert.deepEqual(before.hs_notes, [{ code: "19019099", memo: "검토 메모" }]);
  const changes = new Map([["ci", true], ["pl", false]]);
  const changed = await prepare_archive_copy(store, original.id, before, changes);
  assert.deepEqual(changed, { version: saved.archive_version, changes: { ci: true, pl: false } });
  const teammate = { ...store, user_id: "another-user" };
  await assert.rejects(prepare_archive_copy(teammate, original.id, before, changes), /unavailable/);
  const edited = structuredClone(before);
  archive_item(edited, "ci")!.target.evidence = { id: "new", name: "팀원 첨부.pdf", archive: true };
  const concurrent = { ...store, get_result: async () => ({ ...saved, snapshot: edited, archive_version: "v2" }) };
  const after_other_attachment = await prepare_archive_copy(concurrent, original.id, before, changes);
  assert.deepEqual(after_other_attachment, { version: "v2", changes: changed.changes });
  const copy = await store.copy_archive_result(original.id, "next", changed.version, changed.changes, "검토");
  assert.ok(copy);
  assert.notEqual(copy.id, original.id);
  assert.deepEqual((await store.get_result(original.id))?.snapshot, before);
  const expected = structuredClone(before);
  archive_item(expected, "ci")!.target.ready = true;
  archive_item(expected, "pl")!.target.ready = false;
  assert.deepEqual((await store.get_result(copy.id))?.snapshot, expected);
  assert.equal(archive_item(before, "ci")?.target.ready, false);
  assert.equal(archive_item(before, "pl")?.target.ready, true);
  assert.throws(() => with_archive_checks(before, new Map([["missing", true]])));
});
