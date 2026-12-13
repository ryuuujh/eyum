// NODE_PATH의 격리 jsdom과 메모리 저장소를 사용한다. 로그인·AI·팀 DB 요청은 없다.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { act, createElement } from "react";
import { encode_draft, has_country_progress, type CountryCode } from "../src/features/regulations/review_draft.ts";
import { start_flow } from "../src/features/regulations/review_flow.ts";
import type { StepCommand, StepReport } from "../src/features/regulations/regulation_review.tsx";
import { sg_hs_view } from "../src/features/regulations/sg_hs_view.ts";
import { sg_pick_store } from "../src/features/regulations/sg_pick_store.ts";
import { countries, setup } from "./ready_sim_helpers.mts";
import { virtual_product } from "./screen_sim_helpers.mts";

const require = createRequire(import.meta.url);
let skip: string | false = false;
try { require.resolve("jsdom"); } catch { skip = "격리 화면 시험용 jsdom 없음"; }
const product = { ...virtual_product("test", "초안 시험 제품", [{ name: "소스", animal: null, id: "sauce" }]), hs6: "190190" };
const common = product.parts[0].question_id;
const common_input = { answers: { [common]: "no" as const }, texts: {} };
const result = { ...start_flow, view: "result" as const, reached: "result" as const };
const notes = [{ code: "19019099", name: "검토한 후보" }];
for (const code of ["sg", "fr"] as const) {
  const other = code === "sg" ? "fr" : "sg";
  const local = code === "sg" ? "sg_heating_purpose" : "fr_eu_purpose";
  const name = countries[code].name;
  test(name + " · 최초 화면과 공통 답만 있는 초안은 묻지 않고 국가 답변·선택 후보·체크·단계는 선택 대상이다", () => {
    const blank = encode_draft(product, code, { answers: {}, texts: {} });
    assert.equal(has_country_progress(blank, code), false);
    assert.equal(has_country_progress(encode_draft(product, code, common_input), code), false);
    for (const changed of [
      { answers: [{ q: local, value: "yes" as const }] }, { texts: [{ q: local, value: "시험" }] },
      { ready: ["ci"] }, { hs_notes: notes }, { flow: { ...blank.flow, reached: "traits" as const } },
    ]) assert.equal(has_country_progress({ ...blank, ...changed }, code), true);
  });

  for (const [mode, title] of [
    ["fresh", "처음 작성한 초안은 제품·국가 왕복과 재마운트 시 다시 묻지 않고 다른 나라 초안을 만들지 않는다"],
    ["resume", "이어서 검토로 단계·준비 상태·후보 복원"],
    ["reset", "취소 후 새로 시작해 해당 국가만 초기화"],
  ] as const) test(name + " · " + title, { skip }, async () => {
    const { JSDOM } = require("jsdom");
    const { window } = new JSDOM('<div id="app"></div>', { url: "http://localhost/", pretendToBeVisual: true });
    const { document } = window;
    window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    window.HTMLDialogElement.prototype.close = function () { this.open = false; };
    Object.assign(globalThis, { window, self: window, document, HTMLElement: window.HTMLElement,
      requestAnimationFrame: window.requestAnimationFrame, IS_REACT_ACT_ENVIRONMENT: true });
    const { createRoot } = await import("react-dom/client");
    const { RegulationReview } = await import("../src/features/regulations/regulation_review.tsx");
    const { db, store, saver } = setup();
    const account = { mode: "ready" as const, key: "test", user_id: store.user_id, store, saver };
    const draft = encode_draft(product, code, { answers: { ...common_input.answers, [local]: "yes" }, texts: {} }, result, ["ci"], notes);
    // HS가 바뀌어 제외되는 후보가 아직 선택하지 않은 다른 국가에서 자동으로 지워지면 안 된다.
    const untouched = { ...encode_draft(product, other, common_input, result, ["pl"]), hs_notes: [{ code: "12345678" }] };
    if (mode !== "fresh") {
      await store.save_draft(product.code, other, untouched);
      await store.save_draft(product.code, code, draft);
    }
    await store.upload_evidence({ id: "proof", product_code: product.code, country: code, doc_key: "ci", entry: "ci",
      file: new File(["sample"], "proof.pdf", { type: "application/pdf" }), file_name: "proof.pdf", mime_type: "application/pdf" });
    const originals = structuredClone(db.tables.regulation_review_drafts);
    const files = structuredClone(db.tables.regulation_evidence_files);
    const root = createRoot(document.getElementById("app"));
    let request = 0;
    const picks = sg_pick_store(async () => { request++; return { status: "done" }; });
    const draft_choices = new Set<string>();
    let handler: (cmd: StepCommand) => void = () => {};
    let reloaded = 0;
    const reports: StepReport[] = [];
    const render = async (country: CountryCode, active = true, item = product) => {
      await act(async () => {
        root.render(createElement(RegulationReview, {
          key: item.code, country: countries[country], product: item, active, reload_detail: () => { reloaded++; }, sg_view: sg_hs_view(null, "loading"), retry_hs: () => {},
          picks, draft_choices, entry: mode === "fresh" ? null : { kind: "enter", code: product.code, seq: 1, stage: "hs", country },
          register: (_, fn) => { handler = fn; return () => {}; }, report: value => reports.push(value),
          user_step: () => {}, user_edit: () => {}, account,
        }));
      });
    };
    const click = async (selector: string) => {
      const button = document.querySelector(selector);
      assert.ok(button, selector);
      await act(async () => { button.click(); });
      await act(async () => { await saver.settle(""); });
    };
    const quiet = () => {
      assert.equal(document.querySelector("[data-save-slot], [data-save-status], [data-resumed], [data-draft-choice]"), null);
      assert.equal(document.documentElement.style.overflow, "");
      assert.doesNotMatch(document.body.textContent, /임시 저장 중|임시 저장됨|이어서 검토|진행 상황은 자동/);
    };
    try {
      await render(code);
      if (mode === "fresh") {
        quiet();
        assert.equal(db.tables.regulation_review_drafts.length, 0);
        await act(async () => { handler({ kind: "step", seq: 1, code: product.code, stage: "traits", country: code }); });
        await click('input[name="' + common + '"][value="no"]');
        await render(other);
        quiet();
        await render(code);
        quiet();
        await render(code, true, { ...product, code: "second" });
        await render(code);
        quiet();
        assert.equal(reports.at(-1)?.stage, "traits");
        assert.equal(document.querySelector('input[name="' + common + '"][value="no"]').checked, true);
        await act(async () => { await saver.settle(""); });
        assert.deepEqual(db.tables.regulation_review_drafts.map(row => [row.product_code, row.country_code]), [[product.code, code.toUpperCase()]]);
        return;
      }
      const modal = document.querySelector("dialog[open][data-draft-choice]");
      assert.ok(modal);
      assert.match(modal.textContent, /이어서 검토할까요\?.*초안 시험 제품.*3단계 체크리스트/);
      assert.ok(modal.textContent.includes(name));
      assert.ok(modal.querySelector("time[datetime]"));
      assert.equal(document.activeElement, modal.querySelector("[data-draft-resume]"));
      assert.equal(document.documentElement.style.overflow, "hidden");
      const escape = async () => {
        const cancel = new window.Event("cancel", { cancelable: true });
        await act(async () => { modal.dispatchEvent(cancel); });
        assert.ok(cancel.defaultPrevented);
        assert.ok(modal.open);
      };
      await escape();
      assert.equal(reports.at(-1)?.ready, false);
      await act(async () => { handler({ kind: "step", seq: 2, code: product.code, stage: "hs", country: code }); });
      await act(async () => { await saver.settle(""); });
      assert.equal(document.querySelector("#review_hs"), null);
      assert.ok(document.querySelector("#review_result"), "선택하기 전에는 저장된 단계가 배경에 그대로 보인다");
      assert.equal(request, 0);
      assert.deepEqual(db.tables.regulation_review_drafts, originals);
      if (mode === "resume") {
        await click("[data-draft-resume]");
        assert.equal(reports.at(-1)?.stage, "result");
        assert.equal(document.querySelector('[data-ready-item="ci"] input').checked, true);
        assert.ok(document.querySelector('[data-evidence-open="proof"]'));
        assert.match(document.body.textContent, /검토한 후보/);
        assert.equal(document.activeElement.id, "review_result_title");
      } else {
        await click("[data-draft-restart]");
        assert.equal(document.querySelector("dialog[open]"), modal);
        assert.equal(document.activeElement, modal.querySelector("[data-draft-cancel]"));
        assert.match(modal.textContent, /공통 답변.*기존 증빙.*보관함/);
        await escape();
        assert.equal(document.activeElement, modal.querySelector("[data-draft-resume]"));
        await click("[data-draft-restart]");
        await click("[data-draft-cancel]");
        assert.equal(reloaded, 0);
        assert.deepEqual(db.tables.regulation_review_drafts, originals);
        await click("[data-draft-restart]");
        await click("[data-draft-confirm]");
        assert.equal(reloaded, 1);
        assert.ok(document.querySelector("#review_hs"));
        const reset = db.draft_of(product.code, code === "sg" ? "SG" : "FR");
        assert.equal(reset.flow.view, "hs");
        assert.deepEqual(reset.answers, encode_draft(product, code, common_input).answers);
        assert.equal(reset.ready, undefined);
        assert.equal(reset.hs_notes, undefined);
      }
      assert.equal(modal.open, false);
      quiet();
      assert.deepEqual(db.draft_of(product.code, code === "sg" ? "FR" : "SG"), untouched);
      assert.deepEqual(db.tables.regulation_evidence_files, files);
      assert.equal(db.tables.regulation_review_results.length, 0);
      await render(code, false);
      await render(other);
      assert.ok(document.querySelector("[data-draft-choice]"));
      await render(code);
      quiet();
      assert.equal(reports.at(-1)?.ready, true);
      await act(async () => { root.render(null); });
      await render(code);
      quiet();
    } finally {
      await act(async () => { root.unmount(); });
      saver.dispose();
      window.close();
    }
  });
}
