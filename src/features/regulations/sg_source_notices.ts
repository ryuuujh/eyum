// 싱가포르 SFA 공식 출처 재확인 알림 (HOME ‘확인할 알림’ 카드가 GET /api/regulations/notices로 받아 간다).
// 규제 탭의 ‘재확인할 SFA 공식 자료’ 목록(/regulations?country=sg&recheck=예정일)도 같은 계산을 쓴다.
// - 기준: 규칙 데이터(sg_rules.ts sg_sources)의 checked_on(규제 담당자가 원문을 마지막으로 읽은 날).
// - 90일은 공식 자료를 다시 확인하는 팀 내부 주기다. 알림은 ‘다시 확인할 시점’이라는 뜻일 뿐, 법령·요건이 바뀌었다는 뜻이 아니다.
// - 자료: 같은 원문(주소에서 #뒤를 뺀 값이 같음)을 여러 규칙·절이 참조해도 자료 1건. 기준 확인일은 그중 가장 오래된 날.
// - 알림: 재확인 예정일(확인일 + 90일, 서울 날짜)이 같은 자료를 한 건으로 묶는다(PR #45 리뷰, 2026-12-08). 예정일이 다르면 별도 알림.
//   알림 ID와 감지 시각은 예정일로만 정한다. 남은 자료 수·자료명·조회 시각이 바뀌어도 같아서, HOME이 기억한 읽음·지우기가 유지된다.
//   묶음의 자료를 모두 재확인하면 그 알림은 사라지고, 새 확인일의 예정일에 새 ID로 다시 나온다.
// - 조회는 데이터를 바꾸지 않는다. DB·스케줄러 없이 저장소 데이터만으로 계산한다.
// - 확인일이 없거나 날짜 형식이 아닌 출처는 날짜를 지어내지 않고 계산에서 뺀다.
// - 응답 모양은 제품 관리 알림(TabNoticeList)과 같다. 읽음 상태는 이 탭이 저장하지 않아 항상 unread(HOME이 브라우저에 읽음을 기억).
import type { TabNotice, TabNoticeList } from "@/features/products/notice_passage";
import { sg_sources, type RuleSource } from "./sg_rules";

export const sfa_recheck_days = 90;
const hq_timezone = "Asia/Seoul"; // HOME hq_timezone과 같은 기준(‘90일째’를 본사 날짜로 센다)
const sfa_host = "sfa.gov.sg";

/** 재확인할 SFA 공식 자료 1건(같은 원문을 가리키는 출처 항목 묶음) */
export type SfaRecheckDocument = {
  name: string;             // HOME 설명과 규제 탭 목록에 같은 이름으로 보인다
  url: string;              // 원문 주소(눌렀을 때 여는 곳)
  source_ids: string[];     // 이 자료를 가리키는 규칙 데이터 출처 ID
  last_checked_on: string;  // 묶인 출처 중 가장 오래된 확인일
  due_on: string;           // last_checked_on + 90일(본사 날짜)
};
export type SgSourceNotice = TabNotice & {
  category: string;
  due_on: string;
  documents: SfaRecheckDocument[];
};
export type SgSourceNoticeList = Omit<TabNoticeList, "notices"> & { notices: SgSourceNotice[] };
type Options = { now?: Date; sources?: Record<string, RuleSource> };

export const is_date_key = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

function add_days(date_key: string, days: number) {
  const date = new Date(`${date_key}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** 본사(서울) 기준 오늘 날짜 YYYY-MM-DD */
function hq_date_key(now: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: hq_timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** 추적용으로만 붙는 주소 꼬리(같은 원문). 그 밖의 ?값은 다른 문서일 수 있어 남긴다 */
const tracking_param = (name: string) => /^(utm_|fbclid$|gclid$|mc_)/i.test(name);

/**
 * 싱가포르 식품청 웹사이트와 AskGov의 SFA 공식 답변을 같은 원문 단위로 묶는다.
 * 같은 원문인지 가리는 키: #쪽 표시·로그인 정보(user@)·추적 꼬리(utm_ 등)·www.·끝의 / 를 뺀 주소(PR #45 검토, 2026-12-08)
 */
function sfa_document_key(raw: string) {
  const url = sfa_open_url(raw);
  if (!url) return null;
  const key = new URL(url);
  key.hash = "";
  key.hostname = key.hostname.replace(/^www\./, "");
  if (key.pathname.length > 1) key.pathname = key.pathname.replace(/\/+$/, "");
  key.searchParams.sort();
  return key.toString();
}

/** SFA 사이트와 정부 AskGov의 SFA 질문 페이지에 한해 주소를 연다. */
function sfa_open_url(raw: string) {
  try {
    const url = new URL(raw.trim());
    const host = url.hostname.toLowerCase();
    const sfa_question = host === "ask.gov.sg" && /^\/sfa\/questions\/[a-z0-9]+\/?$/.test(url.pathname);
    if (url.protocol !== "https:" || (host !== sfa_host && !host.endsWith(`.${sfa_host}`) && !sfa_question)) return null;
    url.username = "";
    url.password = "";
    for (const name of [...url.searchParams.keys()]) if (tracking_param(name)) url.searchParams.delete(name);
    return url.toString();
  } catch {
    return null;
  }
}

const short_title = (title: string) => title.replace(/^싱가포르 식품청\(SFA\)\s*·\s*/, "");

/** 규칙 데이터의 SFA 공식 자료 전체(예정일 도래 여부와 무관). 같은 원문은 1건 */
export function sfa_documents(sources: Record<string, RuleSource> = sg_sources): SfaRecheckDocument[] {
  const groups = new Map<string, RuleSource[]>();
  for (const source of Object.values(sources)) {
    const key = sfa_document_key(source.url);
    if (!key || !is_date_key(source.checked_on)) continue;
    groups.set(key, [...(groups.get(key) ?? []), source]);
  }
  return [...groups.values()].map((group) => {
    const items = [...group].sort((a, b) => a.id.localeCompare(b.id));
    // 한 원문 안 일부 절만 다시 읽었으면 아직 안 읽은 절(가장 오래된 확인일)을 기준으로 남긴다
    const last_checked_on = items.map((item) => item.checked_on).sort()[0];
    const named = items.find((item) => item.document?.trim());
    return {
      name: named?.document?.trim() || short_title(items[0].title),
      url: sfa_open_url(items[0].url) ?? items[0].url,
      source_ids: items.map((item) => item.id),
      last_checked_on,
      due_on: add_days(last_checked_on, sfa_recheck_days),
    };
  });
}

const quoted = (names: string[]) => names.map((name) => `‘${name}’`).join(", ");

/** 규제 탭 안 ‘재확인할 SFA 공식 자료’ 주소(예정일별) */
export const sg_recheck_href = (due_on: string) => `/regulations?country=sg&recheck=${due_on}`;

export function list_sg_source_notices({ now = new Date(), sources = sg_sources }: Options = {}): SgSourceNoticeList {
  const today = hq_date_key(now);
  const by_due = new Map<string, SfaRecheckDocument[]>();
  for (const doc of sfa_documents(sources)) {
    if (today < doc.due_on) continue;
    by_due.set(doc.due_on, [...(by_due.get(doc.due_on) ?? []), doc]);
  }
  const notices = [...by_due].map(([due_on, group]): SgSourceNotice => {
    const documents = [...group].sort((a, b) => a.name.localeCompare(b.name, "ko") || a.url.localeCompare(b.url));
    const count = documents.length;
    return {
      // 예정일로만 정한다(건수·자료명·조회 시각과 무관) → HOME의 읽음·지우기 기억 키가 유지된다
      id: `sg_sfa_recheck:${due_on}`,
      source_tab: "식품 규제",
      kind: "sfa_source_recheck",
      category: `SFA 출처 ${count}건 재확인`,
      title: `싱가포르 SFA 공식 자료 재확인 · 예정일 ${due_on}`,
      message: `재확인 예정일 ${due_on} · 남은 자료 ${count}건: ${quoted(documents.map((doc) => doc.name))}. 공식 자료를 ${sfa_recheck_days}일마다 다시 확인하는 팀 내부 주기에 따른 안내이며, 법령·요건이 바뀌었다는 뜻은 아닙니다. 담당자가 원문을 다시 확인하면 해당 자료는 목록에서 제외됩니다.`,
      detected_at: new Date(`${due_on}T00:00:00+09:00`).toISOString(),
      state: "unread",
      link: sg_recheck_href(due_on),
      due_on,
      documents,
    };
  });
  notices.sort((a, b) => a.due_on.localeCompare(b.due_on));
  return { available: true, unresolved: notices.length, notices };
}

/**
 * 규제 탭 목록: 그 예정일에 아직 재확인할 자료(HOME 알림의 documents와 같다).
 * 모두 재확인했거나, 아직 예정일 전이거나, 날짜가 아니면 빈 목록.
 */
export function sg_recheck_documents(due_on: unknown, options: Options = {}): SfaRecheckDocument[] {
  if (!is_date_key(due_on)) return [];
  return list_sg_source_notices(options).notices.find((notice) => notice.due_on === due_on)?.documents ?? [];
}
