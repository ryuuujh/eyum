import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ComparisonRow } from "../src/features/regulations/hs_comparison.ts";
import { ComparisonResult } from "../src/features/regulations/hs_comparison_panel.tsx";
import { MissingCandidates } from "../src/features/regulations/hs_candidate_controls.tsx";

const candidate = (suffix: string, first: boolean): ComparisonRow => ({
  code: "190190" + suffix, official: "Official entry " + suffix, ingredient: null, evidence: null,
  status: "추가 확인 필요", reason: "완제품 유형 확인", composition_check: "함량 확인 " + suffix,
  first_reason: first ? "제품 유형 근거 " + suffix : undefined,
});
const render = (rows: ComparisonRow[], page = 0) => renderToStaticMarkup(createElement(ComparisonResult, { result: { rows, unavailable: false }, page }));

for (const [country, first, rest] of [
  ["SG", ["99"], ["11", "19", "20", "31", "32", "39", "41", "49", "91"]],
  ["FR", ["91", "99"], ["11", "19", "95"]],
] as const) {
  test(country + " · 처음에는 먼저 대조할 후보만 보이고 나머지는 닫힌 목록에 한 번씩 표시", () => {
    const rows = [...first.map(code => candidate(code, true)), ...rest.map(code => candidate(code, false))];
    const html = render(rows);
    const next = rows.length > 5 ? render(rows, 1) : "";
    const [visible, collapsed] = html.split('<details class="hs_remaining"');
    assert.equal(html.split("최종 코드 미확정").length - 1, 1);
    assert.match(visible, new RegExp("먼저 대조할 후보 " + first.length + "개"));
    assert.doesNotMatch(collapsed.split(">")[0], /\bopen\b/);
    assert.ok(collapsed.includes("나머지 후보 " + rest.length + "개"));
    assert.equal(html.split('class="hs_card"').length - 1, 5, "나머지를 펼쳐도 한 쪽에 총 5행");
    for (const code of first) {
      assert.ok(visible.includes("1901.90." + code) && visible.includes("제품 유형 근거 " + code) && visible.includes("함량 확인 " + code));
      assert.ok(!(collapsed + next).includes("1901.90." + code));
    }
    for (const code of rest) {
      assert.ok(!visible.includes("1901.90." + code));
      assert.equal((collapsed + next).split("1901.90." + code).length - 1, 1);
    }
  });
}

test("먼저 대조할 후보가 5개를 넘어도 나머지와 합쳐 5·5·1개씩 순서대로 나온다", () => {
  const rows = Array.from({ length: 11 }, (_, i) => candidate(String(10 + i), i % 2 === 0));
  const pages = [0, 1, 2].map(page => render(rows, page));
  const codes = pages.map(html => [...html.matchAll(/1901\.90\.(\d\d)/g)].map(match => match[1]));
  assert.deepEqual(codes, [["10", "12", "14", "16", "18"], ["20", "11", "13", "15", "17"], ["19"]]);
  assert.doesNotMatch(pages[0], /hs_remaining/);
  assert.match(pages[1], /나머지 후보 5개 중 4개 보기/);
  assert.doesNotMatch(pages[2], /hs_remaining/);
});

test("다른 페이지의 선택은 유지하고 지금 품목표에 없는 이전 선택만 해제할 수 있게 표시한다", () => {
  const rows = Array.from({ length: 6 }, (_, i) => candidate(String(10 + i), false));
  const selection = { notes: [{ code: rows[5].code }, { code: "19019088", name: "이전 품명", memo: "이전 메모" }], change() {} };
  const html = renderToStaticMarkup(createElement(MissingCandidates, { rows, selection }));
  assert.match(html, /현재 품목표에 없는 이전 선택 1개/);
  assert.match(html, /1901\.90\.88 검토 후보로 선택.*checked=.*이전 품명/);
  assert.doesNotMatch(html, /1901\.90\.15|이전 메모/);
  assert.equal(renderToStaticMarkup(createElement(MissingCandidates, { rows: [...rows, candidate("88", false)], selection })), "");
});

test("먼저 대조할 후보가 없거나 전부인 경우와 빈 응답", () => {
  const one = candidate("20", false);
  const all_closed = render([one]);
  assert.match(all_closed, /전체 후보 1개 보기/);
  assert.doesNotMatch(all_closed.split("<details")[0], /1901.90.20/);
  const priority = render([{ ...one, status: "우선 검토", evidence: "완제품 영문명 · Malt extract" }]);
  assert.match(priority, /먼저 대조할 후보 1개/);
  assert.match(priority, /완제품 영문명 · Malt extract/);
  assert.doesNotMatch(priority, /hs_remaining/);
  assert.match(render([]), /비교할 후보가 없어요/);
  assert.doesNotMatch(render([]), /<details/);
});

test("카드 기본 화면에는 짧은 품명·이유·조건 목록을 두고 공식 품명과 번역 전문은 한 곳에서 펼친다", () => {
  const html = render([{ ...candidate("99", true), short_name: "기타 조제 식료품", label_ko: "품명 전체 번역",
    composition_check: "원료 기반 확인\n완전 탈지 기준 중량의 40% 미만 여부\n영유아용 적합 여부" }]);
  const [visible, disclosure] = html.split('<details class="hs_source"');
  assert.match(visible, /기타 조제 식료품/);
  assert.match(visible, /<li>원료 기반 확인<\/li><li>완전 탈지 기준 중량의 40% 미만 여부<\/li><li>영유아용 적합 여부<\/li>/);
  assert.doesNotMatch(visible, /Official entry|품명 전체 번역/);
  assert.doesNotMatch(disclosure.split(">")[0], /\bopen\b/);
  assert.match(disclosure, /영문 원문.*Official entry 99.*한국어 참고 번역.*품명 전체 번역/);
});
