// 격리 시험. NODE_PATH에 jsdom 31이 있는 node_modules를 지정한 뒤
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_archive_copy_navigation_test.mts
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { act, createElement } from "react";
import { build_snapshot } from "../src/features/regulations/review_snapshot.ts";
import { countries, setup } from "./ready_sim_helpers.mts";
import { virtual_product } from "./screen_sim_helpers.mts";

const require = createRequire(import.meta.url);
let skip: string | false = false;
try { require.resolve("jsdom"); } catch { skip = "격리 화면 시험용 jsdom 없음"; }

for (const country of Object.values(countries)) for (const visit of ["목록", "닫았다 열기", "같은 원본", "다른 이력"]) {
  test(country.name + " · 사본 저장 중 화면 이동 후 목록 갱신과 초점 유지 · " + visit, { skip }, async () => {
    const { JSDOM } = require("jsdom");
    const { window } = new JSDOM('<div id="app"></div>', { url: "http://localhost/" });
    const { document } = window;
    Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
    window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new window.Event("close")); };
    const { createRoot } = await import("react-dom/client");
    const { ReviewHistory } = await import("../src/features/regulations/review_history.tsx");
    const { db, store, saver } = setup();
    const product = { ...virtual_product("copy-nav", "가상 제품", []), hs6: "190190" };
    const snapshot = build_snapshot(country, product, {}, {}, undefined, undefined, []);
    const original = await store.save_result("first", snapshot, "원본");
    const other = await store.save_result("second", snapshot, "다른 이력");
    const root = createRoot(document.getElementById("app"));
    const button = (label: string) => [...document.querySelectorAll("button")].find(b => b.textContent === label);
    const click = async (selector: string) => {
      const el = selector.startsWith("[") ? document.querySelector(selector) : button(selector);
      assert.ok(el && !el.disabled, selector);
      await act(async () => { el.click(); });
    };
    const open = (id: string) => click(`[data-history-item="${id}"] [data-history-item-open]`);
    const gate = Promise.withResolvers<void>();
    db.faults.result_gate = gate.promise;
    try {
      await act(async () => {
        root.render(createElement(ReviewHistory, { account: { mode: "ready", key: "test", user_id: store.user_id, store, saver } }));
      });
      await click("[data-history-open]");
      await open(original.id);
      await click("준비 상태 수정");
      await click('[data-ready-item="ci"] input');
      await click("새 이력으로 저장");
      assert.equal(db.log.result_inserts.length, 3);
      if (visit === "닫았다 열기") {
        await click("[data-history-close]");
        await click("[data-history-open]");
      } else await click("[data-history-back]");
      const target = visit === "같은 원본" ? original.id : visit === "다른 이력" ? other.id : null;
      if (target) await open(target);
      if (target) assert.equal(button("준비 상태 수정")?.disabled, target === original.id);
      const focus = document.querySelector(target ? "[data-history-print]" : "[data-history-search]");
      focus.focus();
      await act(async () => { gate.resolve(); });
      assert.equal(document.activeElement, focus);
      if (target) {
        assert.equal(document.querySelector("[data-history-detail]")?.dataset.historyDetail, target);
        assert.equal(button("준비 상태 수정")?.disabled, false);
        await click("[data-history-back]");
      }
      const rows = db.tables.regulation_review_results;
      assert.equal(rows.length, 3);
      assert.deepEqual([...document.querySelectorAll("[data-history-item]")].map(el => el.dataset.historyItem),
        [rows[2].id, other.id, original.id]);
    } finally {
      gate.resolve();
      await act(async () => { root.unmount(); });
      window.close();
    }
  });
}
