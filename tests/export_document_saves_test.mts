// CI/PL 저장 권한 (2026-12-10 공지): 임시 저장은 본인만, 저장 결과는 팀 공유(조회·불러오기·수정·삭제), 작업 값은 계정별
import { test } from "node:test";
import assert from "node:assert/strict";

// 브라우저 저장소 흉내 (load_store·local_saves가 window.localStorage·sessionStorage를 쓴다)
class Mem { m = new Map<string, string>(); getItem(k: string) { return this.m.get(k) ?? null; } setItem(k: string, v: string) { this.m.set(k, String(v)); } removeItem(k: string) { this.m.delete(k); } clear() { this.m.clear(); } }
const local = new Mem(), session = new Mem();
(globalThis as unknown as { window: unknown }).window = { localStorage: local, sessionStorage: session };

const { account_saves, local_saves, draft_from_row, result_from_row, AccountChangedError, ResultConflictError } = await import("@/features/export_documents/document_saves");
const { STORE_KEY, load_store, save_store, store_owner_of } = await import("@/features/export_documents/storage");
const { fresh_store } = await import("@/features/export_documents/defaults");

type Call = { table: string; op: string; args: unknown[]; filters: [string, string, unknown][] };
function fake_client(opts: { session_user?: string | null; rows?: unknown[] } = {}) {
  const calls: Call[] = [];
  const client = {
    auth: { getSession: async () => ({ data: { session: opts.session_user === null ? null : { user: { id: opts.session_user ?? "u1" } } } }) },
    from(table: string) {
      const call: Call = { table, op: "", args: [], filters: [] };
      const b: Record<string, unknown> = {};
      for (const op of ["select", "insert", "update", "upsert", "delete"]) b[op] = (...args: unknown[]) => { if (op !== "select" || !call.op) call.op = op; call.args.push(...args); return b; };
      for (const f of ["eq", "is"]) b[f] = (col: string, v: unknown) => { call.filters.push([f, col, v]); return b; };
      b.order = () => b; b.limit = () => b;
      b.then = (res: (v: unknown) => void) => res({ data: opts.rows ?? [], error: null });
      calls.push(call);
      return b;
    },
  };
  return { client: client as never, calls };
}

const draft = (over: Record<string, unknown> = {}) => ({
  id: "d1", title: "INV-1 · 싱가포르", country: "sg", owner: "a@x", saved_at: "", status: "temp" as const,
  doc: fresh_store().doc, product_codes: ["P1"], option_ids: [], item_names: { P1: "떡" }, ...over,
});
const row = (over: Record<string, unknown> = {}) => ({
  id: "r1", title: "결과", country_code: "SG", payload: { doc: {}, product_codes: ["P1"], option_ids: [], item_names: {}, snapshot: { ci: [] } },
  updated_at: "2026-12-10T01:02:03Z", checked_by: "최", revision: 3, created_by: "u2", created_by_name: "직원", updated_by_name: "대표", ...over,
});

test("DB 행 → 화면 값: 국가 소문자, 알 수 없는 국가는 뺌, 결과에는 순번·사람·저장 당시 값", () => {
  const d = draft_from_row(row(), "a@x");
  assert.equal(d?.country, "sg");
  assert.equal(d?.status, "temp");
  assert.equal(draft_from_row(row({ country_code: "ZZ" }), "a@x"), null);
  const r = result_from_row(row(), "u1");
  assert.equal(r?.revision, 3);
  assert.equal(r?.mine, false);
  assert.equal(r?.created_by_name, "직원");
  assert.deepEqual(r?.snapshot, { ci: [] });
  assert.equal(result_from_row(row(), "u2")?.mine, true);
});

test("임시 저장: 본인 ID로 저장하고 저장 당시 값(snapshot)은 넣지 않는다", async () => {
  const { client, calls } = fake_client();
  await account_saves(client, "u1", "a@x").save_draft(draft({ snapshot: { ci: [] } }));
  const c = calls.find((x) => x.op === "upsert")!;
  assert.equal(c.table, "export_document_drafts");
  const body = c.args[0] as { owner_id: string; country_code: string; payload: Record<string, unknown> };
  assert.equal(body.owner_id, "u1");
  assert.equal(body.country_code, "SG");
  assert.equal("snapshot" in body.payload, false);
});

test("계정이 바뀌었으면 요청하지 않고 account_changed", async () => {
  const { client, calls } = fake_client({ session_user: "u2" });
  await assert.rejects(account_saves(client, "u1", "a@x").save_draft(draft()), AccountChangedError);
  await assert.rejects(account_saves(client, "u1", "a@x").list_results(), AccountChangedError);
  assert.equal(calls.length, 0);
});

test("결과 목록은 삭제 표시 안 된 것만, 팀 전체(소유자 조건 없음)", async () => {
  const { client, calls } = fake_client({ rows: [row(), row({ id: "r2", created_by: "u1" })] });
  const list = await account_saves(client, "u1", "a@x").list_results();
  assert.equal(list.length, 2);
  const c = calls[0];
  assert.equal(c.table, "export_document_results");
  assert.deepEqual(c.filters, [["is", "deleted_at", null]]);
});

test("결과 고치기: 불러온 순번과 같을 때만, 0행이면 다른 팀원이 먼저 고친 것", async () => {
  const ok = fake_client({ rows: [row({ revision: 4 })] });
  const r = await account_saves(ok.client, "u1", "a@x").save_result(draft({ status: "saved", checked_by: "최", snapshot: { ci: [] } }), { id: "r1", revision: 3 });
  assert.equal(r.revision, 4);
  const c = ok.calls.find((x) => x.op === "update")!;
  assert.deepEqual(c.filters, [["eq", "id", "r1"], ["eq", "revision", 3], ["is", "deleted_at", null]]);
  assert.ok("snapshot" in (c.args[0] as { payload: object }).payload);
  const stale = fake_client({ rows: [] });
  await assert.rejects(account_saves(stale.client, "u1", "a@x").save_result(draft(), { id: "r1", revision: 3 }), ResultConflictError);
});

test("결과 새로 저장은 insert, 삭제는 삭제 표시(update deleted_at)", async () => {
  const ins = fake_client({ rows: [row({ revision: 1, created_by: "u1" })] });
  const r = await account_saves(ins.client, "u1", "a@x").save_result(draft({ checked_by: "최" }), null);
  assert.equal(ins.calls[0].op, "insert");
  assert.equal(r.mine, true);
  const del = fake_client({ rows: [{ id: "r1" }] });
  await account_saves(del.client, "u1", "a@x").delete_result("r1", 3);
  const c = del.calls.find((x) => x.op === "update")!;
  assert.ok("deleted_at" in (c.args[0] as object));
  // 목록에서 본 순번일 때만 지운다 (#48 415ee43 검토 3a)
  assert.deepEqual(c.filters.filter(([, col]) => col === "id" || col === "revision"), [["eq", "id", "r1"], ["eq", "revision", 3]]);
  assert.ok(!del.calls.some((x) => x.op === "delete"));
  const gone = fake_client({ rows: [] });
  await assert.rejects(account_saves(gone.client, "u1", "a@x").delete_result("r1", 3), ResultConflictError);
});

test("연결 설정이 없을 때(이 브라우저): 임시 저장은 본인 것만, 결과는 모두", async () => {
  local.clear();
  const a = local_saves("a@x"), b = local_saves("b@x");
  await a.save_draft(draft({ id: "t-a", title: "A 임시" }));
  await b.save_draft(draft({ id: "t-b", title: "B 임시" }));
  await b.save_result(draft({ id: "s-b", title: "B 결과", checked_by: "B" }), null);
  assert.deepEqual((await a.list_drafts()).map((w) => w.id), ["t-a"]);
  assert.deepEqual((await b.list_drafts()).map((w) => w.id), ["t-b"]);
  const ra = await a.list_results();
  assert.deepEqual(ra.map((w) => [w.id, w.mine]), [["s-b", false]]);
  await a.delete_result("s-b", 1);   // 다른 사람이 저장한 결과도 지울 수 있다
  assert.equal((await b.list_results()).length, 0);
});

test("작업 값(자동 저장)은 계정별: 다른 계정 값이면 수출자·은행만 이어 쓴다", () => {
  local.clear(); session.clear();
  session.setItem("eyum_export_documents_session_v1", "1");   // 같은 탭 안 (첫 열기 비우기 없음)
  const st = fresh_store();
  st.doc.buyer.company = "BUYER A";
  st.doc.inv_no = "INV-A";
  st.doc.shipper.company = "HYEYUM";
  save_store(st, "user-a");
  assert.equal(JSON.parse(local.getItem(STORE_KEY)!).owner, "user-a");
  const mine = load_store("user-a");
  assert.equal(mine.doc.buyer.company, "BUYER A");
  const other = load_store("user-b");
  assert.equal(other.doc.buyer.company, "");
  assert.equal(other.doc.inv_no, "");
  assert.equal(other.doc.shipper.company, "HYEYUM");
  // 주인 표시가 없는 예전 값은 연결 설정이 없던 때의 값으로 본다
  local.setItem(STORE_KEY, JSON.stringify({ doc: st.doc }));
  assert.equal(load_store("local").doc.buyer.company, "BUYER A");
  // user-a는 자기 자리에 저장한 값이 있어 그것을 이어 쓴다 (#48 415ee43 검토 5). 자기 값이 없는 계정은 비어 있다
  assert.equal(load_store("user-a").doc.buyer.company, "BUYER A");
  assert.equal(load_store("user-c").doc.buyer.company, "");
});

test("작업 값의 주인: 확인 중 null, 연결 설정 없음 local, 로그아웃 guest, 로그인 사용자 ID", () => {
  assert.equal(store_owner_of("loading", null), null);
  assert.equal(store_owner_of("unconfigured", null), "local");
  assert.equal(store_owner_of("ready", null), "guest");
  assert.equal(store_owner_of("error", null), "guest");
  assert.equal(store_owner_of("ready", "u1"), "u1");
});
