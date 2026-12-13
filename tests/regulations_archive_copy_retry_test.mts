import assert from "node:assert/strict";
import test from "node:test";
import { archive_copy_request, archive_item, ArchiveSourceUnavailable } from "../src/features/regulations/archive_preparation.ts";
import { build_snapshot, type ReviewSnapshot } from "../src/features/regulations/review_snapshot.ts";
import { AccountChangedError, supabase_review_store } from "../src/features/regulations/storage.ts";
import { countries, memory_server, setup } from "./ready_sim_helpers.mts";
import { virtual_product } from "./screen_sim_helpers.mts";

const edits = new Map([["ci", true]]);
const product = { ...virtual_product("archive-copy", "가상 제품", []), hs6: "190190" };
async function fixture(country: (typeof countries)[keyof typeof countries] = countries.sg) {
  const { db, store } = setup();
  const snapshot = build_snapshot(country, product, {}, {}, undefined, undefined, []);
  snapshot.hs_notes = [{ code: "19019099", memo: "기존 이력의 메모" }];
  const original = await store.save_result("original", snapshot, "원본");
  const latest = db.tables.regulation_review_results[0].snapshot as ReviewSnapshot;
  const opened = structuredClone(latest);
  return { db, store, original, latest, opened };
}

for (const country of Object.values(countries)) {
  test(country.name + " · 조회 직후 팀원 체크와 증빙이 바뀌면 같은 요청으로 최신 버전에 내 체크만 반영한다", async () => {
    const { db, store, original, latest, opened } = await fixture(country);
    const row = db.tables.regulation_review_results[0];
    const initial = row.archive_version;
    const ids: string[] = [];
    const versions: string[] = [];
    const send = archive_copy_request({
      ...store,
      async save_result() { assert.fail("원본 조회 후 일반 INSERT 금지"); },
      async copy_archive_result(source, id, version, changes, title) {
        assert.equal(source, original.id);
        assert.deepEqual(changes, { ci: true });
        ids.push(id);
        versions.push(version);
        if (ids.length === 1) {
          archive_item(latest, "pl")!.target.ready = true;
          archive_item(latest, "ci")!.target.evidence = { id: "team-ci", name: "최신 증빙.pdf", archive: true };
          row.archive_version = crypto.randomUUID();
        }
        return store.copy_archive_result(source, id, version, changes, title);
      },
    }, original.id, opened, edits, "사본");
    const copy = await send();
    assert.deepEqual(versions, [initial, row.archive_version]);
    assert.notEqual(initial, row.archive_version);
    assert.equal(new Set(ids).size, 1);
    assert.deepEqual(db.log.result_inserts, ["original", ids[0]]);
    assert.equal(archive_item(latest, "ci")!.target.ready, false);
    const expected = structuredClone(latest);
    archive_item(expected, "ci")!.target.ready = true;
    assert.deepEqual((await store.get_result(copy.id))?.snapshot, expected);
  });

  test(country.name + " · 연속 변경이면 두 번째 충돌에서 중지하고 저장 직전 삭제도 우회하지 않는다", async () => {
    const { db, store, original, opened } = await fixture(country);
    let attempts = 0;
    const send = archive_copy_request({
      ...store,
      async copy_archive_result(...args) {
        if (++attempts <= 2) db.tables.regulation_review_results[0].archive_version = crypto.randomUUID();
        else db.tables.regulation_review_results.shift();
        return store.copy_archive_result(...args);
      },
    }, original.id, opened, edits, "사본");
    await assert.rejects(send(), { code: "40001", message: "archive_source_changed" });
    assert.equal(attempts, 2);
    await assert.rejects(send(), ArchiveSourceUnavailable);
    assert.equal(attempts, 3);
    assert.deepEqual(db.log.result_inserts, ["original"]);
  });

  test(country.name + " · 미저장 재시도는 같은 요청을 확인한 뒤 최신 증빙과 다른 체크를 보존한다", async () => {
    const { db, store, original, latest, opened } = await fixture(country);
    const calls: string[] = [];
    const ids: string[] = [];
    const send = archive_copy_request({
      ...store,
      async find_saved_result(id) { calls.push("확인"); ids.push(id); return store.find_saved_result(id); },
      async get_result(id) { calls.push("원본"); return store.get_result(id); },
      async copy_archive_result(source, id, version, changes, title) {
        calls.push("저장"); ids.push(id);
        if (ids.length === 1) throw new Error("offline");
        return store.copy_archive_result(source, id, version, changes, title);
      },
    }, original.id, opened, edits, "사본");
    await assert.rejects(send(), /offline/);
    archive_item(latest, "ci")!.target.evidence = { id: "team-ci", name: "새 증빙.pdf", archive: true };
    archive_item(latest, "pl")!.target.ready = true;
    const expected = structuredClone(latest);
    archive_item(expected, "ci")!.target.ready = true;
    const copy = await send();
    assert.deepEqual(calls, ["원본", "저장", "확인", "원본", "저장"]);
    assert.equal(new Set(ids).size, 1);
    assert.equal(copy.title, "사본");
    assert.deepEqual((await store.get_result(copy.id))?.snapshot, expected);
    assert.equal(archive_item(latest, "ci")!.target.ready, false);
    assert.equal(db.tables.regulation_review_results.length, 2);
  });
}

test("버전이나 사본 저장 함수가 없는 DB에서 일반 저장으로 우회하지 않는다", async () => {
  const { db, store, original, opened } = await fixture();
  const row = db.tables.regulation_review_results[0];
  const send = archive_copy_request(store, original.id, opened, edits, "사본");
  row.archive_version = null;
  await assert.rejects(send(), /missing_archive_version/);
  row.archive_version = crypto.randomUUID();
  db.client.rpc = async () => ({ error: { code: "PGRST202" } });
  await assert.rejects(send(), { code: "PGRST202" });
  assert.deepEqual(db.log.result_inserts, ["original"]);
});

test("응답만 유실되면 삭제된 원본을 다시 찾거나 중복 저장하지 않고 기존 사본을 연다", async () => {
  const { store, db, original, opened } = await fixture();
  const send = archive_copy_request(store, original.id, opened, edits, "사본");
  db.faults.results_lost = 1;
  await assert.rejects(send(), { code: "08006" });
  const saved = db.tables.regulation_review_results[1];
  db.tables.regulation_review_results.shift();
  db.faults.result_get = 1;
  assert.equal((await send()).id, saved.id);
  assert.equal(db.faults.result_get, 1);
  assert.deepEqual(db.log.result_inserts, ["original", saved.request_id]);
});

test("요청 조회 실패는 미저장으로 취급하지 않고 원본 조회나 재저장을 멈춘다", async () => {
  const { store, db, original, opened } = await fixture();
  const send = archive_copy_request(store, original.id, opened, edits, "사본");
  db.faults.results_lost = 1;
  await assert.rejects(send(), { code: "08006" });
  const saved = db.tables.regulation_review_results[1];
  const from = db.client.from;
  db.client.from = (table: string) => {
    const query = from(table);
    if (table === "regulation_review_results") query.maybeSingle = async () => ({ data: null, error: { code: "08006" } });
    return query;
  };
  db.faults.result_get = 1;
  await assert.rejects(send(), { code: "08006" });
  assert.equal(db.faults.result_get, 1);
  db.client.from = from;
  assert.equal((await send()).id, saved.id);
  assert.deepEqual(db.log.result_inserts, ["original", saved.request_id]);
});

test("미저장 후 체크 대상 변경·원본 삭제 시 기존 사본을 그대로 쓰지 않는다", async () => {
  const { store, db, original, latest, opened } = await fixture();
  let writes = 0;
  const send = archive_copy_request({
    ...store,
    async copy_archive_result() { writes++; throw new Error("offline"); },
  }, original.id, opened, edits, "사본");
  await assert.rejects(send(), /offline/);
  delete archive_item(latest, "ci")!.target.ready;
  await assert.rejects(send(), { code: "40001" });
  db.tables.regulation_review_results.shift();
  await assert.rejects(send(), ArchiveSourceUnavailable);
  assert.equal(writes, 1);
});

test("같은 요청 ID를 쓴 팀원 이력과 구분하고 조회 도중 계정이 바뀌면 응답을 버린다", async () => {
  const db = memory_server({ team_members: ["a", "b"] });
  const client = db.client_for("a");
  const a = supabase_review_store(client, "a");
  const b = supabase_review_store(db.client_for("b"), "b");
  const snapshot = build_snapshot(countries.sg, product, {}, {});
  const team = await b.save_result("same", snapshot, "팀원");
  assert.ok(await a.get_result(team.id));
  assert.equal(await a.find_saved_result("same"), null);
  const mine = await a.save_result("same", snapshot, "본인");
  assert.deepEqual(await a.find_saved_result("same"), mine);
  const first = client.auth.getSession;
  client.auth.getSession = () => { client.auth = db.client_for("b").auth; return first(); };
  await assert.rejects(a.find_saved_result("same"), AccountChangedError);
});
