// 실제 저장 모듈과 메모리 DB. 첨부 선택·취소 화면은 NODE_PATH의 jsdom으로 검증한다.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { act, createElement } from "react";
import { archive_copy_request, archive_item, ArchiveSourceUnavailable } from "../src/features/regulations/archive_preparation.ts";
import { ArchiveCleanupError, supabase_review_store } from "../src/features/regulations/storage.ts";
import { ready_items } from "../src/features/regulations/ready_checks.ts";
import { fr_both_snapshot, sg_ready_snapshot } from "./history_print_fixtures.mts";
import { memory_server, setup } from "./ready_sim_helpers.mts";

const file = (name = "검토.pdf") => new File(["test-" + name], name, { type: "application/pdf" });
const countries = { sg: () => sg_ready_snapshot("A"), fr: fr_both_snapshot };
const require = createRequire(import.meta.url);
let skip: string | false = false;
try { require.resolve("jsdom"); } catch { skip = "격리 화면 시험용 jsdom 없음"; }

async function fixture(country: keyof typeof countries = "sg") {
  const { db, store, saver } = setup();
  const snapshot = countries[country]();
  snapshot.hs_notes = [{ code: "19019099", memo: "보존할 기존 메모" }];
  const original = await store.save_result("original", snapshot, "원본");
  const source = db.tables.regulation_review_results[0];
  const opened = structuredClone(source.snapshot) as typeof snapshot;
  const grouped = opened.groups.flatMap(group => group.rows.flatMap(row => ready_items(row))).find(item => item.key.includes(":"))!;
  assert.ok(grouped);
  const send = (files = new Map([["ci", file()]]), edits = new Map<string, boolean>()) =>
    archive_copy_request(store, original.id, opened, edits, original.title!, files);
  return { db, store, saver, original, source, opened, grouped, send };
}

for (const country of ["sg", "fr"] as const) {
  test(country + " · 일반·묶음 증빙과 체크를 한 번에 사본에 반영하고 원본과 초안은 그대로 둔다", async () => {
    const { db, store, opened, original, grouped, send } = await fixture(country);
    const uploads = new Map([["ci", file()], [grouped.entry, file("묶음.pdf")]]);
    const copy = await send(uploads, new Map([["pl", true]]))();
    assert.notEqual(copy.id, original.id);
    const after = (await store.get_result(copy.id))!.snapshot as typeof opened;
    const expected = structuredClone(opened);
    archive_item(expected, "pl")!.target.ready = true;
    for (const [entry, f] of uploads) {
      const saved = archive_item(after, entry)!.target.evidence!;
      assert.deepEqual(saved, { archive: true, id: saved.id, name: f.name });
      const link = await store.open_evidence(saved.id, { owner_id: store.user_id, product_code: opened.product.code, country }, saved.archive);
      assert.equal(db.read_signed(link!), await f.text());
      archive_item(expected, entry)!.target.evidence = saved;
    }
    assert.deepEqual(after, expected);
    assert.deepEqual((await store.get_result(original.id))!.snapshot, opened);
    assert.deepEqual(await store.list_evidence(opened.product.code), []);
    assert.equal(db.log.uploads.length, 2);
    assert.equal(db.tables.regulation_review_drafts.length, 0);
  });

  test(country + " · 내 이력 수정에서 교체·선택 취소·첨부만 저장 후 다시 열기", { skip }, async () => {
    const { db, store, saver, original, grouped, opened } = await fixture(country);
    const { JSDOM } = require("jsdom");
    const { window } = new JSDOM('<div id="app"></div>', { url: "http://localhost/" });
    const { document } = window;
    Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
    window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    const { createRoot } = await import("react-dom/client");
    const { ReviewHistory } = await import("../src/features/regulations/review_history.tsx");
    const root = createRoot(document.getElementById("app"));
    const qs = (s: string) => document.querySelector(s);
    const button = (label: string) => [...document.querySelectorAll("button")].find(el => el.textContent === label);
    const click = async (s: string) => {
      const el = s.startsWith("[") ? qs(s) : button(s);
      assert.ok(el && !el.disabled, s);
      await act(async () => el.click());
    };
    const pick = async (key: string, f: File) => {
      const input = qs('[data-evidence="' + key + '"] input[type=file]');
      assert.ok(input, key);
      Object.defineProperty(input, "files", { value: [f], configurable: true });
      await act(async () => { input.dispatchEvent(new window.Event("change", { bubbles: true })); });
    };
    const open = (id: string) => click('[data-history-item="' + id + '"] [data-history-item-open]');
    try {
      await act(async () => root.render(createElement(ReviewHistory, { account: { mode: "ready", user_id: store.user_id, store, saver } })));
      await click("[data-history-open]");
      await open(original.id);
      assert.equal(qs("dialog input[type=file]"), null);
      await click("준비 상태 수정");
      assert.ok(button("새 이력으로 저장").disabled);
      await pick("ci", new File([], "empty.pdf"));
      assert.match(qs('[data-evidence="ci"] [role=alert]').textContent, /빈 파일/);
      assert.ok(button("새 이력으로 저장").disabled);
      await pick("ci", file());
      assert.match(qs('[data-evidence="ci"]').textContent, country === "sg" ? /교체 예정/ : /첨부 예정/);
      await click('[data-ready-item="ci"] input');
      assert.match(qs("dialog").textContent, /변경한 서류 1건/);
      await click('[data-ready-item="ci"] input');
      await click("선택 취소");
      assert.ok(button("새 이력으로 저장").disabled);
      if (country === "sg") assert.ok(qs('[data-evidence-open="file-a-ci"]'));
      await pick(grouped.key, file());
      await click("취소");
      assert.equal(qs("dialog input[type=file]"), null);
      await click("준비 상태 수정");
      assert.ok(button("새 이력으로 저장").disabled);
      await pick("pl", file());
      assert.equal(db.log.uploads.length, 0);
      assert.equal(qs('[data-evidence="pl"] [data-evidence-open]'), null);
      await click("새 이력으로 저장");
      assert.equal(db.tables.regulation_review_results.length, 2);
      const copy = db.tables.regulation_review_results[1];
      assert.equal(qs("[data-history-detail]").dataset.historyDetail, copy.id);
      const expected = structuredClone(opened);
      archive_item(expected, "pl")!.target.evidence = archive_item(copy.snapshot, "pl")!.target.evidence;
      assert.deepEqual(copy.snapshot, expected);
      assert.deepEqual(db.tables.regulation_review_results[0].snapshot, opened);
      await click("[data-history-back]");
      await open(copy.id);
      assert.equal(qs('[data-evidence="pl"] [data-evidence-open]').textContent, "검토.pdf");
      assert.equal(db.log.uploads.length, 1);
    } finally {
      await act(async () => root.unmount());
      window.close();
    }
  });
}

test("같은 증빙 동시 교체는 중단하고 다른 서류 수정은 병합한다", async () => {
  for (const same of [false, true]) {
    const { send, db, source } = await fixture();
    const rpc = db.client.rpc;
    let calls = 0;
    db.client.rpc = async (...args: unknown[]) => {
      if (++calls === 1) {
        source.archive_version = crypto.randomUUID();
        archive_item(source.snapshot, same ? "ci" : "pl")!.target.evidence = { id: "team", name: "다른 파일.pdf", archive: true };
      }
      return rpc(...args);
    };
    if (same) {
      await assert.rejects(send()(), { code: "40001", message: "archive_item_changed" });
      assert.equal(db.tables.regulation_review_results.length, 1);
      assert.equal(db.objects.size, 0);
    } else {
      await send()();
      assert.equal(calls, 2);
      assert.equal(archive_item(db.tables.regulation_review_results[1].snapshot, "pl")!.target.evidence?.id, "team");
      assert.equal(db.objects.size, 1);
    }
    assert.equal(db.log.uploads.length, 1);
  }
});

test("두 번째 업로드 실패는 먼저 올린 미연결 파일만 정리하고 재시도할 수 있다", async () => {
  const { db, store, send } = await fixture();
  const start = store.upload_archive_file;
  const previous = await start(crypto.randomUUID(), file("기존.pdf"));
  let count = 0;
  store.upload_archive_file = (id, f) => {
    if (++count === 2) db.faults.upload = 1;
    return start(id, f);
  };
  const retry = send(new Map([["ci", file()], ["pl", file("포장.pdf")]]));
  await assert.rejects(retry());
  assert.deepEqual([...db.objects.keys()], [store.user_id + "/" + previous.id]);
  assert.equal(db.tables.regulation_review_results.length, 1);
  await retry();
  assert.equal(db.objects.size, 3);
  assert.equal(db.tables.regulation_review_results.length, 2);
});

test("사본 응답 유실은 같은 요청·파일을 재사용하고 원본 삭제 후에도 기존 사본을 연다", async () => {
  const { db, send } = await fixture();
  const retry = send();
  db.faults.results_lost = 1;
  await assert.rejects(retry(), { code: "08006" });
  assert.equal(db.objects.size, 1);
  db.tables.regulation_review_results.shift();
  assert.equal((await retry()).id, db.tables.regulation_review_results[0].id);
  assert.equal(db.log.result_inserts.length, 2);
  assert.equal(db.log.uploads.length, 1);
});

test("원본 삭제·함수 미적용·정리 실패를 구분하고 일반 저장으로 우회하지 않는다", async () => {
  for (const mode of ["삭제", "함수 없음", "정리 실패"]) {
    const { db, store, send } = await fixture();
    db.client.rpc = async () => mode === "삭제" ? { data: null } : { error: { code: "PGRST202" } };
    if (mode === "정리 실패") store.cleanup_archive_uploads = async () => { throw new Error("offline"); };
    await assert.rejects(send()(), mode === "삭제" ? ArchiveSourceUnavailable
      : mode === "함수 없음" ? { code: "PGRST202" } : ArchiveCleanupError);
    assert.equal(db.tables.regulation_review_results.length, 1);
    assert.equal(db.objects.size, mode === "정리 실패" ? 1 : 0);
  }
});

test("팀원이 내 사본 증빙을 열 수 있지만 내 원본으로 작성자 전용 첨부 사본은 만들 수 없다", async () => {
  const db = memory_server({ team_members: ["a", "b"] });
  const a = supabase_review_store(db.client_for("a"), "a");
  const b = supabase_review_store(db.client_for("b"), "b");
  const opened = sg_ready_snapshot("B");
  const source = await a.save_result("source", opened, "원본");
  const files = new Map([["ci", file()]]);
  await assert.rejects(archive_copy_request(b, source.id, opened, new Map(), "사본", files)(), ArchiveSourceUnavailable);
  assert.equal(db.log.uploads.length, 0);
  const copy = await archive_copy_request(a, source.id, opened, new Map(), "사본", files)();
  const latest = (await b.get_result(copy.id))!;
  const ref = archive_item(latest.snapshot as typeof opened, "ci")!.target.evidence!;
  const scope = { product_code: opened.product.code, country: opened.country.code, owner_id: "a" };
  assert.equal(db.read_signed((await b.open_evidence(ref.id, scope, true))!), "test-검토.pdf");
  assert.equal(await b.open_evidence(ref.id, { ...scope, owner_id: "b" }, true), null);
});
