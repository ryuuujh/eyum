import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ComparisonRow } from "../src/features/regulations/hs_comparison.ts";
import { ComparisonResult, hs_comparison_error_message } from "../src/features/regulations/hs_comparison_panel.tsx";
import { MissingCandidates } from "../src/features/regulations/hs_candidate_controls.tsx";

test("HS 추천 · 403 응답 중 제품 열람이 거부된 경우에만 제품 권한을 안내한다", async () => {
  const message = (body: object) => hs_comparison_error_message(Response.json(body, { status: 403 }));
  const address = await message({ error: true, reason: "invalid_origin" });
  assert.match(address, /접속 주소/);
  assert.doesNotMatch(address, /권한/);
  const demo = await message({ error: true, reason: "access_denied" });
  assert.match(demo, /시연용/);
  assert.equal(await message({ error: "access_denied" }), demo);
  assert.match(await message({ error: true, reason: "member_required" }), /제품 열람 권한/);
  const unknown = await message({ error: true });
  assert.doesNotMatch(unknown, /권한|접속 주소|시연용/);
  assert.equal(await message({ reason: "unexpected" }), unknown);
  assert.equal(await hs_comparison_error_message(new Response("<html/>", { status: 403 })), unknown);
  assert.match(await hs_comparison_error_message(new Response(null, { status: 401 })), /로그인/);
});

const candidate = (suffix: string, first: boolean): ComparisonRow => ({
  code: "190190" + suffix, official: "Official entry " + suffix, ingredient: null, evidence: null,
  status: "추가 확인 필요", reason: "완제품 유형 확인", composition_check: "함량 확인 " + suffix,
  first_reason: first ? "제품 유형 근거 " + suffix : undefined,
});
const render = (rows: ComparisonRow[], remaining_open = false) =>
  renderToStaticMarkup(createElement(ComparisonResult, { result: { rows, unavailable: false }, remaining_open }));

for (const [country, first, rest] of [
  ["SG", ["99"], ["11", "19", "20", "31", "32", "39", "41", "49", "91"]],
  ["FR", ["91", "99"], ["11", "19", "95"]],
] as const) {
  test(country + " · 처음에는 먼저 대조할 후보만 보이고 나머지는 닫힌 목록에 한 번씩 표시", () => {
    const rows = [...first.map(code => candidate(code, true)), ...rest.map(code => candidate(code, false))];
    const html = render(rows);
    const [visible, collapsed] = html.split('<details class="hs_remaining"');
    assert.equal(html.split("최종 코드 미확정").length - 1, 1);
    assert.match(visible, new RegExp("먼저 대조할 후보 " + first.length + "개"));
    assert.doesNotMatch(collapsed.split(">")[0], /\bopen\b/);
    assert.ok(collapsed.includes("나머지 후보 " + rest.length + "개"));
    assert.equal(html.split('class="hs_card"').length - 1, rows.length, "후보 전부를 두 그룹에 한 번씩 표시");
    for (const code of first) {
      assert.ok(visible.includes("1901.90." + code) && visible.includes("제품 유형 근거 " + code) && visible.includes("함량 확인 " + code));
      assert.ok(!collapsed.includes("1901.90." + code));
    }
    for (const code of rest) {
      assert.ok(!visible.includes("1901.90." + code));
      assert.equal(collapsed.split("1901.90." + code).length - 1, 1);
    }
  });
}

test("먼저 대조할 후보 12개를 모두 보이고 나머지 11개를 한 번에 펼칠 수 있다", () => {
  const rows = Array.from({ length: 23 }, (_, i) => candidate(String(10 + i), i % 2 === 0));
  const order = ["10", "12", "14", "16", "18", "20", "22", "24", "26", "28", "30", "32",
    "11", "13", "15", "17", "19", "21", "23", "25", "27", "29", "31"];
  for (const open of [false, true]) {
    const html = render(rows, open);
    const [visible, remaining] = html.split('<details class="hs_remaining"');
    const codes = (section: string) => [...section.matchAll(/1901\.90\.(\d\d)/g)].map(match => match[1]);
    assert.match(visible, /먼저 대조할 후보 12개/);
    assert.deepEqual(codes(visible), order.slice(0, 12));
    assert.deepEqual(codes(remaining), order.slice(12));
    assert.equal(remaining.split(">")[0].includes("open="), open);
    assert.ok(remaining.includes("나머지 후보 11개 " + (open ? "접기" : "보기")));
    assert.doesNotMatch(html, /data-hs-(?:next|prev|page-size)|HS 후보 페이지/);
  }
});

test("우선 후보가 20개를 넘어도 중간에 끊거나 나머지로 보내지 않는다", () => {
  const rows = Array.from({ length: 23 }, (_, i) => candidate(String(10 + i), true));
  const html = render(rows);
  assert.match(html, /먼저 대조할 후보 23개/);
  assert.equal(html.split('class="hs_card"').length - 1, rows.length);
  assert.doesNotMatch(html, /data-hs-remaining|data-hs-(?:next|prev|page-size)/);
});

test("목록 마지막 선택은 유지하고 지금 품목표에 없는 이전 선택만 해제할 수 있게 표시한다", () => {
  const rows = Array.from({ length: 21 }, (_, i) => candidate(String(10 + i), false));
  const selection = { notes: [{ code: rows[20].code }, { code: "19019088", name: "이전 품명", memo: "이전 메모" }], change() {} };
  const html = renderToStaticMarkup(createElement(MissingCandidates, { rows, selection }));
  assert.match(html, /현재 품목표에 없는 이전 선택 1개/);
  assert.match(html, /1901\.90\.88 검토 후보로 선택.*checked=.*이전 품명/);
  assert.doesNotMatch(html, /1901\.90\.30|이전 메모/);
  assert.equal(renderToStaticMarkup(createElement(MissingCandidates, { rows: [...rows, candidate("88", false)], selection })), "");
});

test("먼저 대조할 후보가 없거나 전부인 경우와 빈 응답", () => {
  const one = candidate("20", false);
  const all_closed = render([one]);
  assert.match(all_closed, /전체 후보 1개 보기/);
  assert.doesNotMatch(all_closed.split("<details")[0], /1901.90.20/);
  const expanded = render([one], true);
  assert.match(expanded, /1901\.90\.20/);
  assert.match(expanded, /전체 후보 1개 접기/);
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
