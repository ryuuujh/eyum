// 격리 React 시험. NODE_PATH에 jsdom 31이 있는 node_modules를 지정한다.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { act, createElement } from "react";
import { encode_draft } from "../src/features/regulations/review_draft.ts";
import { start_flow } from "../src/features/regulations/review_flow.ts";
import { sg_hs_view } from "../src/features/regulations/sg_hs_view.ts";
import { sg_pick_store } from "../src/features/regulations/sg_pick_store.ts";
import { countries, setup } from "./ready_sim_helpers.mts";
import { virtual_product } from "./screen_sim_helpers.mts";

const require = createRequire(import.meta.url);
let skip: string | false = false;
try { require.resolve("jsdom"); } catch { skip = "격리 화면 시험용 jsdom 없음"; }

for (const country of Object.values(countries)) for (const delayed of [false, true]) {
  test(country.name + " · 초안 충돌 복구 후 다른 창의 증빙 교체와 해제를 새 이력에 반영 · " +
    (delayed ? "복구 전 목록이 늦게 도착" : "기존 목록 표시 중"), { skip }, async () => {
    const { JSDOM } = require("jsdom");
    const { window } = new JSDOM('<div id="app"></div>', { url: "http://localhost/" });
    const { document } = window;
    window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    window.HTMLDialogElement.prototype.close = function () { this.open = false; };
    Object.assign(globalThis, { window, self: window, document, HTMLElement: window.HTMLElement, getComputedStyle: window.getComputedStyle, IS_REACT_ACT_ENVIRONMENT: true });
    window.Range.prototype.getBoundingClientRect = () => new window.DOMRect();
    window.confirm = () => true;
    const { createRoot } = await import("react-dom/client");
    const { RegulationReview } = await import("../src/features/regulations/regulation_review.tsx");
    const { db, store, saver } = setup();
    const product = virtual_product("draft-reload", "가상 제품", []);
    const upload = async (entry: string, id: string) => store.upload_evidence({
      id, product_code: product.code, country: country.code, doc_key: entry, entry,
      file: new File(["sample"], id + ".pdf", { type: "application/pdf" }), file_name: id + ".pdf", mime_type: "application/pdf",
    });
    const draft = (ready: string[]) => encode_draft(product, country.code, { answers: {}, texts: {} },
      { ...start_flow, view: "result", reached: "result" }, ready);
    await store.save_draft(product.code, country.code, draft([]));
    await upload("ci", "old-ci");
    await upload("pl", "old-pl");
    const first = Promise.withResolvers<void>();
    if (delayed) {
      const read = store.list_evidence;
      let initial = true;
      store.list_evidence = async code => {
        const wait = initial;
        initial = false;
        const files = await read(code);
        if (wait) await first.promise;
        return files;
      };
    }
    const root = createRoot(document.getElementById("app"));
    const click = async (selector: string) => {
      const el = selector.startsWith("[") ? document.querySelector(selector)
        : [...document.querySelectorAll("button")].find(button => button.textContent === selector);
      assert.ok(el && !el.disabled, selector);
      await act(async () => { el.click(); });
    };
    try {
      await act(async () => {
        root.render(createElement(RegulationReview, {
          country, product, active: true, reload_detail: () => {}, sg_view: sg_hs_view(null, "loading"), retry_hs: () => {},
          picks: sg_pick_store(() => new Promise(() => {})), entry: null, register: () => () => {}, report: () => {},
          user_step: () => {}, user_edit: () => {},
          account: { mode: "ready", key: "test", user_id: store.user_id, store, saver },
        }));
      });
      await click("[data-draft-resume]");
      if (!delayed) assert.ok(document.querySelector('[data-evidence-open="old-ci"]'));
      await store.save_draft(product.code, country.code, draft(["pl"]));
      await upload("ci", "new-ci");
      await store.detach_evidence("old-pl");
      store.save_draft = async () => { throw { code: "40001", message: "draft_changed" }; };
      await click('[data-ready-item="ci"] input');
      await act(async () => { await saver.settle(""); });
      const notice = document.querySelector('#review_result [data-section-head] > #review_save_line');
      assert.equal(document.querySelectorAll('#review_save_line').length, 1);
      assert.ok(notice?.nextElementSibling?.matches('[data-head-badge]'), '③ 충돌 안내는 상태 배지 바로 앞');
      assert.equal(notice.querySelector('[data-save-conflict] button')?.textContent, '최신 초안 불러오기');
      const gate = Promise.withResolvers<void>();
      db.faults.list_gate = gate.promise;
      await click("[data-save-conflict] button");
      assert.equal(document.querySelector('[data-save-conflict]'), null);
      assert.equal(document.querySelector('[data-draft-choice]'), null, '충돌 복구 때 다시 선택하지 않음');
      assert.ok(document.querySelector('[data-ready-item="pl"] input').checked);
      assert.ok([...document.querySelectorAll("button")].find(b => b.textContent === "검토 결과 저장")?.disabled);
      await act(async () => { gate.resolve(); });
      await act(async () => { first.resolve(); });
      assert.ok(document.querySelector('[data-evidence-open="new-ci"]'));
      assert.equal(document.querySelector('[data-evidence-open="old-ci"],[data-evidence-open="old-pl"]'), null);
      await click("검토 결과 저장");
      await click("이 제목으로 저장");
      const rows = db.tables.regulation_review_results[0].snapshot.groups.flatMap((group: { rows: object[] }) => group.rows);
      assert.equal(rows.find((row: { id: string }) => row.id === "ci").evidence.id, "new-ci");
      assert.equal(rows.find((row: { id: string }) => row.id === "pl").evidence, undefined);
    } finally {
      first.resolve();
      await act(async () => { root.unmount(); });
      saver.dispose();
      window.close();
    }
  });
}
