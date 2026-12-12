// 창 사이 쓰기 충돌의 DB 검증은 verify_regulation_draft_concurrency.sql에서 별도로 한다.
import test from "node:test";
import assert from "node:assert/strict";
import { create_draft_saver } from "../src/features/regulations/draft_saver.ts";
import { draft_sources, type DraftPayload } from "../src/features/regulations/review_draft.ts";
import { supabase_review_store } from "../src/features/regulations/storage.ts";
import { memory_server } from "./ready_sim_helpers.mts";

const conflict = { code: "40001", message: "draft_changed" };
const stamp = "2026-12-12T00:00:00Z";
const saved = { updated_at: stamp };
const key = "product:sg";

test("충돌한 초안은 이후 입력도 보존하고 재시도·종료·다른 국가 저장으로 전송되지 않는다", async () => {
  const saver = create_draft_saver<number>();
  const sent: number[] = [];
  const write = async (n: number) => { sent.push(n); if (n === 1) throw conflict; return saved; };
  const exit = (n: number) => { sent.push(n); return true; };
  saver.schedule(key, write, 1, "choice", exit);
  await saver.settle("product:");
  assert.equal(saver.state(key).status, "conflict");
  saver.schedule(key, write, 2, "text", exit);
  saver.flush(key);
  saver.retry(key);
  saver.schedule("product:fr", write, 3, "choice");
  await saver.settle("product:");
  assert.equal(saver.unsent(key), 2);
  assert.equal(saver.state("product:fr").status, "saved");
  assert.equal(saver.exit().at_risk, 1);
  assert.deepEqual(sent, [1, 3]);
  saver.discard_conflict(key);
  assert.equal(saver.unsent(key), undefined);
  saver.schedule(key, write, 4, "choice");
  await saver.settle("product:");
  assert.deepEqual(sent, [1, 3, 4]);
  assert.equal(saver.exit().at_risk, 0);
  saver.dispose();
});

test("전송 중 창을 닫았어도 앞선 저장이 충돌이면 대기값을 다시 쓰지 않는다", async () => {
  const saver = create_draft_saver<number>();
  let reject!: (error: unknown) => void;
  const sent: number[] = [];
  const write = (n: number) => {
    sent.push(n);
    return n === 1 ? new Promise<typeof saved>((_, fail) => { reject = fail; }) : Promise.resolve(saved);
  };
  saver.schedule(key, write, 1, "choice");
  saver.flush(key);
  saver.schedule(key, write, 2, "choice");
  saver.dispose();
  reject(conflict);
  await saver.settle("product:");
  assert.deepEqual(sent, [1]);
});

test("미저장 입력을 복원해도 새로 받은 다른 창의 버전을 내 입력에 붙이지 않는다", () => {
  const loaded = [
    { ...saved, country: "fr" as const, draft: { seq: 5 }, revision: "fr-new" },
    { ...saved, country: "sg" as const, draft: { seq: 4 }, revision: "sg-new" },
  ];
  for (const base_revision of ["sg-original", null]) {
    const pending = { client: "a", seq: 7, base_revision } as DraftPayload;
    const restored = draft_sources(loaded, code => code === "sg" ? pending : undefined);
    assert.equal(restored.rows.find(row => row.country === "sg")?.draft, pending);
    assert.equal(restored.bases.get("sg"), base_revision);
    assert.equal(restored.bases.get("fr"), "fr-new");
  }
  const refreshed = draft_sources(loaded, () => undefined);
  assert.equal(refreshed.bases.get("sg"), "sg-new");
  assert.equal(refreshed.rows.find(row => row.country === "sg")?.draft, loaded[1].draft);
});

test("일반 저장과 종료 전송이 읽은 버전·창 ID·순번을 똑같이 보낸다", async () => {
  const server = memory_server();
  const store = supabase_review_store(server.client_for("user-a"), "user-a", { url: "https://db.invalid", key: "test" });
  const table = server.tables.regulation_review_drafts;
  table.push({ owner_id: "user-a", product_code: "product", country_code: "SG", draft: {}, revision: "original", updated_at: stamp });
  const { bases } = draft_sources(await store.load_drafts("product"), () => undefined);
  assert.equal(bases.get("sg"), "original");
  const draft = { client: "window-a", seq: 42, base_revision: bases.get("sg") } as DraftPayload;
  await store.save_draft("product", "sg", draft);
  assert.deepEqual(table[0].draft, draft);
  const original = globalThis.fetch;
  let body: string | undefined;
  try {
    globalThis.fetch = async (_url, init) => { body = String(init?.body); return new Response(); };
    assert.equal(store.save_draft_on_exit("product", "sg", draft), true);
    assert.deepEqual(JSON.parse(body!).draft, draft);
  } finally { globalThis.fetch = original; }
});
