// node --import ./tests/ts_resolve_hook.mjs --test tests/home_fair_extension_test.mts
import assert from "node:assert/strict";
import { test } from "node:test";
import { GET } from "../src/app/api/home/fairs/route.ts";
import type { FairFeed } from "../src/features/home/food_fairs.ts";

test("주관처 조회가 끊긴 뒤 연장 공고와 인증 오류, 복구를 홈 API에 반영한다", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-05T10:00:00+09:00") });
  const previous_key = process.env.DATA_GO_KR_API_KEY;
  process.env.DATA_GO_KR_API_KEY = "mock-key";
  t.after(() => {
    if (previous_key === undefined) delete process.env.DATA_GO_KR_API_KEY;
    else process.env.DATA_GO_KR_API_KEY = previous_key;
  });
  const title = "2027 국제식품박람회 참가업체 모집";
  let mode = "initial";
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    if (url.hostname === "global.at.or.kr") {
      if (mode === "restored") return new Response('<p class="boardCount">총 0건</p>');
      if (mode !== "initial") throw new Error("aT 조회 실패");
      return new Response('<p class="boardCount">총 1건</p><a href="view.do?oclId=OM1"><strong>' + title +
        '</strong><time datetime="2027-01-05T09:00"></time><time datetime="2027-01-05T15:00"></time></a>');
    }
    if (url.hostname === "apis.data.go.kr") {
      if (mode === "denied") return new Response("SERVICE_KEY_IS_NOT_REGISTERED_ERROR mock-key", { status: 403 });
      const notice = { pblancId: "PBLN_123", pblancNm: title,
        reqstBeginEndDe: mode === "initial" ? "2027.1.5 ~ 2027.1.5" : "2027.1.5 ~ 2027.1.9" };
      const body = url.pathname.endsWith("eventService") ? { totalCount: 0 } : { totalCount: 1, items: { item: notice } };
      return Response.json({ response: { header: { resultCode: "00" }, body } });
    }
    throw new Error("모의 대상 외 출처");
  });
  const read = async (): Promise<FairFeed> => {
    const raw = await (await GET()).text();
    assert.doesNotMatch(raw, /mock-key|SERVICE_KEY_IS_NOT_REGISTERED_ERROR/);
    return JSON.parse(raw);
  };

  assert.deepEqual((await read()).notices.map((n) => n.source), ["aT"]);
  mode = "extended";
  t.mock.timers.tick(6 * 3_600_000);
  const extended = await read();
  assert.deepEqual(extended.notices.map((n) => [n.source, n.deadline]), [["기업마당", "2027-01-09"]]);
  assert.match(extended.notice_status, /aT 갱신 실패/);
  assert.doesNotMatch(extended.notice_status, /이전 공고 표시 중/);

  mode = "denied";
  t.mock.timers.tick(6 * 3_600_000);
  const denied = await read();
  assert.deepEqual(denied.notices, [{ ...extended.notices[0], stale: true }]);
  assert.match(denied.notice_status, /기업마당 공고 인증.*이전 공고 표시 중/);
  assert.match(denied.schedule_status, /기업마당 행사 인증/);

  mode = "restored";
  t.mock.timers.tick(10 * 60_000);
  const restored = await read();
  assert.deepEqual(restored.notices, extended.notices);
  assert.doesNotMatch(restored.notice_status, /기업마당|aT|이전 공고/);
  assert.doesNotMatch(restored.schedule_status, /기업마당/);
});
