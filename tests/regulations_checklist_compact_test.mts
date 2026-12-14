// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_checklist_compact_test.mts
// 가상 제품의 ③과 같은 스냅샷을 연 보관함을 서버 렌더링한다. DB·AI 호출은 없다.
import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChecklistResult, ChecklistView, type ChecklistFilter, type EvidenceUploadState } from "../src/features/regulations/checklist_result.tsx";
import { ready_items } from "../src/features/regulations/ready_checks.ts";
import { fr_both_snapshot, sg_ready_snapshot } from "./history_print_fixtures.mts";
import { SavedResult } from "../src/features/regulations/review_history.tsx";
import { build_snapshot } from "../src/features/regulations/review_snapshot.ts";
import type { Answers, ReviewProduct, Texts } from "../src/features/regulations/screening.ts";
import { review_questions } from "../src/features/regulations/sfa_meat_fat.ts";
import { countries, virtual_product } from "./screen_sim_helpers.mts";

const same_name = virtual_product("test-sauces", "가상 소스 세트", [
  { id: "a", name: "소스", animal: null }, { id: "b", name: "소스", animal: null },
]);
const cheese = virtual_product("test-cheese", "가상 치즈 소스 제품", [
  { name: "떡", animal: "없음" }, { name: "치즈 소스", animal: "있음" },
]);

function live(code: keyof typeof countries, product: ReviewProduct, answers: Answers = {}, texts: Texts = {}, filter: ChecklistFilter = "전체") {
  const unanswered = review_questions(product, code, answers).filter(item => !answers[item.id]);
  return renderToStaticMarkup(createElement(ChecklistResult, {
    country: countries[code], product, answers, texts, unanswered, filter, set_filter() {}, actions: null,
    go_question() {}, ready: [], set_ready() {}, evidence: { current: new Map(), attach() {} },
  }));
}

const targets = (html: string) => [...html.matchAll(/<button\b[^>]* data-target="([^"]+)"/g)].map(m => m[1]).sort();
const links = (html: string) => [...html.matchAll(/<button\b[^>]* data-row-target="([^"]+)"/g)].map(m => m[1]).sort();
const rows = (html: string) => html.match(/<details\b[^>]* data-row="[^"]+"[^>]*>/g) ?? [];

for (const code of ["sg", "fr"] as const) {
  test(countries[code].name + " · 접힌 묶음의 증빙 수와 업로드 중·실패 안내, 서류별 조작 유지", () => {
    const snapshot = code === "sg" ? sg_ready_snapshot("A") : fr_both_snapshot();
    const id = code === "sg" ? "sfa_meat_fat" : "eu_comp";
    const row = snapshot.groups.flatMap(group => group.rows).find(item => item.id === id)!;
    const [first] = ready_items(row);
    for (const [index, doc] of row.documents!.entries()) {
      if (index < 2) doc.evidence = { id: `test-evidence-${index}`, name: `가상 증빙 ${index}.pdf` };
      else delete doc.evidence;
    }
    const render = (state?: EvidenceUploadState) => renderToStaticMarkup(createElement(ChecklistView, {
      snapshot, filter: "전체", set_filter() {}, set_ready() {},
      evidence: { attach() {}, pending: state && new Map([[first.entry, state]]) },
    })).split(`data-row="${id}"`)[1].split("</details>")[0];
    const html = render();
    assert.match(html.split("</summary>")[0], /증빙 2건/);
    assert.equal(html.split(`data-evidence="${first.key}"`).length, 2);
    assert.match(render({ name: "시험.pdf", status: "uploading" }).split("</summary>")[0], /증빙 처리 중/);
    assert.match(render({ name: "시험.pdf", status: "failed" }).split("</summary>")[0], /role="alert">증빙 처리 실패/);
  });

  test(countries[code].name + " · ③의 모든 서류는 접혀 있고 상업송장 체크와 증빙은 밖에 있다", () => {
    const html = live(code, same_name);
    assert.equal(html.match(/<button\b[^>]* data-toggle-rows/g)?.length, 1);
    const tags = rows(html);
    assert.ok(tags.length > 3);
    for (const tag of tags) assert.doesNotMatch(tag, /\sopen\b/);
    const ci = html.split('data-row="ci"')[1].split("data-row-line=")[0];
    assert.match(ci, /<summary>[\s\S]*상업송장[\s\S]*필수[\s\S]*수출자[\s\S]*<\/summary>/);
    assert.match(ci, /<\/details>[\s\S]*data-ready-item="ci"[\s\S]*type="checkbox"[\s\S]*data-evidence="ci"[\s\S]*type="file"/);
  });

  test(countries[code].name + " · 같은 질문은 상단 한 번, 동명 구성품 두 개와 서류별 이동 대상은 구분", () => {
    const html = live(code, same_name);
    const expected = ["q_animal_a", "q_animal_b"];
    if (code === "fr") expected.push("q_fr_eu_purpose");
    assert.deepEqual(targets(html), expected);
    const partial = html.split('data-checklist="partial"')[1].split("</section>")[0];
    assert.deepEqual(targets(partial), expected);
    const text = html.replace(/<[^>]+>/g, "");
    for (const question of review_questions(same_name, code, {})) assert.equal(text.split(question.title).length - 1, 1, question.id);
    for (const target of expected) {
      const number = partial.split(`data-target="${target}"`)[1].match(/<b>(\d+)<\/b>/)?.[1];
      assert.ok(number, target);
      const shortcuts = html.split(`data-row-target="${target}"`).slice(1);
      assert.ok(shortcuts.length >= 2, target);
      for (const shortcut of shortcuts) assert.ok(shortcut.split(">")[1].startsWith(`${number}번 답변하기`), target);
    }
    const changed = live(code, same_name, { animal_a: "no" });
    assert.deepEqual(targets(changed), expected.slice(1));
    assert.ok(!links(changed).includes("q_animal_a"));
  });

  test(countries[code].name + " · 보관함 상세는 저장한 질문을 읽기 전용으로 표시하고 기존 펼침 유지", () => {
    const snapshot = build_snapshot(countries[code], same_name, {}, {});
    const saved = renderToStaticMarkup(createElement(SavedResult, { snapshot, filter: "전체", set_filter() {} }));
    assert.doesNotMatch(saved, /data-toggle-rows|data-checklist="partial"|data-row-target=|data-target=/);
    const waiting = snapshot.groups.flatMap(group => group.rows.flatMap(row => row.waiting ?? []));
    assert.ok(waiting.length > 0);
    assert.equal(saved.match(/data-saved-need/g)?.length, waiting.length);
    assert.ok(rows(saved).some(tag => tag.includes('data-row="animal"') && /\sopen\b/.test(tag)));
  });
}

const answered: Answers = {
  fr_processed_1: "yes", fr_packaging: "yes", fr_plant: "yes", fr_character: "yes", fr_eu_purpose: "yes",
  fr_first_entry: "yes", fr_clearance: "yes", fr_temp: "managed", fr_meat: "yes", fr_cn: "yes", fr_cn_exists: "yes",
};

test("프랑스 · 선택 답이 모두 있어도 CN 대조 근거와 최저온도는 각각 표시하고 필터 때문에 사라지지 않는다", () => {
  assert.ok(review_questions(cheese, "fr", answered).every(item => answered[item.id]));
  const texts = { fr_cn_code: "19019099" };
  const expected = ["input_fr_cn_basis", "input_fr_min_temp"];
  const html = live("fr", cheese, answered, texts);
  assert.deepEqual(targets(html), expected);
  assert.deepEqual(links(html), expected);
  const filtered = live("fr", cheese, answered, texts, "필수");
  assert.doesNotMatch(filtered, /data-row="eu_comp"/);
  assert.deepEqual(links(filtered), []);
  assert.deepEqual(targets(filtered), expected);
  const complete = live("fr", cheese, answered, { ...texts, fr_cn_basis: "가상 대조 근거", fr_min_temp: "0" });
  assert.doesNotMatch(complete, /data-checklist="partial"|data-row-target=|data-target=/);
});

test("프랑스 · 기입한 CN과 목록 해당 답이 모순되면 이미 답한 선택 질문도 다시 확인한다", () => {
  const html = live("fr", cheese, { ...answered, fr_temp: "yes" }, { fr_cn_code: "04061030", fr_cn_basis: "가상 대조 근거" });
  assert.deepEqual(targets(html), ["q_fr_cn"]);
  assert.deepEqual(links(html), ["q_fr_cn"]);
});

test("프랑스 · 동명 봉지의 ‘대조 근거 입력’은 두 건이고 첫 봉지만 확정돼도 나머지 입력과 판정 대기 표시가 남는다", () => {
  const product = virtual_product("test-pouches", "가상 소스 두 봉지", [
    { name: "떡", animal: "없음" }, { name: "소스", animal: "있음" }, { name: "소스", animal: "있음" },
  ]);
  const answers: Answers = {
    fr_packaging: "no", fr_processed_1: "yes", fr_processed_2: "yes", fr_eu_purpose: "yes", fr_first_entry: "yes", fr_clearance: "yes",
    fr_plant_1: "yes", fr_character_1: "yes", fr_temp_1: "yes", fr_cn_1: "yes", fr_cn_exists_1: "yes",
    fr_plant_2: "yes", fr_character_2: "yes", fr_temp_2: "yes", fr_cn_2: "yes", fr_cn_exists_2: "yes",
  };
  const texts = { fr_cn_code_1: "19012000", fr_cn_code_2: "19019099" };
  assert.deepEqual(targets(live("fr", product, answers, texts)), ["input_fr_cn_basis_1", "input_fr_cn_basis_2"]);
  const mixed = live("fr", product, answers, { ...texts, fr_cn_basis_1: "첫 봉지 가상 대조 근거" }, "필수");
  assert.deepEqual(targets(mixed), ["input_fr_cn_basis_2"]);
  assert.deepEqual(links(mixed), ["input_fr_cn_basis_2"]);
  const summary = mixed.split('data-row="eu_comp"')[1].split("</summary>")[0];
  assert.match(summary, /data-status="필수".*data-unit-mark=.*data-status="판정 대기"/);
});

test("싱가포르 · 원재료 알류 표시와 동물성 원료 확인값의 충돌은 질문 없이 접힌 행에 경고한다", () => {
  const product = virtual_product("test-conflict", "가상 고명", [{ id: "egg", name: "고명", animal: "없음" }]);
  Object.assign(product.parts[0], { egg: "yes", animal_egg_conflict: true });
  const html = live("sg", product);
  assert.doesNotMatch(html, /data-checklist="partial"|data-row-target=|data-target=/);
  const egg = html.split('data-row="sfa_processed_egg"')[1].split("</summary>")[0];
  assert.doesNotMatch(egg, /\sopen\b/);
  assert.match(egg, /data-conflict-mark[^>]*>제품 정보 불일치/);
});
