// node --import ./tests/ts_resolve_hook.mjs --test tests/home_fair_notices_test.mts
import assert from "node:assert/strict";
import { test } from "node:test";
import { load_at_notices, load_kotra_notices, load_sme_notices, merge_notices } from "../src/features/home/fair_notices.ts";
import { parse_notice } from "../src/features/home/fair_sources.ts";
import { active_notices } from "../src/features/home/food_fairs.ts";
import { GET } from "../src/app/api/home/fairs/route.ts";

const today = "2026-12-14";
const title = "2027 상반기 국제식품박람회 참가업체 모집공고 (종합)";
function at_page(name = title) {
  return '<p class="boardCount">총 <b>1</b>건</p><a href="view.do?oclId=OM000001">' +
    '<strong class="tit">' + name + '</strong><span class="date"><b>신청기간</b>' +
    '<time datetime="2026-12-14T09:00">2026.12.14</time> ~ <time\n datetime="2026-12-15T18:00">2026.12.15</time>' +
    '</span><span class="state">마감 임박</span></a>';
}
const kotra_notice = {
  pblancid: "00000012", noticeName: "[모집공고/연장] 2027 해외 식품전 한국관 참가기업 모집 안내",
  exhibitionName: "2027 SAMPLE FOOD", classify: "단체참가기업모집",
  ntifyPdStrDe: "20261214", ntifyPdEndDe: "20261228", opmtPdStrDe: "20270610", opmtPdEndDe: "20270612",
};
function kotra_page(row = kotra_notice, total = 1) {
  return JSON.stringify({ param: { totalCnt: total }, result: [row] });
}
function sme_page(seq: number, name: string, total = 1) {
  return '<p class="page-num left-b">[총 게시물 : <span>' + total + '</span> 건]</p>' +
    '<tbody id="contentsTable"><tr><td>1</td><td><a href="javascript:showPopup(\'layerPopup1\', \'body_contents1\',\'' +
    seq + "','','1','','2027','2','D');\">" + name + '</a></td><td>예시 주관기관</td><td>일본</td>' +
    '<td>2026/12/14 ~ <br>2026/12/28</td><td>모집중</td></tr><!-- <tr>숨긴 예시</tr> --></tbody>';
}
function sme_details(id: number, products: string) {
  return '<th>영문</th><td>SAMPLE EXPO</td><th>개최기간</th><td>2027/03/09 ~ 2027/03/12</td>' +
    '<th>모집기간</th><td>2026/12/14 ~ 2026/12/28</td><th>전시품목</th><td colspan="3">' + products + '</td>' +
    '<input type="hidden" name="mngmNo" value="2027-12345-' + id + '">';
}

test("aT는 접수 시각을 한국 시간으로 판단하고 수산·협단체·마감은 제외한다", async () => {
  const result = await load_at_notices(async (url) => {
    assert.equal(url.searchParams.get("searchOclStatus"), "ongoing");
    assert.equal(url.searchParams.get("isApply"), "Y");
    return at_page();
  });
  assert.equal(result.partial, false);
  assert.equal(result.items[0].url, "https://global.at.or.kr/expo/front/ocl/view.do?oclId=OM000001");
  assert.equal(active_notices(result.items, today, Date.parse("2026-12-13T23:59:59Z")).length, 0);
  assert.equal(active_notices(result.items, today, Date.parse("2026-12-14T00:00:00Z")).length, 1);
  assert.equal(active_notices(result.items, "2026-12-15", Date.parse("2026-12-15T09:00:00Z")).length, 0);
  for (const html of [at_page("수산식품 모집"), at_page("개별 협단체"), at_page().replace("마감 임박", "마감")]) {
    assert.deepEqual(await load_at_notices(async () => html), { items: [], partial: false });
  }
});

test("KOTRA 단체참가 두 번째 페이지의 모집 기간을 읽고 전시 기간은 쓰지 않는다", async () => {
  const pages: string[] = [];
  const result = await load_kotra_notices(async (url) => {
    const page = url.searchParams.get("pageNumber")!;
    pages.push(page);
    assert.equal(url.searchParams.get("ntifyPdStrDe"), "20261214");
    return kotra_page(page === "1" ? { ...kotra_notice, pblancid: "00000001", noticeName: "건강기능식품 전시회" } : kotra_notice, 2);
  }, today);
  assert.deepEqual(pages, ["1", "2"]);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].source, "KOTRA");
  assert.equal(result.items[0].deadline, "2026-12-28");
  assert.match(result.items[0].url, /prtpcoPblancDetail.do\?pblancId=00000012&/);
  assert.equal(active_notices(result.items, "2026-12-13").length, 0);
  assert.equal(active_notices(result.items, "2026-12-29").length, 0);
});

test("해외전시포털은 전시품목으로 복합 전시를 찾고 해외전시포털 공유 주소를 구성한다", async () => {
  const result = await load_sme_notices(async (url) => {
    assert.equal(url.hostname, "www.smes.go.kr");
    if (url.pathname.endsWith("/list.do")) {
      assert.equal(url.searchParams.get("searchPreCond"), "1");
      const page = Number(url.searchParams.get("cp"));
      return sme_page(page, ["", "K-F&amp;B", "소비재", "기술 전시"][page], 3);
    }
    assert.ok(url.pathname.endsWith("/exhibitionInfo2023Dty.do"));
    const seq = Number(url.searchParams.get("seq"));
    return sme_details(seq, ["", "기능성식품, 가공식품", "뷰티, 푸드, 관광", "기계부품"][seq]);
  });
  assert.equal(result.partial, false);
  assert.deepEqual(result.items.map((n) => n.title), ["K-F&B", "소비재"]);
  assert.match(result.items[0].summary, /SAMPLE EXPO/);
  assert.match(result.items[1].url, /popIdfromBoard=layerPopup1___body_contents1___2027-12345-2___true$/);
  assert.equal(result.items[1].deadline, "2026-12-28");
});

test("해외전시포털 상세 일부가 실패해도 다른 공고는 남기고 URL로 변조된 번호는 거부한다", async () => {
  let calls = 0;
  const batch = await load_sme_notices(async (url) => {
    if (url.pathname.endsWith("/list.do")) {
      const n = Number(url.searchParams.get("cp"));
      return sme_page(n, "식품 전시 " + n, 3).replace("'3'", "'https://example.org/'");
    }
    calls++;
    if (url.searchParams.get("seq") === "2") throw new Error();
    return sme_details(1, "가공식품");
  });
  assert.equal(calls, 2);
  assert.equal(batch.items.length, 1);
  assert.equal(batch.partial, true);
});

test("닫힌 안내 페이지와 잘못된 기간을 정상 0건과 구분한다", async () => {
  const changed = async () => "<html>점검 중</html>";
  await assert.rejects(load_at_notices(changed));
  await assert.rejects(load_sme_notices(changed));
  await assert.rejects(load_kotra_notices(async () => "{}", today));
  const batch = await load_kotra_notices(async () => kotra_page({ ...kotra_notice, ntifyPdEndDe: "20260230" }), today);
  assert.deepEqual(batch, { items: [], partial: true });
});

test("기업마당 재게시본은 주관처의 갱신된 마감일로 통합하고 별도 신청은 유지한다", async () => {
  const at = (await load_at_notices(async () => at_page())).items[0];
  const biz = parse_notice({
    pblancId: "PBLN_1", pblancNm: "2027년 상반기 국제식품박람회(종합) 참가업체 모집 공고(농식품 수출지원사업 모집)",
    reqstBeginEndDe: "2026-12-14 ~ 2026-12-20",
  })!;
  assert.ok(biz);
  const other = { ...biz, title: "2027년 상반기 국제식품박람회 개별 모집", url: biz.url + "2" };
  assert.deepEqual(merge_notices([biz, at, at, other]), [at, other]);
});

test("주관처 이전 자료가 기한을 연장한 최신 기업마당 공고를 가리지 않는다", async () => {
  const at = (await load_at_notices(async () => at_page())).items[0];
  const old = { ...at, stale: true };
  const extended = parse_notice({ pblancId: "PBLN_11", pblancNm: at.title, reqstBeginEndDe: "2026-12-14 ~ 2026-12-28" })!;
  for (const items of [[old, extended], [extended, old]]) {
    const merged = merge_notices(items);
    assert.deepEqual(merged, [extended]);
    assert.deepEqual(active_notices(merged, "2026-12-16"), [extended]);
  }
  assert.deepEqual(merge_notices([at, { ...extended, stale: true }]), [at]);
  assert.deepEqual(merge_notices([extended, at]), [at]);
  const separate = { ...old, title: "개별 부스 모집", url: old.url + "2" };
  assert.deepEqual(merge_notices([old, extended, separate]), [extended, separate]);
});

test("같은 주소의 최신 공고는 이전 자료가 뒤늦게 와도 덮어쓰지 않는다", async () => {
  const current = (await load_kotra_notices(async () => kotra_page(), today)).items[0];
  const old = { ...current, stale: true, deadline: "2026-12-14" };
  assert.deepEqual(merge_notices([current, old]), [current]);
  assert.deepEqual(merge_notices([old, current]), [current]);
});

test("홈 API는 기업마당 키가 없어도 다른 세 곳을 조회하고 실패한 출처만 재시도한다", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-14T01:00:00Z") });
  const old_key = process.env.DATA_GO_KR_API_KEY;
  delete process.env.DATA_GO_KR_API_KEY;
  t.after(() => {
    if (old_key === undefined) delete process.env.DATA_GO_KR_API_KEY;
    else process.env.DATA_GO_KR_API_KEY = old_key;
  });
  const calls: string[] = [];
  let mode = "missing";
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    calls.push(url.hostname);
    if (mode === "offline" || url.hostname === "www.gep.or.kr" && mode === "missing") throw new Error("private-key");
    if (url.hostname === "www.gep.or.kr") return new Response(kotra_page());
    if (url.hostname === "global.at.or.kr") return new Response(at_page());
    if (url.hostname === "www.smes.go.kr") return new Response(url.pathname.endsWith("list.do")
      ? sme_page(12, "소비재 전시") : sme_details(12, "푸드, 의류"));
    if (url.pathname.endsWith("/pblancBsnsService")) {
      return Response.json({ response: { header: { resultCode: "00" }, body: { totalCount: 1, items: {
        item: { pblancId: "PBLN_333", pblancNm: "국제식품박람회 비대면 홍보", reqstBeginEndDe: "상시 접수" },
      } } } });
    }
    throw new Error("private-key");
  });
  const read = async () => (await GET()).json();
  const first = await read();
  assert.equal(calls.includes("apis.data.go.kr"), false);
  assert.equal(first.notices.length, 2);
  assert.match(first.notice_status, /기업마당 인증키 미설정/);
  assert.match(first.notice_status, /KOTRA 공고 조회 실패/);
  assert.ok(first.notice_checked);
  mode = "ready";
  process.env.DATA_GO_KR_API_KEY = "private-key";
  t.mock.timers.tick(610_000);
  const next = await read();
  assert.equal(next.notice_status, "");
  assert.equal(JSON.stringify(next).includes("private-key"), false);
  assert.deepEqual(new Set(next.notices.map((n: { source: string }) => n.source)),
    new Set(["aT", "KOTRA", "중소기업 해외전시포털", "기업마당"]));
  assert.deepEqual(next.notices.map((n: { deadline: string | null }) => n.deadline),
    ["2026-12-15", "2026-12-28", "2026-12-28", null]);
  assert.equal(calls.filter((h) => h === "global.at.or.kr").length, 1);
  assert.equal(calls.filter((h) => h === "www.gep.or.kr").length, 2);
  mode = "offline";
  t.mock.timers.tick(6 * 3_600_000);
  const stale = await read();
  assert.match(stale.notice_status, /이전 공고 표시 중/);
  assert.equal(stale.notices.length, 4);
  t.mock.timers.tick(24 * 3_600_000);
  const offline = await read();
  assert.equal(offline.notices.length, 0);
  assert.equal(offline.notice_checked, null);
  assert.match(offline.notice_status, /공고 조회 실패/);
});
