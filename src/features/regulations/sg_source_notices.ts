// 싱가포르 SFA 공식 출처 재확인 알림 (HOME ‘확인할 알림’ 카드가 GET /api/regulations/notices로 받아 간다).
// - 기준: 규칙 데이터(sg_rules.ts sg_sources)의 checked_on(규제 담당자가 원문을 마지막으로 읽은 날).
// - 90일은 팀 내부 재확인 주기다. 알림은 ‘공식 자료를 다시 확인할 시점’이라는 뜻일 뿐, 법령·요건이 바뀌었다는 뜻이 아니다.
// - 같은 공식 자료(주소에서 #뒤를 뺀 값이 같음)를 여러 출처 항목·규칙이 참조해도 한 건으로 묶는다.
// - 알림 ID와 감지 시각은 ‘자료 + 마지막 확인일’로만 정한다. 조회 시각과 무관해 오늘·내일 조회해도 같고,
//   checked_on을 갱신하면 기존 건은 목록에서 빠지고 새 확인일로부터 다시 90일을 센다.
// - 조회는 데이터를 바꾸지 않는다. DB·스케줄러 없이 저장소 데이터만으로 계산한다.
// - 확인일이 없거나 날짜 형식이 아닌 출처는 날짜를 지어내지 않고 알림 계산에서 뺀다.
// - 응답 모양은 제품 관리 알림(TabNoticeList)과 같다. 읽음 상태는 이 탭이 저장하지 않아 항상 unread(HOME이 브라우저에 읽음을 기억).
import { createHash } from "node:crypto";
import type { TabNotice, TabNoticeList } from "@/features/products/notice_passage";
import { sg_sources, type RuleSource } from "./sg_rules";

export const sfa_recheck_days = 90;
const hq_timezone = "Asia/Seoul"; // HOME hq_timezone과 같은 기준(‘90일째’를 본사 날짜로 센다)
const sfa_host = "sfa.gov.sg";

export type SgSourceNotice = TabNotice & {
  category: string;
  url: string;              // 다시 확인할 공식 자료 주소(#쪽 표시 제외)
  source_ids: string[];     // 이 자료를 가리키는 규칙 데이터 출처 ID
  last_checked_on: string;  // 묶인 출처 중 가장 오래된 확인일
  due_on: string;           // last_checked_on + 90일(본사 날짜)
};
export type SgSourceNoticeList = Omit<TabNoticeList, "notices"> & { notices: SgSourceNotice[] };

const is_date = (value: unknown): value is string => {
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

/** 싱가포르 식품청(sfa.gov.sg 및 하위 도메인) 공식 자료만. 다른 기관·국가 출처는 빼고 #쪽 표시는 지운다 */
function sfa_document_url(raw: string) {
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || (host !== sfa_host && !host.endsWith(`.${sfa_host}`))) return null;
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

const short_title = (title: string) => title.replace(/^싱가포르 식품청\(SFA\)\s*·\s*/, "");

export function list_sg_source_notices({ now = new Date(), sources = sg_sources }: { now?: Date; sources?: Record<string, RuleSource> } = {}): SgSourceNoticeList {
  const today = hq_date_key(now);
  const documents = new Map<string, RuleSource[]>();
  for (const source of Object.values(sources)) {
    const url = sfa_document_url(source.url);
    if (!url || !is_date(source.checked_on)) continue;
    documents.set(url, [...(documents.get(url) ?? []), source]);
  }

  const notices: SgSourceNotice[] = [];
  for (const [url, group] of documents) {
    const items = [...group].sort((a, b) => a.id.localeCompare(b.id));
    // 한 자료 안 일부 절만 다시 읽었으면 아직 안 읽은 절(가장 오래된 확인일)을 기준으로 남긴다
    const last_checked_on = items.map((item) => item.checked_on).sort()[0];
    const due_on = add_days(last_checked_on, sfa_recheck_days);
    if (today < due_on) continue;
    const doc_key = createHash("sha256").update(url).digest("hex").slice(0, 12);
    const names = [...new Set(items.map((item) => short_title(item.title)))];
    notices.push({
      id: `sg_sfa_recheck:${doc_key}:${last_checked_on}`,
      source_tab: "식품 규제",
      kind: "sfa_source_recheck",
      category: "SFA 출처 재확인",
      title: `싱가포르 SFA 출처 재확인 · ${names.join(" / ")}`,
      message: `${last_checked_on}에 마지막으로 확인한 SFA 공식 자료입니다. 팀 재확인 주기(${sfa_recheck_days}일)가 되어 공식 자료를 다시 확인할 시점입니다. 법령·요건이 바뀌었다는 뜻은 아닙니다. 원문을 대조한 뒤 규칙 데이터의 확인일을 갱신하면 이 알림은 사라집니다.`,
      detected_at: new Date(`${due_on}T00:00:00+09:00`).toISOString(),
      state: "unread",
      link: "/regulations?country=sg",
      url,
      source_ids: items.map((item) => item.id),
      last_checked_on,
      due_on,
    });
  }
  notices.sort((a, b) => a.detected_at.localeCompare(b.detected_at) || a.id.localeCompare(b.id));
  return { available: true, unresolved: notices.length, notices };
}
