import assert from "node:assert/strict";
import test from "node:test";
import { AccountChangedError, ArchiveCleanupError, evidence_bucket, supabase_review_store } from "../src/features/regulations/storage.ts";
import { memory_db } from "./ready_sim_helpers.mts";

const conflict = { code: "40001", message: "archive_item_changed" };
const actor = crypto.randomUUID();
const request = crypto.randomUUID();
const upload = new File(["sample"], "sample.pdf", { type: "application/pdf" });
const path = actor + "/" + request;

// SQL에서 검사하는 소유권·연결 상태는 verify_regulation_archive_upload_cleanup.sql로 별도 검증한다.
function fixture() {
  const db = memory_db(actor);
  const store = supabase_review_store(db.client, actor);
  const bucket = db.client.storage.from(evidence_bucket);
  const removals: string[][] = [];
  db.client.storage.from = (name: string) => {
    assert.equal(name, evidence_bucket);
    return bucket;
  };
  bucket.remove = async (paths: string[]) => {
    removals.push(paths);
    return { data: paths.filter(p => db.objects.delete(p)).map(name => ({ name })), error: null };
  };
  db.client.rpc = async () => ({ error: conflict });
  const attach = async () => {
    const file = await store.upload_archive_file(request, upload);
    return store.edit_archive_item("result", request, "ci", "evidence", null, file);
  };
  return { db, store, bucket, removals, attach };
}

test("보관함 첨부 충돌에서 방금 업로드한 경로 한 개만 정리하고 원래 충돌을 알린다", async () => {
  const { db, store, removals, attach } = fixture();
  const previous = await store.upload_archive_file(crypto.randomUUID(), upload);
  await assert.rejects(attach(), conflict);
  assert.deepEqual(removals, [[path]]);
  assert.deepEqual([...db.objects.keys()], [actor + "/" + previous.id]);
});

for (const code of ["P0002", "P0003"]) {
  test(`첨부 직후 이력·서류를 찾을 수 없거나 대상이 중복되면 방금 올린 파일만 정리한다 (${code})`, async () => {
    const { db, store, removals, attach } = fixture();
    const previous = await store.upload_archive_file(crypto.randomUUID(), upload);
    db.client.rpc = async () => ({ error: { code } });
    await assert.rejects(store.edit_archive_item("result", request, "ci", "ready", false, true), { code });
    await assert.rejects(store.edit_archive_item("result", request, "ci", "evidence", null, previous), { code });
    assert.deepEqual(removals, []);
    await assert.rejects(attach(), { code });
    assert.deepEqual(removals, [[path]]);
    assert.deepEqual([...db.objects.keys()], [actor + "/" + previous.id]);
  });

  test(`연결된 파일의 삭제를 Storage가 거절하면 파일과 원래 오류 코드를 보존한다 (${code})`, async () => {
    const { db, bucket, attach } = fixture();
    db.client.rpc = async () => ({ error: { code } });
    bucket.remove = async () => ({ data: [], error: null });
    await assert.rejects(attach(), err => err instanceof ArchiveCleanupError && err.code === code);
    assert.ok(db.objects.has(path));
  });
}

test("준비 체크 충돌, 다른 파일 ID, 명확하지 않은 DB 오류와 응답 유실에는 제거 요청이 없다", async () => {
  const { db, store, removals, attach } = fixture();
  await assert.rejects(store.edit_archive_item("result", request, "ci", "ready", false, true), conflict);
  const another = await store.upload_archive_file(crypto.randomUUID(), upload);
  await assert.rejects(store.edit_archive_item("result", request, "ci", "evidence", null, another), conflict);
  db.client.rpc = async () => ({ error: { code: "40001", message: "serialization failure" } });
  await assert.rejects(attach(), { code: "40001" });
  db.client.rpc = async () => { throw new Error("response lost"); };
  await assert.rejects(attach(), /response lost/);
  db.client.rpc = async () => ({ data: "기존 요청 결과", error: null });
  assert.equal(await attach(), "기존 요청 결과");
  assert.deepEqual(removals, []);
  assert.ok(db.objects.has(path));
});

test("첨부 요청 중 계정이 바뀌면 다른 계정으로 정리하지 않는다", async () => {
  const { db, removals, attach } = fixture();
  db.client.rpc = async () => {
    db.client.auth = db.client_for("other").auth;
    return { error: conflict };
  };
  await assert.rejects(attach(), AccountChangedError);
  assert.deepEqual(removals, []);
  assert.ok(db.objects.has(path));
});

test("Storage에서 삭제를 확인하지 못하면 다시 연결을 시도하지 않도록 충돌과 정리 실패를 함께 알린다", async () => {
  for (const remove of [async () => ({ data: [], error: null }), async () => { throw new Error("offline"); }]) {
    const { db, bucket, attach } = fixture();
    bucket.remove = remove;
    await assert.rejects(attach(), err => err instanceof ArchiveCleanupError && err.code === "40001");
    assert.ok(db.objects.has(path));
  }
});
