// node --import ./tests/ts_resolve_hook.mjs --test tests/home_fair_deadline_test.mts
import assert from "node:assert/strict";
import { test } from "node:test";
import { GET } from "../src/app/api/home/fairs/route.ts";
import { parse_notice } from "../src/features/home/fair_sources.ts";
import { notice_window, visible_notices, type FairFeed, type FairNotice } from "../src/features/home/food_fairs.ts";

const today = "2027-01-05";
const cutoff = Date.parse(today + "T15:00:00+09:00");
const title = "2027 국제식품박람회 참가업체 모집";

test("두 출처가 정상일 때 먼저 마감한 원문 때문에 다른 출처 공고가 사라지지 않는다", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: cutoff - 1 });
  const previous_key = process.env.DATA_GO_KR_API_KEY;
  process.env.DATA_GO_KR_API_KEY = "mock-key";
  t.after(() => {
    if (previous_key === undefined) delete process.env.DATA_GO_KR_API_KEY;
    else process.env.DATA_GO_KR_API_KEY = previous_key;
  });
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    if (url.hostname === "global.at.or.kr") {
      return new Response('<p class="boardCount">총 1건</p><a href="view.do?oclId=OM1"><strong>' + title +
        '</strong><time datetime="2027-01-05T09:00"></time><time datetime="2027-01-05T15:00"></time></a>');
    }
    if (url.hostname === "apis.data.go.kr") {
      const notice = { pblancId: "PBLN_123", pblancNm: title, reqstBeginEndDe: "2027.1.5 ~ 2027.1.9" };
      const body = url.pathname.endsWith("eventService") ? { totalCount: 0 } : { totalCount: 1, items: { item: notice } };
      return Response.json({ response: { header: { resultCode: "00" }, body } });
    }
    if (url.hostname === "www.gep.or.kr") return Response.json({ result: [], param: { totalCnt: 0 } });
    if (url.hostname === "www.smes.go.kr") return new Response('<p class="page-num">[총 게시물 : <span>0</span> 건]</p>');
    throw new Error("모의 대상 외 출처");
  });
  const read = async (): Promise<FairFeed> => (await GET()).json();
  const before = await read();
  assert.equal(before.notice_status, "");
  assert.deepEqual(before.notices.map((item) => item.source), ["aT"]);

  t.mock.timers.tick(1);
  const after = await read();
  assert.equal(after.notice_status, "");
  assert.deepEqual(after.notices.map((item) => [item.source, item.deadline]), [["기업마당", "2027-01-09"]]);
  assert.match(after.notices[0].url, /PBLN_123$/);
  assert.deepEqual(before.notices[0].other_sources?.map((item) => item.url), [after.notices[0].url]);
  assert.deepEqual(after.notices[0].other_sources?.map((item) => [item.url, item.closes_at]),
    [[before.notices[0].url, cutoff]]);
  // 팝업을 열어 둔 채로 마감 시각을 지나도 다음 서버 조회와 결과가 같아야 한다.
  assert.deepEqual(visible_notices(before.notices, today), after.notices);
  t.mock.timers.tick(5 * 86_400_000);
  assert.deepEqual((await read()).notices, []);
  assert.deepEqual(visible_notices(before.notices, "2027-01-10"), []);
});

const at: FairNotice = {
  source: "aT", title, category: "참가 모집", agency: "aT", summary: "", start: today, deadline: today,
  opens_at: cutoff - 3_600_000, closes_at: cutoff, period: today, url: "https://global.at.or.kr/1",
};
const biz: FairNotice = {
  source: "기업마당", title, category: "참가 모집", agency: "기업마당", summary: "", start: today, deadline: today,
  period: today, url: "https://www.bizinfo.go.kr/1",
};

test("같은 날 한 곳만 마감 시각이 있으면 접수 전과 마감 정각에도 날짜만 있는 공고를 유지한다", () => {
  const opens = at.opens_at!;
  assert.equal(notice_window(at, today, opens - 1), "접수 전");
  assert.equal(notice_window(at, today, opens), "기간 내");
  assert.equal(notice_window(at, today, cutoff), "마감");
  for (const rows of [[at, biz], [biz, at, biz]]) {
    const early = visible_notices(rows, today, opens - 1);
    assert.deepEqual(early, [{ ...biz, other_sources: [at] }]);
    const during = visible_notices(early, today, opens);
    assert.deepEqual(during, [{ ...at, other_sources: [biz] }]);
    assert.deepEqual(visible_notices(during, today, cutoff), early);
    assert.deepEqual(visible_notices(rows, today, cutoff + 1), early);
    assert.deepEqual(visible_notices(rows, "2027-01-06", cutoff + 86_400_000), []);
  }
});

test("출처별 마감 시각이 모두 명시된 경우 늦은 쪽도 마감하면 표시를 끝낸다", () => {
  const later = parse_notice({ pblancId: "PBLN_3", pblancNm: title, reqstBeginEndDe: "2027.1.5 9:00 ~ 2027.1.5 16:00" })!;
  assert.equal(later.opens_at, Date.parse("2027-01-05T09:00:00+09:00"));
  assert.equal(later.closes_at, cutoff + 3_600_000);
  assert.deepEqual(visible_notices([at, later], today, cutoff), [{ ...later, other_sources: [at] }]);
  assert.deepEqual(visible_notices([at, later], today, later.closes_at), []);
  const earlier = { ...biz, closes_at: cutoff - 60_000 };
  assert.deepEqual(visible_notices([earlier, at], today, earlier.closes_at), [{ ...at, other_sources: [earlier] }]);
  assert.deepEqual(visible_notices([at, { ...biz, deadline: null }], today, cutoff).map((n) => n.deadline), [null]);
});

test("접수 기간에 적힌 시각을 적용하고 시작 시각과 마감 시각을 구분한다", () => {
  const read = (period: string) => parse_notice({ pblancId: "PBLN_4", pblancNm: title, reqstBeginEndDe: period });
  const ongoing = read("2027.1.5(화) 15:00부터 상시 접수")!;
  assert.equal(ongoing.opens_at, cutoff);
  assert.equal(ongoing.deadline, null);
  assert.equal(ongoing.closes_at, undefined);
  assert.equal(read("2027-01-05 15:00까지")?.closes_at, cutoff);
  assert.equal(read("20270101 ~ 20270105 15:00")?.closes_at, cutoff);
  assert.equal(read("2027.1.1 09:00 ~ 2027.1.5")?.closes_at, undefined);
  assert.equal(read("2027.1.5 16:00 ~ 2027.1.5 15:00"), null);
});

test("같은 마감, 별도 모집, 이전 자료는 서로 다른 최신 마감 정보로 안내하지 않는다", () => {
  const same = { ...biz, closes_at: cutoff };
  const separate = { ...at, source: "KOTRA" as const, url: "https://www.gep.or.kr/1", closes_at: cutoff + 60_000 };
  assert.deepEqual(visible_notices([at, same], today, cutoff - 1), [at]);
  assert.deepEqual(visible_notices([at, separate], today, cutoff - 1), [at, separate]);
  assert.deepEqual(visible_notices([{ ...at, stale: true }, biz], today, cutoff - 1), [biz]);
  assert.deepEqual(visible_notices([biz, { ...at, stale: true }], today, cutoff), [biz]);
  assert.deepEqual(visible_notices([at, biz], "2027-01-04", cutoff - 86_400_000), []);
});
