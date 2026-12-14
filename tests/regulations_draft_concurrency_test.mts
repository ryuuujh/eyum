// 창 사이 쓰기 충돌의 DB 검증은 verify_regulation_draft_concurrency.sql에서 별도로 한다.
import test from "node:test";
import assert from "node:assert/strict";
import { create_draft_saver } from "../src/features/regulations/draft_saver.ts";
import { changed_drafts, draft_sources, encode_draft, refreshed_pending_draft, remember_loaded, restore_drafts, type DraftPayload } from "../src/features/regulations/review_draft.ts";
import { virtual_product } from "./screen_sim_helpers.mts";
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

for (const reload of ["sg", "fr"] as const) {
  test(`${reload} 최신 초안 복구 시 다른 나라의 미저장 공통 답이 새 버전을 덮지 않는다`, async () => {
    const other = reload === "sg" ? "fr" : "sg";
    const product = { ...virtual_product("p", "시험 제품", [{ name: "시험 소스", animal: null, id: "p1" }]), hs6: "190190" };
    const common = product.parts[0].question_id;
    const own = other === "sg" ? "sg_heating_purpose" : "fr_eu_purpose";
    const fresh = { answers: { [common]: "yes" as const }, texts: {}, shown: { [common]: { text: "최신 질문", by: "base" as const } } };
    const loaded = [reload, other].map(country => ({
      country, draft: encode_draft(product, country, fresh), revision: country + "-new", updated_at: "2025-01-01T00:00:00Z",
    }));
    const previous = { ...encode_draft(product, other, {
      answers: { [common]: "no", [own]: "yes" }, texts: {}, shown: { [common]: { text: "예전 질문", by: "base" } },
    }, undefined, ["pl"], [{ code: "19019099" }]), client: "tab", seq: 1, base_revision: other + "-old" };
    const saver = create_draft_saver<DraftPayload>();
    let writes = 0;
    saver.schedule(other, async () => { writes++; throw conflict; }, previous, "choice");
    await saver.settle("");
    const { rows, bases } = draft_sources(loaded, code => saver.unsent(code));
    const restored = restore_drafts(product, rows, loaded);
    assert.equal(restored.input.answers[common], "yes");
    assert.equal(restored.input.shown?.[common]?.text, "최신 질문");
    assert.equal(restored.input.answers[own], "yes");
    assert.deepEqual(restored.ready[other], ["pl"]);
    assert.equal(restored.hs_notes?.[other]?.[0]?.code, "19019099");
    assert.equal(bases.get(other), other + "-old");
    assert.equal(bases.get(reload), reload + "-new");
    const known = new Map<"sg" | "fr", string>();
    remember_loaded(product, rows, restored, known);
    const changes = changed_drafts(product, restored.input, restored.flows, known,
      { ...restored.ready, [reload]: ["ci"] }, restored.hs_notes);
    assert.deepEqual(changes.map(entry => entry.country), [reload]);
    assert.equal(changes[0].payload.answers.find(item => item.q === "animal")?.value, "yes");
    saver.update_unsent(other, refreshed_pending_draft(product, other, restored, previous, 2));
    const pending = saver.unsent(other)!;
    assert.equal(pending.base_revision, other + "-old");
    assert.equal(pending.client, "tab");
    assert.equal(pending.seq, 2);
    assert.equal(saver.state(other).status, "conflict");
    const again = restore_drafts(product, draft_sources(loaded, code => saver.unsent(code)).rows);
    assert.deepEqual(again.input, restored.input);
    assert.deepEqual(again.ready, restored.ready);
    assert.deepEqual(again.hs_notes, restored.hs_notes);
    saver.retry(other);
    await saver.settle("");
    assert.equal(writes, 1);
    saver.dispose();
  });
}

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
