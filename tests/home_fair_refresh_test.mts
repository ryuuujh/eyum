// node --import ./tests/ts_resolve_hook.mjs --test tests/home_fair_refresh_test.mts
import assert from "node:assert/strict";
import { test } from "node:test";
import { GET } from "../src/app/api/home/fairs/route.ts";
import type { FairFeed } from "../src/features/home/food_fairs.ts";

const hour = 3_600_000;
const retry = 10 * 60_000;

async function feed(): Promise<FairFeed> {
  return (await GET()).json();
}

test("일부 페이지와 상세 조회가 실패하면 정상 갱신분과 실패한 공고만 함께 보여 준다", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-14T01:00:00Z") });
  let mode = "ok";
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    calls++;
    if (url.hostname === "global.at.or.kr") {
      const times = '<time datetime="2026-12-14T09:00"></time><time datetime="2026-12-14T17:00"></time>';
      return new Response('<p class="boardCount">총 2건</p>' +
        '<a href="view.do?oclId=OM1"><strong>식품전 1</strong>' + (mode === "partial" ? "" : times) + '</a>' +
        '<a href="view.do?oclId=OM2"><strong>식품전 2</strong>' + (mode === "partial" ? "<span>마감</span>" : times) + '</a>');
    }
    if (url.hostname === "www.gep.or.kr") {
      if (mode === "empty") return Response.json({ param: { totalCnt: 0 }, result: [] });
      const page = Number(url.searchParams.get("pageNumber"));
      if (mode === "partial" && page === 2) throw new Error("목록 조회 실패");
      return Response.json({ param: { totalCnt: 2 }, result: [{
        pblancid: String(page), noticeName: "해외 식품전 " + page, ntifyPdStrDe: "20261201",
        ntifyPdEndDe: page === 1 && mode === "partial" ? "20261230" : "20261228",
      }] });
    }
    if (url.hostname === "www.smes.go.kr") {
      if (url.pathname.endsWith("/list.do")) {
        const ids = mode === "ok" ? [1, 2] : mode === "empty" ? [] : [1, 3];
        const rows = ids.map((id) => `<tr><td>1</td><td><a onclick="showPopup('','','${id}','','1','','2027','2','D')">
          전시 ${id}</a></td><td>예시 기관</td><td>일본</td><td>20261201 ~ 20261228</td><td>모집중</td></tr>`);
        return new Response('<p class="page-num">총 게시물 : ' + rows.length + ' 건</p>' +
          '<tbody id="contentsTable">' + rows.join("") + '</tbody>');
      }
      const id = url.searchParams.get("seq");
      if (mode === "partial" && id === "1") throw new Error("상세 조회 실패");
      return new Response('<th>전시품목</th><td>가공식품</td><input name="mngmNo" value="2027-123-' + id + '">');
    }
    throw new Error("나머지 출처 조회 실패");
  });
  const titles = (data: FairFeed) => data.notices.filter((n) => n.source !== "aT").map((n) => n.title).sort();
  const at = (data: FairFeed) => data.notices.filter((n) => n.source === "aT").map((n) => n.title);
  const first = await feed();
  assert.deepEqual(at(first), ["식품전 1", "식품전 2"]);
  assert.deepEqual(titles(first), ["전시 1", "전시 2", "해외 식품전 1", "해외 식품전 2"]);
  mode = "partial";
  t.mock.timers.tick(6 * hour);
  const partial = await feed();
  // 상세가 실패한 1번은 보존하고, 목록에서 실제로 빠진 2번은 되살리지 않는다.
  assert.deepEqual(titles(partial), ["전시 1", "전시 3", "해외 식품전 1", "해외 식품전 2"]);
  assert.deepEqual(at(partial), ["식품전 1"]);
  assert.deepEqual(partial.notices.filter((n) => n.stale).map((n) => n.title).sort(),
    ["식품전 1", "전시 1", "해외 식품전 2"]);
  assert.equal(partial.notices.find((item) => item.title === "해외 식품전 1")?.deadline, "2026-12-30");
  assert.match(partial.notice_status, /KOTRA .*갱신 실패.*이전 공고/);
  assert.match(partial.notice_status, /중소기업 해외전시포털 .*갱신 실패.*이전 공고/);
  const before = calls;
  t.mock.timers.tick(retry - 1);
  assert.deepEqual((await feed()).notices, partial.notices);
  assert.equal(calls, before);
  // 한국 시각 17시가 되면 상세 복구 여부와 무관하게 aT 접수 마감을 적용한다.
  t.mock.timers.tick(hour - retry + 1);
  assert.deepEqual(at(await feed()), []);
  // 부분 성공이 계속돼도 실패한 항목의 보관 기한은 마지막 정상 확인부터 24시간이다.
  t.mock.timers.tick(17 * hour - 1);
  assert.deepEqual(titles(await feed()), titles(partial));
  t.mock.timers.tick(1);
  const expired = await feed();
  assert.deepEqual(titles(expired), ["전시 3", "해외 식품전 1"]);
  assert.doesNotMatch(expired.notice_status, /이전 공고/);
  mode = "recovered";
  t.mock.timers.tick(retry);
  const restored = await feed();
  assert.deepEqual(titles(restored), titles(partial));
  assert.equal(restored.notices.some((n) => n.stale), false);
  assert.doesNotMatch(restored.notice_status, /KOTRA|중소기업 해외전시포털/);
  mode = "empty";
  t.mock.timers.tick(6 * hour);
  assert.deepEqual((await feed()).notices, []);
});
