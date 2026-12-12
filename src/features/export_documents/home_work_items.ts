// HOME '이어서 할 작업'에 CI/PL 초안을 알려 주는 함수 (Claude, 12/07 · HOME 담당 주상준 요청)
// HOME은 읽기만 한다. 초안은 이 탭의 브라우저 저장소에서 CI/PL 화면과 같은 기준(raw_drafts·parse_draft)으로 읽어 WorkItem으로 바꾼다.
// 상태: 임시 저장(temp·예전 초안) → in_progress, 저장(확인 담당자 입력, saved) → completed. HOME에는 in_progress만 보인다.
// resume_url로 들어오면 CI/PL 화면이 그 초안을 불러온다 (?draft=<id>, cipl_screen.tsx).
// 로그인한 사람의 초안만 돌려준다 (owner = draft_owner(profile?.email), CI/PL 초안 목록과 같은 기준, #39 3차 리뷰).
// 초안 하나가 깨져 있어도(형식이 다른 값·빈 칸) 그 한 건만 빼고 나머지는 돌려준다. 이 함수는 오류를 던지지 않는다
// (오류가 나면 HOME에서 C/I·P/L 작업이 통째로 빠져 보이므로, 12/07 HOME 담당 요청). CI/PL 화면에서 열 수 없는 초안은 HOME에도 띄우지 않는다.
// 저장소는 읽기만 하고 고치지 않는다.
// 2026-12-10 저장 권한 공지: 임시 저장은 계정 DB(export_document_drafts, 본인 행만)에 둔다. Supabase 연결 설정이 있으면 HOME 공급자에
// refresh: refresh_incomplete_work 를 함께 넣는다 → 로그인 계정의 임시 저장만 받아 list_incomplete_work가 돌려준다(로그아웃이면 빈 목록).
// 연결 설정이 없는 개발 환경은 예전처럼 이 브라우저 저장소에서 읽는다. 저장한 결과(팀 공유)는 완료 문서라 HOME에 띄우지 않는다.
import type { WorkItem } from "@/features/home/work_items_card";
import { is_country_code } from "./countries";
import { account_saves } from "./document_saves";
import { draft_owner, parse_draft, raw_drafts } from "./storage";
export { draft_owner } from "./storage";

type Obj = Record<string, unknown>;
const is_obj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/**
 * 초안 저장 시각 → ISO 문자열. 초안은 "2026. 12. 7. 오후 3:12:05"(ko-KR 표기)로 저장돼 있어 이 브라우저 시간대 기준으로 바꾼다.
 * 이미 ISO 등 Date가 읽을 수 있는 값이면 그대로 바꾸고, 읽을 수 없으면 null
 */
export function saved_at_iso(v: unknown): string | null {
  const s = text(v);
  if (!s) return null;
  const m = s.match(/(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})\.?\s*(오전|오후)?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (m) {
    let h = Number(m[5]);
    if (m[4] === "오후" && h < 12) h += 12;
    if (m[4] === "오전" && h === 12) h = 0;
    const at = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), h, Number(m[6]), Number(m[7] ?? 0));
    return Number.isNaN(at.getTime()) ? null : at.toISOString();
  }
  const at = new Date(s);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

/** 대표 제품명: 수량을 넣은 첫 제품, 없으면 저장 당시 선택한 첫 제품. 이름을 모르면 null (HOME은 문서 이름으로 보여 줌) */
function product_name_of(w: Obj): string | null {
  const codes = Array.isArray(w.product_codes) ? w.product_codes.filter((c): c is string => typeof c === "string") : [];
  const items = is_obj(w.doc) && is_obj(w.doc.items) ? w.doc.items : {};
  const has_qty = (code: string) => { const e = items[code]; return is_obj(e) && (Number(e.ctn) > 0 || Number(e.pack) > 0); };
  const code = codes.find(has_qty) ?? codes[0];
  const names = is_obj(w.item_names) ? w.item_names : {};
  return (code && text(names[code])) || null;
}

/**
 * 손상된 초안: 송장 내용(doc)이 객체가 아니거나, 소유자가 문자열이 아니거나, 품목·부속물품 목록이 객체가 아님.
 * CI/PL은 이런 초안도 빈 송장으로 열지만(parse_draft), HOME '이어서 할 작업'에는 띄우지 않는다 (#39 3차 리뷰)
 */
function damaged(raw: unknown): boolean {
  if (!is_obj(raw) || !is_obj(raw.doc) || typeof raw.owner !== "string") return true;
  const d = raw.doc;
  return (d.items !== undefined && !is_obj(d.items)) || (d.accessories !== undefined && !is_obj(d.accessories));
}

/** 초안 1건 → WorkItem. 다른 사람 초안·손상된 초안, CI/PL에서 열 수 없거나(parse_draft) 필요한 값(국가·저장 시각)이 없으면 null */
function work_item_of(raw: unknown, owner: string): WorkItem | null {
  if (damaged(raw) || (raw as Obj).owner !== owner) return null;
  const w = parse_draft(raw) as unknown;
  if (!is_obj(w)) return null;
  const id = text(w.id);
  // 12/08: CI/PL은 싱가포르·프랑스 외 나라도 고른다 (countries.ts 목록의 국가 코드)
  const code = text(w.country).toLowerCase();
  const country = is_country_code(code) ? code : null;
  const last_saved_at = saved_at_iso(w.saved_at);
  if (!id || !country || !last_saved_at) return null;   // 주소를 만들 수 없거나 HOME 정렬·표시가 깨지는 초안은 뺀다
  return {
    work_id: id,
    work_type: "ci_pl",
    title: text(w.title) || null,
    product_name: product_name_of(w),
    country_code: country.toUpperCase(),
    status: w.status === "saved" ? "completed" : "in_progress",
    last_action: null,
    last_saved_at,
    // 앱 주소의 국가는 소문자(?country=sg)여야 열린다. country_code만 HOME 표기대로 대문자
    resume_url: `/export_documents?country=${country}&draft=${encodeURIComponent(id)}`,
  };
}

// 계정 DB에서 받은 내 임시 저장 (null = 연결 설정이 없어 이 브라우저 저장소에서 읽음)
let account_items: WorkItem[] | null = null;

/** 로그인 계정의 임시 저장을 DB에서 받아 둔다. 실패하면 오류를 던진다(HOME이 C/I·P/L만 실패로 표시) */
export async function refresh_incomplete_work(): Promise<void> {
  const { account_client } = await import("@/features/login_management/account_session");
  const client = account_client();
  if (!client) { account_items = null; return; }
  const { data } = await client.auth.getSession();
  const user = data.session?.user;
  if (!user) { account_items = []; return; }   // 로그아웃: 보일 임시 저장 없음
  const label = draft_owner(user.email);
  const drafts = await account_saves(client, user.id, label).list_drafts();
  account_items = drafts.flatMap((d) => { try { return work_item_of(d, label) ?? []; } catch { return []; } });
}

export function list_incomplete_work(owner: string = draft_owner()): WorkItem[] {
  if (account_items) return account_items;
  const out: WorkItem[] = [];
  let list: unknown[] = [];
  try { list = raw_drafts(); } catch { return []; }
  for (const w of list) {
    try {
      const item = work_item_of(w, owner);
      if (item) out.push(item);
    } catch {
      // 예상 못 한 형식이어도 이 초안만 빼고 계속
    }
  }
  return out;
}
