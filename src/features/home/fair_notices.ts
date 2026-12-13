import "server-only";
import { dates, food, plain, specialized } from "./fair_sources";
import type { FairNotice } from "./food_fairs";

const at_path = "https://global.at.or.kr/expo/front/ocl/";
const sme_path = "https://www.smes.go.kr/sme-expo/site/main/business/";
const kotra_path = "https://www.gep.or.kr/gept/ovrss/prtcp/rcritPblanc/";

type ReadText = (url: URL) => Promise<string>;
export type NoticeBatch = { items: FairNotice[]; partial: boolean };
type Page<T> = { total: number; rows: T[] };

// 필터 적용 전의 행 수로 다음 페이지를 판단한다. 목록 양식 변경을 정상 0건으로 처리하지 않는다.
async function collect_pages<T>(read: (page: number) => Promise<Page<T>>) {
  const rows: T[] = [];
  for (let page = 1; page <= 10; page++) {
    try {
      const batch = await read(page);
      if (!Number.isSafeInteger(batch.total) || batch.total < 0 || (!batch.rows.length && batch.total)) {
        throw new Error("모집 목록 형식 오류");
      }
      rows.push(...batch.rows);
      if (rows.length >= batch.total) return { rows, partial: rows.length !== batch.total };
    } catch (error) {
      if (page === 1) throw error;
      break;
    }
  }
  return { rows, partial: true };
}

function period_of(text: string) {
  const [start, deadline] = dates(text);
  if (!start || !deadline || start > deadline) throw new Error("모집 기간 확인 필요");
  return { start, deadline, period: start + " ~ " + deadline };
}

function clean_html(html: string) {
  return html.replace(/<!--[\s\S]*?-->/g, "");
}

function parse_at(row: string): FairNotice | null {
  const id = row.match(/view\.do\?oclId=(OM\d+)["']/i)?.[1];
  const title = plain(row.match(/<strong\b[^>]*>([\s\S]*?)<\/strong>/i)?.[1]);
  if (!id || !title) throw new Error("aT 모집 내용 누락");
  if (/>\s*마감\s*<|class=["']state fin/.test(row) || /취소|협단체|수산물|임산물/.test(plain(row)) || specialized.test(title)) return null;
  const times = [...row.matchAll(/<time\b[^>]*datetime=["'](\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})[^"']*["']/gi)];
  const range = period_of(times.map(([, day]) => day).join(" ~ "));
  const [opens_at, closes_at] = times.map(([, day, time]) => Date.parse(day + "T" + time + ":00+09:00"));
  if (!Number.isFinite(opens_at) || !Number.isFinite(closes_at) || opens_at >= closes_at) throw new Error("aT 접수 시각 오류");
  const kind = /종합/.test(title) ? "종합박람회 한국관" : "국제식품박람회";
  return {
    source: "aT", title, category: "참가 모집", agency: "한국농수산식품유통공사",
    ...range, opens_at, closes_at, url: at_path + "view.do?oclId=" + id,
    summary: kind + " 참가업체 모집 · " + range.deadline + " " + times[1][2] + " 마감(한국 시각)",
  };
}

export async function load_at_notices(read: ReadText): Promise<NoticeBatch> {
  const result = await collect_pages(async (page) => {
    const url = new URL(at_path + "list.do?isApply=Y&searchOclStatus=ongoing&pageIndex=" + page);
    const html = clean_html(await read(url));
    const count = plain(html.match(/<p class="boardCount">([\s\S]*?)<\/p>/i)?.[1]);
    const total = Number(count.match(/총\s*([\d,]+)\s*건/)?.[1]?.replaceAll(",", ""));
    const rows = html.match(/<a\b[^>]*href=["'][^"']*view\.do\?oclId=[^>]+>[\s\S]*?<\/a>/gi) ?? [];
    return { total, rows };
  });
  const items: FairNotice[] = [];
  for (const row of result.rows) {
    try {
      const notice = parse_at(row);
      if (notice) items.push(notice);
    } catch { result.partial = true; }
  }
  return { items, partial: result.partial };
}

// KOTRA 단체참가 게시판은 ntifyPd(모집)와 opmtPd(개최)를 따로 제공한다.
export async function load_kotra_notices(read: ReadText, today: string): Promise<NoticeBatch> {
  const result = await collect_pages<Record<string, unknown>>(async (page) => {
    const url = new URL(kotra_path + "prtpcoAplyStpltSelect.do");
    url.searchParams.set("ntifyPdStrDe", today.replaceAll("-", ""));
    url.searchParams.set("ntifyPdEndDe", String(Number(today.slice(0, 4)) + 1) + "1231");
    url.searchParams.set("pageNumber", String(page));
    const data = JSON.parse(await read(url));
    if (!Array.isArray(data?.result) || !/^\d+$/.test(String(data.param?.totalCnt))) throw new Error("KOTRA 응답 오류");
    return { total: Number(data.param.totalCnt), rows: data.result };
  });
  const items: FairNotice[] = [];
  for (const row of result.rows) {
    try {
      const id = plain(row?.pblancid);
      const title = plain(row?.noticeName).replace(/^\[모집공고[^\]]*\]\s*/, "");
      const exhibition = plain(row?.exhibitionName);
      if (!/^\d+$/.test(id) || !title) throw new Error("KOTRA 공고 누락");
      const topic = title + " " + exhibition;
      if (!food.test(topic) || specialized.test(topic) || /취소|선정결과|대행사|설명회/.test(title)) continue;
      items.push({
        source: "KOTRA", title, category: "참가 모집", agency: "KOTRA",
        ...period_of(plain(row.ntifyPdStrDe) + " ~ " + plain(row.ntifyPdEndDe)),
        summary: [plain(row.classify), exhibition].filter(Boolean).join(" · ") || title,
        url: kotra_path + "prtpcoPblancDetail.do?pblancId=" + id + "&nowMenuNo=79&upperMenuNo=79",
      });
    } catch { result.partial = true; }
  }
  return { items, partial: result.partial };
}

const sme_list = sme_path + "user/exhibition/list.do";

function sme_listing(row: string) {
  const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
  const title = plain(cells[1]?.match(/<a\b[^>]*>([\s\S]*?)<\/a>/i)?.[1]);
  const agency = plain(cells[2]);
  if (!title || !agency || !plain(cells[5])) throw new Error("해외전시포털 목록 형식 오류");
  if (!/모집\s*중/.test(plain(cells[5])) || specialized.test(title) || /취소|대행사/.test(title)) return null;
  const range = period_of(plain(cells[4]));
  // 사이트의 showPopup 호출을 실행하지 않고 숫자와 문서 유형만 추출한다.
  const args = cells[1].match(/showPopup\(([^)]*)\)/)?.[1];
  const fields = [...(args ?? "").matchAll(/'([^']*)'/g)].map((m) => m[1]);
  const [, , seq, bizno, biz_time, biz_dvsn, year, type, doc] = fields;
  if (fields.length !== 9 || ![seq, biz_time, type].every((v) => /^\d+$/.test(v)) ||
      !/^20\d\d$/.test(year) || !/^[\d-]*$/.test(bizno) || !/^\d*$/.test(biz_dvsn)) {
    throw new Error("해외전시포털 공고 번호 오류");
  }
  const path = doc === "D" ? "exhibitionInfo2023Dty.do" : "exhibitionInfo.do";
  const url = new URL(sme_path + "popup/" + path);
  url.search = new URLSearchParams({ seq, bizno, bizTime: biz_time, bizDvsn: biz_dvsn, bizYear: year, dsplayTy: type }).toString();
  return { title, agency, range, url };
}

function detail_cell(html: string, label: string) {
  for (const [, name, value] of html.matchAll(/<th\b[^>]*>([^<]+)<\/th>\s*<td\b[^>]*>([\s\S]*?)<\/td>/gi)) {
    if (name.replace(/\s/g, "") === label) return plain(value);
  }
  return "";
}

async function sme_notice(row: string, read: ReadText): Promise<FairNotice | null> {
  const listing = sme_listing(row);
  if (!listing) return null;
  const { title, agency, range } = listing;
  const html = clean_html(await read(listing.url));
  const products = detail_cell(html, "전시품목");
  const name = detail_cell(html, "영문");
  const id = html.match(/<input\b[^>]*name=["']mngmNo["'][^>]*value=["'](\d{4}-\d+-\d+)["']/i)?.[1];
  if (!products || !id) throw new Error("해외전시포털 전시품목 또는 원문 누락");
  // 여러 품목 중 가공식품이 있으면 기능성식품 등이 함께 나열돼도 포함한다.
  const relevant = products.split(/[,·ㆍ/、]/).some((item) => food.test(item) && !specialized.test(item));
  if (!relevant && (!food.test(title + " " + name) || specialized.test(products))) return null;
  const period = detail_cell(html, "모집기간");
  return {
    source: "중소기업 해외전시포털", title, agency, category: "참가 모집",
    ...(period ? period_of(period) : range),
    summary: [name, "전시품목 " + products].filter(Boolean).join(" · ").slice(0, 360),
    // 포털 공유 링크는 목록에서 해당 공고 상세와 신청 버튼을 함께 연다.
    url: sme_list + "?popIdfromBoard=layerPopup1___body_contents1___" + id + "___true",
  };
}

export async function load_sme_notices(read: ReadText): Promise<NoticeBatch> {
  const result = await collect_pages(async (page) => {
    const html = clean_html(await read(new URL(sme_list + "?searchPreCond=1&cp=" + page)));
    const count = plain(html.match(/<p\b[^>]*class="page-num[^"]*"[^>]*>([\s\S]*?)<\/p>/i)?.[1]);
    const total = Number(count.match(/총\s*게시물\s*:\s*([\d,]+)\s*건/)?.[1]?.replaceAll(",", ""));
    const body = html.match(/<tbody\b[^>]*id="contentsTable"[^>]*>([\s\S]*?)<\/tbody>/i)?.[1];
    const rows = body?.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) ?? [];
    return { total, rows: total === 0 ? [] : rows };
  });
  const items: FairNotice[] = [];
  // 다른 공고를 막지 않도록 상세 조회 실패를 개별 처리하고 병렬 요청을 제한한다.
  for (let i = 0; i < result.rows.length; i += 3) {
    const batch = await Promise.allSettled(result.rows.slice(i, i + 3).map((row) => sme_notice(row, read)));
    for (const entry of batch) {
      if (entry.status === "rejected") result.partial = true;
      else if (entry.value) items.push(entry.value);
    }
  }
  return { items, partial: result.partial };
}

function notice_name(title: string) {
  return title.toLowerCase().replace(/^\[모집공고[^\]]*\]/, "").replace(/(20\d\d)년/g, "$1")
    .replace(/\(농식품 수출지원사업 모집\)/g, "").replace(/[^a-z0-9가-힣]/g, "")
    .replace(/(?:참가|참여)?(?:업체|기업|사)?모집(?:공고|안내)?/g, "");
}

// 같은 박람회에 서로 다른 신청 창구가 있을 수 있다. 전시명만으로 합치지 않는다.
export function merge_notices(notices: FairNotice[]) {
  const unique = [...new Map(notices.map((item) => [item.url, item])).values()];
  const originals = unique.filter((item) => item.source !== "기업마당");
  return unique.filter((item) => item.source !== "기업마당" || !originals.some((other) =>
    item.category === other.category && notice_name(item.title) === notice_name(other.title) &&
    (item.deadline === other.deadline || (item.start && item.start === other.start))));
}
