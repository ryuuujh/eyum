// node --import ./tests/ts_resolve_hook.mjs --test tests/home_fairs_test.mts
import assert from "node:assert/strict";
import { test } from "node:test";
import { active_fairs, active_notices, fair_day, fair_id, fair_period, is_fair_soon } from "../src/features/home/food_fairs.ts";
import { today_key } from "../src/features/home/home_time.ts";
import { cached_source, merge_fairs } from "../src/features/home/food_fairs_server.ts";
import { dates, find_plans, notice_url, organizer_period, parse_event, parse_notice, parse_plan, plan_download } from "../src/features/home/fair_sources.ts";
import { GET } from "../src/app/api/home/fairs/route.ts";

const plan_url = notice_url("PBLN_12345678");
const plan = [
  "국제식품박람회 참가 계획 개최기간",
  "1 SAMPLE FOOD 유럽 프랑스 파리/ 2 8~10",
  "2 GULF TEST 중동 두바이UAE/ 3 3~4",
  "3 ASIA FAIR미정 아세안 필리핀 마닐라/ 7 29~8.1",
  "4 NO DATE 아세안 태국 방콕/ 8 미정",
  "5 INVALID 유럽 독일 쾰른/ 2 29~31",
].join("\n");
const notice = {
  pblancId: "PBLN_000000000000001", pblancNm: "국제식품박람회 한국관 참가업체 모집",
  bsnsSumryCn: "<p>국내 가공식품&nbsp;수출업체</p>", reqstBeginEndDe: "2026-12-01 ~ 2026-12-14",
};
const event = {
  eventInfoId: "EVEN_000000000000001", eventInfoTyNm: "전시/박람회", areaNm: "해외",
  nttNm: "일본 국제식품박람회", rceptPd: "20261001 ~ 20261101", eventBeginEndDe: "20270309 ~ 20270312",
};

test("한국 자정을 넘기면 D-day가 바뀌고 마지막 날을 지나면 사라진다", () => {
  const start = "2027-02-08";
  assert.equal(fair_day(today_key(new Date("2027-02-07T14:59:59Z")), start), "D-1");
  assert.equal(fair_day(today_key(new Date("2027-02-07T15:00:00Z")), start), "D-Day");
  assert.equal(fair_day("2027-02-09", start), "진행 중");
  const list = parse_plan([plan], 2027, plan_url);
  assert.equal(active_fairs([...list].reverse(), "2027-02-10")[0].name, "SAMPLE FOOD");
  assert.equal(active_fairs(list, "2027-02-11")[0].code, "AE");
  assert.equal(fair_period("2027-07-29", "2027-08-01"), "07/29 ~ 08/01");
});

test("박람회 개막과 공고 마감은 한국 날짜 기준 D-7부터 D-Day까지 강조한다", () => {
  const date = "2027-01-01";
  assert.equal(is_fair_soon(today_key(new Date("2026-12-24T14:59:59Z")), date), false);
  assert.equal(is_fair_soon(today_key(new Date("2026-12-24T15:00:00Z")), date), true);
  assert.equal(is_fair_soon("2026-12-31", date), true);
  assert.equal(is_fair_soon(date, date), true);
  assert.equal(is_fair_soon("2027-01-02", date), false);
});

test("연도별 농식품 종합 계획만 찾고 기업마당 본문 PDF 외부 주소는 거부", () => {
  const html = ["2027년 상반기 국제식품박람회(종합) 수산식품 참가업체 모집", "2027년 상반기 국제식품박람회(종합) 참가업체 모집 공고", "2025년 국제식품박람회(종합) 참가업체 모집"]
    .map((name, i) => '<a href="/?pblancId=PBLN_' + i + '">' + name + '</a>').join("");
  assert.deepEqual([...find_plans(html, 2026)], [[2027, "PBLN_1"]]);
  const link = 'href="/cmm/fms/fileDown.do?id=1&amp;fileSn=0" title="국제식품박람회 모집공고.pdf 다운로드"';
  assert.equal(plan_download(link).href, "https://www.bizinfo.go.kr/cmm/fms/fileDown.do?id=1&fileSn=0");
  assert.throws(() => plan_download(link.replace('href="/', 'href="https://example.com/')));
});

test("연간 표에서 미정 날짜와 잘못된 날짜를 제외하고 월 경계와 참가 미정을 구별한다", () => {
  const rows = parse_plan([plan], 2027, plan_url);
  assert.deepEqual(rows.map((item) => item.code), ["FR", "AE", "PH"]);
  assert.equal(rows[1].city, "두바이");
  assert.equal(rows[2].end, "2027-08-01");
  assert.equal(rows[2].tentative, true);
  assert.throws(() => parse_plan(["접수 기간 3 1~2"], 2027, plan_url));
});

test("행사 접수 기간 대신 행사 기간을 읽고 국내·설명회·잘못된 행사를 뺀다", () => {
  const sample = parse_event(event)!;
  assert.equal(sample.start, "2027-03-09");
  assert.equal(sample.end, "2027-03-12");
  for (const fields of [{ areaNm: "서울" }, { nttNm: "일본 국제식품박람회 설명회" }, { eventBeginEndDe: "20270301 ~ 20270201" }]) {
    assert.equal(parse_event({ ...event, ...fields }), null);
  }
  assert.equal(merge_fairs([sample], [sample]).filter((item) => item.name === sample.name).length, 1);
  assert.equal(parse_event({ ...event, areaNm: "인도네시아", nttNm: "국제식품박람회" })?.code, "ID");
});

test("같은 해 같은 이름이라도 도시나 개최 기간이 다르면 각각 남긴다", () => {
  const paris = parse_plan([plan], 2027, plan_url)[0];
  const lyon = { ...paris, city: "리옹" };
  const autumn = { ...paris, start: "2027-09-08", end: "2027-09-10" };
  const longer = { ...paris, end: "2027-02-11" };
  assert.deepEqual(merge_fairs([paris, lyon, autumn, longer, paris]), [paris, lyon, autumn, longer]);
  assert.equal(new Set([paris, lyon, autumn, longer].map(fair_id)).size, 4);
});

test("행사정보에 적힌 도시와 이름의 회차를 보존하고 공백만 다른 중복은 합친다", () => {
  const first = parse_event({ ...event, areaNm: "일본(도쿄)", nttNm: "제1회 국제식품박람회" })!;
  const other = parse_event({ ...event, areaNm: "해외 일본 오사카", nttNm: first.name })!;
  const next = { ...first, name: "제2회 국제식품박람회" };
  assert.equal(first.city, "도쿄");
  assert.equal(other.city, "오사카");
  assert.equal(fair_id(first), fair_id({ ...first, name: "제 1 회 국제 식품 박람회" }));
  assert.deepEqual(merge_fairs([first, other, next]), [first, other, next]);
});

test("주최사 현지 날짜를 읽고 잘못된 기간은 거절한다", () => {
  assert.deepEqual(organizer_period("istanbul", "<b>15 - 18 December 2026 • IFM</b>"), { start: "2026-12-15", end: "2026-12-18" });
  const show = '"showInfo":{"startDate":"2027-03-24T00:30:00+02:00","endDate":"2027-03-25T18:00:00+02:00"}';
  assert.deepEqual(organizer_period("paris", show.replaceAll('"', "\\x22").replaceAll("-", "\\u002D")), { start: "2027-03-24", end: "2027-03-25" });
  assert.throws(() => organizer_period("istanbul", "31 - 32 December 2026 • IFM"));
  assert.throws(() => organizer_period("paris", "행사 준비 중"));
});

test("주최사와 연간계획에 중복된 행사는 한 번만, 다른 연도 행사는 각각 표시한다", () => {
  const sample = parse_plan([plan], 2027, plan_url)[0];
  const original = { ...sample, code: "TR", name: "WORLD FOOD ISTANBUL" };
  const official = { ...original, name: "월드푸드 이스탄불", source: "박람회 주최사" as const };
  const later = { ...official, start: "2028-02-09", end: "2028-02-12" };
  assert.deepEqual(merge_fairs([original], [official, later]), [official, later]);
  assert.deepEqual(merge_fairs([official], [original]), [official]);
});

test("같은 회차의 개막일과 종료일이 변경되면 입력 순서와 무관하게 주최사 날짜를 따른다", () => {
  const sample = parse_plan([plan], 2027, plan_url)[0];
  const original = { ...sample, name: "SNACK SHOW PARIS", start: "2027-03-22", end: "2027-03-23" };
  const event_row = { ...original, source: "기업마당 행사정보" as const, end: "2027-03-24" };
  const official = { ...original, source: "박람회 주최사" as const, name: "파리 스낵쇼",
    start: "2027-03-24", end: "2027-03-25", url: "https://example.org/official" };
  assert.deepEqual(merge_fairs([original, event_row], [official]), [official]);
  assert.deepEqual(merge_fairs([official], [event_row, original]), [official]);
  const postponed = { ...official, start: "2027-06-24", end: "2027-06-25" };
  assert.deepEqual(merge_fairs([original], [postponed]), [postponed]);
  const other_city = { ...original, city: "리옹" };
  const other_year = { ...original, start: "2028-03-22", end: "2028-03-23" };
  const other_round = { ...original, name: "제2회 파리 스낵쇼" };
  const others = [other_city, other_year, other_round];
  assert.deepEqual(merge_fairs([official], [original, ...others]), [official, ...others]);
});

test("한 도시에서 반복 개최하는 행사는 주최사가 정정한 회차만 변경한다", () => {
  const spring = parse_plan([plan], 2027, plan_url)[0];
  const autumn = { ...spring, start: "2027-09-08", end: "2027-09-10" };
  const official = { ...spring, source: "박람회 주최사" as const, start: "2027-02-09", end: "2027-02-11" };
  assert.deepEqual(merge_fairs([official], [spring, autumn]), [official, autumn]);
  assert.deepEqual(merge_fairs([official], [official, autumn]), [official, autumn]);
  assert.deepEqual(merge_fairs([spring, autumn]), [spring, autumn]);
  const close = { ...spring, start: "2027-02-14", end: "2027-02-16" };
  assert.deepEqual(merge_fairs([spring, close], [official]), [spring, close, official]);
});

test("마감 당일에는 공고를 남기고 이후 상시 홍보 지원만 표시한다", () => {
  const booth = parse_notice(notice)!;
  const ad = parse_notice({ ...notice, pblancNm: "해외 K-푸드 전시ㆍ홍보 사업 모집", reqstBeginEndDe: "상시 접수" })!;
  assert.equal(booth.category, "참가 모집");
  assert.equal(booth.summary, "국내 가공식품 수출업체");
  assert.equal(ad.category, "홍보 지원");
  assert.deepEqual(active_notices([ad, booth], "2026-12-14"), [booth, ad]);
  assert.deepEqual(active_notices([ad, booth], "2026-12-15"), [ad]);
  for (const title of ["[부산] 국제식품박람회", "[경기] 성남시 국제식품박람회", "서울국제식품박람회", "국제 수산식품 박람회", "해외 건강기능식품 전시회", "농기계 국제박람회", "해외 식품박람회 운영기관 모집"]) {
    assert.equal(parse_notice({ ...notice, pblancNm: title }), null, title);
  }
});

test("시작일만 있는 상시 접수는 그날부터 표시하고 다음 날에도 마감하지 않는다", () => {
  for (const period of ["2026-12-14부터 상시 접수", "20261214 ~ 예산 소진 시까지", "2026.12.14 ~ 수시 모집"]) {
    const item = parse_notice({ ...notice, reqstBeginEndDe: period })!;
    assert.equal(item.start, "2026-12-14", period);
    assert.equal(item.deadline, null, period);
    assert.deepEqual(active_notices([item], "2026-12-13"), []);
    assert.deepEqual(active_notices([item], "2026-12-14"), [item]);
    assert.deepEqual(active_notices([item], "2026-12-15"), [item]);
  }
});

test("마감일만 명시한 공고와 종료일이 있는 상시 접수는 기한을 지킨다", () => {
  for (const period of ["~ 2026-12-14", "상시 접수 (2026.12.14까지)", "20261214 마감", "2026-12-01 ~ 2026-12-14 상시"]) {
    const item = parse_notice({ ...notice, reqstBeginEndDe: period })!;
    assert.equal(item.deadline, "2026-12-14", period);
    assert.deepEqual(active_notices([item], "2026-12-14"), [item]);
    assert.deepEqual(active_notices([item], "2026-12-15"), []);
  }
  assert.equal(parse_notice({ ...notice, reqstBeginEndDe: "2026-02-30부터 상시 접수" }), null);
});

test("한 자리 월·일의 접수 기간은 시작일 전에는 숨기고 마감일 당일까지 표시한다", () => {
  for (const period of ["2027.1.5 ~ 2027.1.9", "2027. 1. 5. ~ 2027. 1. 9.", "2027/1/5 ~ 2027-01-09", "2027-1-05 ~ 20270109"]) {
    const item = parse_notice({ ...notice, reqstBeginEndDe: period })!;
    assert.equal(item?.start, "2027-01-05", period);
    assert.equal(item.deadline, "2027-01-09");
    for (const day of ["2027-01-04", "2027-01-10"]) assert.deepEqual(active_notices([item], day), []);
    for (const day of ["2027-01-05", "2027-01-09"]) assert.deepEqual(active_notices([item], day), [item]);
  }
});

test("한 자리 날짜로 시작한 상시 접수와 기한만 있는 공고를 구분하고 잘못된 달력 날짜는 거른다", () => {
  const open = parse_notice({ ...notice, reqstBeginEndDe: "2027.1.5부터 상시 접수" })!;
  assert.equal(open.start, "2027-01-05");
  assert.equal(open.deadline, null);
  assert.deepEqual(active_notices([open], "2027-01-04"), []);
  assert.deepEqual(active_notices([open], "2027-01-06"), [open]);
  assert.equal(parse_notice({ ...notice, reqstBeginEndDe: "2027.1.5까지" })?.deadline, "2027-01-05");
  assert.equal(parse_notice({ ...notice, reqstBeginEndDe: "2027.2.29부터 상시 접수" }), null);
  assert.equal(parse_notice({ ...notice, reqstBeginEndDe: "2027.2.1 ~ 2027.1.29" }), null);
  assert.deepEqual(dates("2028.2.29 2027.4.31 20270105 202715 2027015"), ["2028-02-29", null, "2027-01-05"]);
});

test("동시 조회는 합치고 갱신 실패 시 한시적으로 마지막 결과를 표시한다", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  let calls = 0;
  const read = cached_source(async () => {
    if (++calls > 1) throw new Error();
    return "ok";
  }, 3_600_000);
  const first = await Promise.all([read(), read()]);
  assert.equal(calls, 1);
  assert.equal(first[0].stale, false);
  t.mock.timers.tick(3_600_001);
  assert.deepEqual(await read(), { ...first[0], stale: true });
  assert.equal((await read()).data, "ok");
  assert.equal(calls, 2);
  t.mock.timers.tick(12_000_000);
  assert.equal((await read()).data, null);
});

test("공고 네 곳이 정상 0건인 경우와 일정 실패를 구별하고 공개 응답에 인증정보를 넣지 않는다", async (t) => {
  const before = process.env.DATA_GO_KR_API_KEY;
  const key = "sample-test-token";
  process.env.DATA_GO_KR_API_KEY = key;
  t.after(() => {
    if (before === undefined) delete process.env.DATA_GO_KR_API_KEY;
    else process.env.DATA_GO_KR_API_KEY = before;
  });
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    if (url.pathname.endsWith("/pblancBsnsService")) {
      return Response.json({ response: { header: { resultCode: "00" }, body: { totalCount: 0 } } });
    }
    if (url.hostname === "global.at.or.kr") return new Response('<p class="boardCount">총 <b>0</b>건</p>');
    if (url.hostname === "www.smes.go.kr") return new Response('<p class="page-num">[총 게시물 : <span>0</span> 건]</p>');
    if (url.hostname === "www.gep.or.kr") return Response.json({ result: [], param: { totalCnt: 0 } });
    throw new Error(key);
  });
  const res = await GET();
  const raw = await res.text();
  assert.ok(!raw.includes(key));
  const data = JSON.parse(raw);
  assert.equal(data.notices.length, 0);
  assert.equal(data.notice_status, "");
  assert.ok(data.notice_checked);
  assert.match(data.schedule_status, /조회 실패/);
});
