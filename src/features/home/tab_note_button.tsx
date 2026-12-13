"use client";

// 각 탭 오른쪽 아래의 메모 아이콘 (HOME·내 계정 화면에는 없음).
// 누르면 그 자리에서 작은 메모 창이 열리고, 저장하면 HOME 특이사항 메모에 바로 보인다 (같은 브라우저 저장소, notes_store.ts).
// 관련 업무는 고르지 않는다: HOME에서 메모를 쓴 탭 이름(예: 제품 관리)이 관련 업무 자리에 보인다.
// 공통 layout.tsx에 한 줄로 연결되고, 나머지는 모두 HOME 폴더에서 관리한다 (각 탭 코드는 건드리지 않음).
//
// [저장](2026-12-10 전 이름은 [메모 남기기])을 누르면 저장하고 창을 닫은 뒤 아이콘 옆에 작게 '✓ 저장됨'(1.5초)을 띄운다.
// 쓰는 화면 오른쪽 위 [전체 보기](2026-12-10: HOME 카드와 같은 이름·모양, 그 전 이름은 [메모 보기])로 HOME 특이사항 메모 중 해결 안 된 것(최신순, 어디서 쓴 메모인지 표시)을 연다. 목록 줄마다 HOME과 같은 ✓ 해결·✎ 수정(쓰기 화면을 그 내용으로 채움)·🗑 삭제(한 번 더 확인)가 있고, HOME과 같은 저장소라 바로 반영된다.
// 아이콘은 마우스·손가락으로 끌어 옮길 수 있고, 옮긴 자리는 이 브라우저에 기억한다(모든 탭 공통). 옮긴 아이콘을 빠르게 두 번 누르면 원래 자리로.
// 아이콘이 탭 화면의 버튼·입력 칸(예: 식품 규제의 '다음 질문'·'체크리스트 보기')을 가리지 않도록,
// 원래 자리(오른쪽 아래)에 있을 때 그 자리에 누를 수 있는 요소가 오면 오른쪽 가장자리로 접혀 끝만 조금 보인다 (누르면 메모 창이 열림).
// 옮긴 뒤에는 사용자가 고른 자리이므로 접지 않는다.
// 탭의 다른 팝업(이전 작업 창·확인창 등)이 열려 있으면 아이콘을 누를 수 없고, 열려 있던 메모 창은 닫는다 (Esc 한 번에 둘 다 닫히지 않게).
// 저장할 때 그 화면의 수출국(?country=)을 함께 남겨, HOME에서 탭 칩을 누르면 같은 수출국으로 연다.
// 새 메모 초안(본문·국가)과 ✎ 수정 중인 메모의 입력은 따로 보관한다 (2026-12-05 PM 검토):
// 쓰던 중에 다른 메모를 수정·취소하고 [메모 쓰기]로 돌아와도 쓰던 본문과 국가가 그대로 남는다.
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { find_country } from "../../lib/workspace_navigation";
import { useAccount } from "../login_management/account_session";
import { country_name, export_country_code, note_category_label } from "./home_constants";
import { keys, parse_json, read_raw, store_notice, useHomePrefs, write } from "./home_store";
import { note_tab_of, note_tab_of_note, note_tabs } from "./note_tabs";
import { NoteIcon as ActionIcon } from "./note_icons";
import { create_note, delete_note, set_note_resolved, update_note, useHomeNotes, type StoredNote } from "./notes_store";
import { CountrySelect } from "./country_select";
import { DeleteConfirmDialog } from "./delete_confirm";
import home_styles from "../../app/home.module.css";
import styles from "./tab_note.module.css";

const base_gap = 16; // 원래 자리: 화면 오른쪽·아래에서 16px
// 2026-12-12 채채 C안(캔버스 PopFab): 흰 알약 [✎ 메모 N]. 폭은 글자에 맞춰(양쪽 여백 같게) 계산 때 실제 폭을 잰다
const fab_width = 78; // 재기 전(서버 그림) 기본 폭
const fab_height = 40;
const edge_min = 8; // 끌어 옮길 때 화면 가장자리에서 최소 거리
const drag_start = 5; // 이만큼(px) 움직여야 끌기로 본다 (그보다 적으면 클릭)
type Spot = { right: number; bottom: number };

/** 화면(스크롤 막대 제외) 너비·높이 — position: fixed 의 기준 */
const view = () => ({ width: document.documentElement.clientWidth, height: document.documentElement.clientHeight });

/** 화면 안에 들어오게 자리를 맞춘다 */
function clamp_spot(spot: Spot, fab_w = fab_width): Spot {
  const { width, height } = view();
  const max_right = Math.max(edge_min, width - fab_w - edge_min);
  const max_bottom = Math.max(edge_min, height - fab_height - edge_min);
  return {
    right: Math.round(Math.min(Math.max(spot.right, edge_min), max_right)),
    bottom: Math.round(Math.min(Math.max(spot.bottom, edge_min), max_bottom)),
  };
}

function read_spot(): Spot | null {
  const raw = parse_json(read_raw(keys.note_button)) as Partial<Spot> | null;
  return raw && typeof raw.right === "number" && typeof raw.bottom === "number" ? { right: raw.right, bottom: raw.bottom } : null;
}

function save_spot(spot: Spot | null) {
  try {
    write(keys.note_button, spot);
  } catch {
    // 자리 기억은 못 해도 옮기기는 된다
  }
}

/** 접혔을 때 화면 안에 남기는 버튼 끝(px) */
const tucked_peek = 20;
/** 접힐 때 오른쪽으로 옮기는 거리(px): 화면 가장자리 여백 + 실제 버튼 폭 - 보이는 끝.
 *  버튼 폭은 숫자 유무에 따라 달라(메모 0건이면 약 78px) 잰 값으로 계산한다 (PR #63 검토 3, 2026-12-13: 92px 고정이라 0건일 때 2px만 남았음) */
const tuck_shift_of = (fab_w: number) => Math.max(0, Math.round(base_gap + fab_w - tucked_peek));
const interactive = "button, a[href], input, select, textarea, summary, [role='button'], [tabindex]:not([tabindex='-1'])";

/** 아이콘이 펼쳐진 자리(오른쪽 아래)에 탭의 누를 수 있는 요소가 겹치는지 */
function covers_control(own: HTMLElement | null, fab: HTMLElement | null) {
  if (!fab) return false;
  // 접혀 있어도 펼쳐진 자리를 기준으로 잰다 (transform 전 위치)
  const rect = fab.getBoundingClientRect();
  const shift = fab.dataset.tucked ? Number(fab.dataset.shift ?? 0) : 0;
  const left = rect.left - shift;
  const points: [number, number][] = [
    [left + 2, rect.top + 2], [left + rect.width - 2, rect.top + 2], [left + 2, rect.bottom - 2],
    [left + rect.width - 2, rect.bottom - 2], [left + rect.width / 2, rect.top + rect.height / 2],
  ];
  return points.some(([x, y]) => document.elementsFromPoint(x, y).some((element) => !own?.contains(element) && element.closest(interactive)));
}

/** 메모 창 말고 다른 팝업(모달·dialog)이 열려 있는지 */
const popup = "dialog[open], [aria-modal='true'], [role='dialog'], [role='alertdialog']";
function other_popup_open(own: HTMLElement | null) {
  return [...document.querySelectorAll<HTMLElement>(popup)].some((element) => !own?.contains(element) && element.getClientRects().length > 0);
}

/** 메모 목록의 날짜 (12/05 14:20) */
function short_time(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function NoteIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10.5 2.5l3 3-7.5 7.5H3v-3z" />
      <path d="M9 4l3 3" />
    </svg>
  );
}

export function TabNoteButton() {
  const pathname = usePathname();
  const tab = note_tab_of(pathname);
  if (!tab) return null;
  // 탭을 옮기면 창을 닫고 처음 상태로 (key)
  return <TabNoteWidget key={tab} tab={tab} />;
}

function TabNoteWidget({ tab }: { tab: string }) {
  const account = useAccount();
  const prefs = useHomePrefs().value;
  const [open, set_open] = useState(false);
  // 새 메모 초안 (창을 닫았다 열어도 남음. 본문이 비어 있으면 열 때 국가를 화면의 수출국으로)
  const [draft, set_draft] = useState({ content: "", country: "" });
  const [error, set_error] = useState("");
  // 팀 DB에 저장하는 동안 (두 번 눌러 두 건이 생기지 않게 [저장]을 잠근다)
  const [saving, set_saving] = useState(false);
  /** 창 안의 화면: 메모 쓰기 / 특이사항 메모 목록 */
  const [pane, set_pane] = useState<"write" | "list">("write");
  // 저장하면 창을 닫고 아이콘 옆에 작게 [✓ 저장됨]을 띄우는 동안 true
  const [just_saved, set_just_saved] = useState(false);
  // 목록에서 ✎로 고치는 메모와 그 입력 (초안과 따로), 🗑로 삭제를 확인 중인 메모, 목록 동작 오류
  const [editing, set_editing] = useState<StoredNote | null>(null);
  const [edit_form, set_edit_form] = useState({ content: "", country: "" });
  const [confirm_id, set_confirm_id] = useState<string | null>(null);
  const [list_error, set_list_error] = useState("");
  const notes_state = useHomeNotes();
  const notes = notes_state.value;
  // 목록 자리에 보일 안내: 불러오는 중 · 로그인 전 · 불러오지 못함 (없으면 null)
  const notes_notice = store_notice(notes_state, "메모");
  const [tucked, set_tucked] = useState(false);
  /** 탭의 다른 팝업이 열려 있음 → 아이콘을 누를 수 없음 */
  const [blocked, set_blocked] = useState(false);
  /** 끌어 옮긴 자리 (null이면 원래 자리) */
  const [spot, set_spot] = useState<Spot | null>(null);
  const [dragging, set_dragging] = useState(false);
  const drag = useRef<{ x: number; y: number; from: Spot; moved: boolean } | null>(null);
  const skip_click = useRef(false);
  const last_click = useRef(0);
  const root = useRef<HTMLDivElement>(null);
  const fab = useRef<HTMLButtonElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const panel = useRef<HTMLElement>(null);
  /** 메모 창이 화면 옆으로 넘치면 옮길 거리(px) — 아이콘을 화면 가운데쯤에 둔 경우 */
  const [panel_shift, set_panel_shift] = useState(0);
  const id = useId();
  const tab_name = note_tabs[tab];
  // HOME 특이사항 메모 전체 (HOME 목록과 같은 순서: 해결 안 된 것 먼저, 그 안에서 새것부터)
  const all_notes = [...notes].sort((a, b) => (a.status !== b.status ? (a.status === "open" ? -1 : 1) : b.created_at.localeCompare(a.created_at)));
  // HOME 카드처럼 해결 안 된 메모만 (해결된 메모·되돌리기는 HOME 전체 보기에서)
  const shown_notes = all_notes.filter((note) => note.status === "open");
  // 버튼 옆 숫자: 이 탭에서 쓴 메모 중 해결 안 된 것 (0이면 숫자 없음)
  // HOME에서 관련 업무로 이 탭을 고른 메모도 센다 (2026-12-12)
  const tab_open_count = shown_notes.filter((note) => note_tab_of_note(note) === tab).length;
  // 버튼 폭은 글자(숫자)에 따라 달라 그린 뒤 잰다 (왼쪽 절반에 둔 버튼의 자리 계산용)
  const [fab_w, set_fab_w] = useState(fab_width);
  useEffect(() => {
    const element = fab.current;
    if (!element) return;
    const observer = new ResizeObserver(() => set_fab_w(element.offsetWidth || fab_width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // 기억한 자리 불러오기 (화면 크기가 바뀌면 화면 안으로 맞춤)
  useEffect(() => {
    const load = () => {
      const stored = read_spot();
      set_spot(stored ? clamp_spot(stored, fab.current?.offsetWidth) : null);
    };
    load();
    window.addEventListener("resize", load);
    return () => window.removeEventListener("resize", load);
  }, []);

  // 원래 자리에 있을 때만: 아이콘 아래에 탭의 버튼·입력 칸이 오면 접는다 (스크롤·크기 바뀜·화면 내용 바뀜 때 다시 잼)
  const moved = spot !== null;
  const place = useCallback(() => {
    set_tucked(!moved && covers_control(root.current, fab.current));
    const other = other_popup_open(root.current);
    set_blocked(other);
    // 다른 팝업이 열리면 메모 창을 닫는다 (쓰던 내용은 남아 있어 다시 열면 이어 씀)
    if (other) {
      set_open(false);
      drag.current = null;
      set_dragging(false);
    }
  }, [moved]);
  useEffect(() => {
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    schedule();
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "hidden", "open", "role", "aria-modal"] });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      observer.disconnect();
    };
  }, [place]);

  // 쓰기 화면에 보이는 입력: 수정 중이면 그 메모, 아니면 새 메모 초안
  const form = editing ? edit_form : draft;
  const set_form = (change: Partial<typeof draft>) => (editing ? set_edit_form((value) => ({ ...value, ...change })) : set_draft((value) => ({ ...value, ...change })));

  /** 화면 위쪽 수출국(?country=sg) — 새 메모의 기본 관련 국가 */
  const tab_country = () => export_country_code(find_country(new URLSearchParams(window.location.search).get("country") ?? undefined)) ?? "";

  function show() {
    // 쓰던 초안이 없으면 국가를 지금 화면의 수출국으로 (쓰던 초안은 본문·국가 그대로)
    if (!draft.content.trim()) set_draft({ content: "", country: tab_country() });
    set_error("");
    set_pane("write");
    set_just_saved(false);
    // 수정하다 창을 닫았으면 수정은 버림 (초안은 그대로)
    set_editing(null);
    set_confirm_id(null);
    set_list_error("");
    set_open(true);
  }

  // [✓ 저장됨]은 1.5초 뒤 사라짐
  useEffect(() => {
    if (!just_saved) return;
    const timer = window.setTimeout(() => set_just_saved(false), 1500);
    return () => window.clearTimeout(timer);
  }, [just_saved]);

  // 창이 열리면(쓰기 화면이면) 입력 칸에 커서, Esc로 닫기
  useEffect(() => {
    if (!open) return;
    if (pane === "write") textarea.current?.focus();
    const on_key = (event: KeyboardEvent) => {
      // 국가 목록·국가 추가 창이 열려 있으면 Esc는 그것만 닫는다
      if (event.key !== "Escape" || root.current?.querySelector("select:open, :popover-open")) return;
      // ×와 같은 동작 (close_pane): 목록 화면이면 쓰기 화면으로, 쓰기 화면이면 닫기
      if (pane === "list") {
        set_confirm_id(null);
        set_list_error("");
        set_pane("write");
      } else set_open(false);
    };
    window.addEventListener("keydown", on_key);
    return () => window.removeEventListener("keydown", on_key);
  }, [open, pane]);

  /** ×·Esc: 목록 화면이면 창을 끄지 않고 쓰기 화면으로 돌아가고, 쓰기 화면이면 창을 닫는다 (2026-12-10 담당자) */
  function close_pane() {
    if (pane === "list") {
      set_confirm_id(null);
      set_list_error("");
      set_pane("write");
    } else set_open(false);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const text = form.content.trim();
    if (!text) return set_error("메모 내용을 입력해 주세요.");
    if (text.length > 2000) return set_error("메모는 2000자 이내로 입력해 주세요.");
    set_saving(true);
    if (editing) {
      try {
        // 수정 창을 연 때와 비교해 이 창에서 바꾼 항목(본문·국가)만 저장. 관련 업무는 이 창에서 고치지 않으므로 그대로
        // (수정 창을 연 뒤 HOME에서 바꾼 본문·국가·업무는, 이 창에서 같은 항목을 고치지 않았으면 유지)
        await update_note(editing.id, editing, { content: text, country_code: form.country || null, work_category: editing.work_category });
        set_editing(null);
        set_error("");
        set_pane("list");
      } catch (failure) {
        set_error(failure instanceof Error ? failure.message : "저장하지 못했습니다. 다시 시도해 주세요.");
      } finally {
        set_saving(false);
      }
      return;
    }
    try {
      const export_country = find_country(new URLSearchParams(window.location.search).get("country") ?? undefined)?.code ?? null;
      await create_note({ content: text, country_code: form.country || null, work_category: "other" }, account.profile?.name ?? "", tab, export_country);
      // 다음 새 메모는 지금 화면의 수출국에서 시작
      set_draft({ content: "", country: tab_country() });
      set_error("");
      // 창을 닫고 아이콘 옆에 작게 [✓ 저장됨]. 목록은 최신순이라 방금 쓴 메모가 맨 위(시각 표시)
      set_open(false);
      set_just_saved(true);
    } catch (failure) {
      set_error(failure instanceof Error ? failure.message : "저장하지 못했습니다. 다시 시도해 주세요.");
    } finally {
      set_saving(false);
    }
  }

  // 목록의 ✓ 해결 / ✎ 수정 / 🗑 삭제 (HOME 특이사항 메모와 같은 저장소라 HOME에도 바로 반영)
  async function run(action: () => Promise<void>) {
    set_list_error("");
    try {
      await action();
    } catch (failure) {
      set_list_error(failure instanceof Error ? failure.message : "처리하지 못했습니다.");
    }
  }

  function start_edit(note: StoredNote) {
    set_confirm_id(null);
    set_editing(note);
    set_edit_form({ content: note.content, country: note.country_code ?? "" });
    set_error("");
    set_pane("write");
  }

  function cancel_edit() {
    set_editing(null);
    set_error("");
    set_pane("list");
  }

  // 끌어 옮기기 (마우스·손가락 공통). 조금만 움직였으면 클릭으로 본다
  function on_pointer_down(event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || blocked) return;
    // 손가락으로 끌면 클릭이 따라오지 않으므로, 남은 '클릭 무시'는 새로 누를 때 지운다
    skip_click.current = false;
    drag.current = { x: event.clientX, y: event.clientY, from: spot ?? { right: base_gap, bottom: base_gap }, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function on_pointer_move(event: ReactPointerEvent<HTMLButtonElement>) {
    const state = drag.current;
    if (!state) return;
    const dx = event.clientX - state.x;
    const dy = event.clientY - state.y;
    if (!state.moved && Math.hypot(dx, dy) < drag_start) return;
    if (!state.moved) {
      state.moved = true;
      set_dragging(true);
      set_open(false);
    }
    set_spot(clamp_spot({ right: state.from.right - dx, bottom: state.from.bottom - dy }, fab.current?.offsetWidth));
  }
  function on_pointer_up(event: ReactPointerEvent<HTMLButtonElement>) {
    const state = drag.current;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    // 마우스·손가락은 뗄 때 바로 처리하고, 뒤따르는 클릭은 무시한다
    // (끈 뒤의 손가락 탭에는 브라우저가 클릭을 보내지 않을 때가 있어 클릭을 기다리지 않음)
    skip_click.current = true;
    if (!state) return;
    if (!state.moved) {
      activate(event.timeStamp);
      return;
    }
    set_dragging(false);
    const next = clamp_spot({ right: state.from.right - (event.clientX - state.x), bottom: state.from.bottom - (event.clientY - state.y) }, fab.current?.offsetWidth);
    set_spot(next);
    save_spot(next);
  }
  /** 키보드(Enter·Space)로 누를 때 — 마우스·손가락은 on_pointer_up에서 처리 */
  function on_click(event: ReactMouseEvent<HTMLButtonElement>) {
    if (skip_click.current) {
      skip_click.current = false;
      return;
    }
    activate(event.timeStamp);
  }
  function activate(now: number) {
    if (blocked || other_popup_open(root.current)) return;
    // 옮긴 아이콘을 빠르게 두 번 누르면(두 번 탭 포함) 원래 자리로
    if (moved && now - last_click.current < 350) {
      last_click.current = 0;
      set_open(false);
      reset_spot();
      return;
    }
    last_click.current = now;
    if (open) set_open(false);
    else show();
  }
  function reset_spot() {
    set_spot(null);
    save_spot(null);
  }

  // 메모 창은 아이콘이 화면 위쪽 절반이면 아래로, 왼쪽 절반이면 왼쪽 맞춤으로 연다 (화면 밖으로 나가지 않게).
  // 그때는 아이콘이 움직이지 않도록 위·왼쪽을 기준으로 붙인다
  const at = spot ?? { right: base_gap, bottom: base_gap };
  const size = spot ? view() : null; // 원래 자리면 계산 필요 없음 (서버 그림과 같게)
  const below = !!size && at.bottom + fab_height / 2 > size.height / 2;
  const left_side = !!size && at.right + fab_w / 2 > size.width / 2;
  const anchor = {
    ...(left_side && size ? { left: size.width - at.right - fab_w, right: "auto" } : { right: at.right }),
    ...(below && size ? { top: size.height - at.bottom - fab_height, bottom: "auto" } : { bottom: at.bottom }),
  };

  // 창이 열리면 화면 가로 안에 들어오는지 재서 밀어 넣는다
  useLayoutEffect(() => {
    if (!open || !panel.current) return;
    const rect = panel.current.getBoundingClientRect();
    const left = rect.left - panel_shift;
    const right = rect.right - panel_shift;
    const width = view().width;
    const next = right > width - edge_min ? width - edge_min - right : left < edge_min ? edge_min - left : 0;
    if (next !== panel_shift) set_panel_shift(next);
  }, [open, spot, panel_shift, pane]);

  return (
    <div
      ref={root}
      className={styles.root}
      style={anchor}
      data-below={below || undefined}
      data-left={left_side || undefined}
      data-dragging={dragging || undefined}
      data-blocked={blocked || undefined}
    >
      {open && (
        <section ref={panel} className={styles.panel} data-pane={pane} role="dialog" aria-labelledby={`${id}_title`} style={panel_shift ? { transform: `translateX(${panel_shift}px)` } : undefined}>
          <div className={styles.head}>
            {/* 2026-12-12 채채 시안(PopDetailMemo): 제목 옆에 어느 탭에서 쓰는 메모인지 칩 */}
            <span className={styles.head_title}>
              <h2 id={`${id}_title`}>{pane === "list" ? "메모" : editing ? "메모 수정" : "메모 남기기"}</h2>
              {pane === "write" && <span className={styles.tab_chip}>{tab_name} 탭</span>}
            </span>
            <div className={styles.head_tools}>
              {/* 오른쪽 위: 관련 국가 (2026-12-10 담당자: [전체 보기]는 왼쪽 아래로, 관련 국가는 오른쪽 위로).
                  목록은 아래로, 창 안에서 열린다. HOME 메모 작성 창과 같은 선택 칸·같은 국가 목록(메모에 쓰인 국가 + [+ 국가 추가]) */}
              {pane === "write" && (
                <span className={styles.head_country}>
                  <label className={`${styles.label} ${home_styles.sr_only}`} htmlFor={`${id}_country`}>관련 국가</label>
                  <CountrySelect id={`${id}_country`} className={`${home_styles.select_small} ${styles.select}`} value={form.country} on_change={(code) => set_form({ country: code })} empty_label="공통" from="notes" removable />
                </span>
              )}
              <button type="button" className={styles.close} onClick={close_pane} aria-label={pane === "list" ? "메모 쓰기로 돌아가기" : "메모 창 닫기"} title={pane === "list" ? "메모 쓰기로" : "닫기"}>
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                  <path d="M4 4l8 8M12 4l-8 8" />
                </svg>
              </button>
            </div>
          </div>
          {pane === "list" ? (
            <div className={styles.form}>
              {list_error && <p className={styles.error} role="alert">{list_error}</p>}
              {shown_notes.length > 0 ? (
                <ul className={styles.list} aria-label="메모 전체">
                  {shown_notes.map((note) => (
                    <li key={note.id} className={styles.item}>
                      <p className={styles.meta}>
                        {/* HOME 메모 [전체 보기]와 같은 줄 구성 (2026-12-10 담당자): [국가 칩][업무·탭 칩] 12/10 (· 작성자). 시각은 마우스를 올리면 */}
                        <span className={styles.badge_country}>{note.country_code ? country_name(note.country_code) : "공통"}</span>
                        <span className={styles.badge_src} data-tab={note_tab_of_note(note) ? "" : undefined}>{note_tab_of_note(note) ? note_tabs[note_tab_of_note(note)!] : note_category_label(note.work_category, prefs.custom_note_categories)}</span>
                        {/* 자리가 모자라면 이 글자만 '…'로 줄여 아이콘이 다음 줄로 밀리지 않게 */}
                        <span className={styles.meta_info} title={[short_time(note.created_at), note.created_by].filter(Boolean).join(" · ") || undefined}>
                          {short_time(note.created_at).slice(0, 5)}
                          {note.created_by && ` · ${note.created_by}`}
                        </span>
                        <span className={styles.item_actions}>
                          {/* 삭제 확인은 아래 확인 창으로 ('모든 팀원의 목록에서 사라집니다' 문구, 2026-12-10 PM 기준) */}
                          {(
                            <>
                              <button type="button" className={styles.icon} data-tone="resolve" onClick={() => run(() => set_note_resolved(note.id, true, account.profile?.name ?? ""))} aria-label="해결 완료" title="해결 완료 (목록에서 빠짐, 되돌리기는 HOME 전체 보기)">
                                <ActionIcon name="resolve" size={14} />
                              </button>
                              <button type="button" className={styles.icon} onClick={() => start_edit(note)} aria-label="수정" title="수정">
                                <ActionIcon name="edit" size={14} />
                              </button>
                              <button type="button" className={styles.icon} data-tone="danger" onClick={() => { set_list_error(""); set_confirm_id(note.id); }} aria-label="삭제" title="삭제">
                                <ActionIcon name="remove" size={14} />
                              </button>
                            </>
                          )}
                        </span>
                      </p>
                      <p className={styles.text}>{note.content}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.empty}>{notes_notice ? [notes_notice.title, notes_notice.sub].filter(Boolean).join(" · ") : all_notes.length === 0 ? "등록된 메모가 없습니다." : "해결 안 된 메모가 없습니다."}</p>
              )}
              {confirm_id && (
                <DeleteConfirmDialog title="메모 삭제" on_cancel={() => set_confirm_id(null)} on_confirm={() => { const id = confirm_id; void run(() => delete_note(id)); }} />
              )}
              {/* 아래 [메모 쓰기] 버튼은 뺌 (2026-12-10 담당자: ×와 하는 일이 같아 하나만). 쓰기 화면으로는 오른쪽 위 ×·Esc */}
            </div>
          ) : (
          <form className={styles.form} onSubmit={submit} noValidate>
            <textarea
              ref={textarea}
              // 기본 높이는 가장 작은 크기(CSS min-height 4.375rem = 70px, HOME 메모 작성 창의 입력 칸과 같음)로 연다. 더 쓰려면 오른쪽 아래를 끌어 늘린다 (2026-12-10 담당자)
              rows={2}
              maxLength={2000}
              className={styles.input}
              aria-label="메모 내용"
              placeholder="예: 바이어가 라벨에 할랄 인증번호 추가 요청"
              value={form.content}
              onChange={(event) => {
                set_form({ content: event.target.value });
                // 글자를 치면 오류 안내('메모 내용을 입력해 주세요.' 등)를 지운다 (2026-12-10 담당자)
                if (error) set_error("");
              }}
            />
            {error && <p className={styles.error} role="alert">{error}</p>}
            {/* 아랫줄(오른쪽 맞춤): 새 메모는 [전체 보기][저장], 수정 중이면 [취소][수정 저장] (2026-12-10 담당자).
                새 메모의 [취소]는 뺌 — 닫기는 오른쪽 위 ×·Esc. [전체 보기]는 HOME 특이사항 메모 중 해결 안 된 것 보기 */}
            <div className={styles.foot}>
              <div className={styles.actions}>
                {editing ? (
                  <button type="button" className={styles.secondary} onClick={cancel_edit}>취소</button>
                ) : (
                  <button type="button" className={styles.view_button} onClick={() => set_pane("list")} title="HOME 메모 전체 보기">
                    전체 보기
                  </button>
                )}
                <button type="submit" className={styles.primary} disabled={saving}>{saving ? "저장 중…" : editing ? "수정 저장" : "저장"}</button>
              </div>
            </div>
          </form>
          )}
        </section>
      )}
      {just_saved && (
        <p className={styles.toast} role="status" aria-label="메모를 저장했습니다">
          ✓ 저장됨
        </p>
      )}
      <button
        ref={fab}
        type="button"
        className={styles.fab}
        // 메모 창이 열려 있으면 접지 않는다. 접힐 때 옮긴 거리(px)는 다시 잴 때 펼친 자리를 구하는 데 쓴다
        data-tucked={(tucked && !open) || undefined}
        data-shift={tuck_shift_of(fab_w)}
        // CSS(tab_note.module.css .fab[data-tucked])가 같은 값을 쓴다
        style={{ "--tab_note_tuck": `${tuck_shift_of(fab_w)}px` } as CSSProperties}
        onClick={on_click}
        onPointerDown={on_pointer_down}
        onPointerMove={on_pointer_move}
        onPointerUp={on_pointer_up}
        onPointerCancel={on_pointer_up}
        aria-expanded={open}
        aria-disabled={blocked || undefined}
        aria-label={blocked ? "메모 남기기 (다른 창이 열려 있어 쓸 수 없음)" : open ? "메모 창 닫기" : `메모 남기기 (${tab_name})`}
        title={blocked ? "열려 있는 창을 닫은 뒤 메모를 남길 수 있습니다" : `메모 남기기 — HOME 메모에 표시. 끌어서 옮길 수 있음${moved ? " (두 번 누르면 원래 자리로)" : ""}`}
      >
        <NoteIcon />
        <span className={styles.fab_label}>메모</span>
        {tab_open_count > 0 && <span className={styles.fab_count} aria-label={`이 탭에서 해결 안 된 메모 ${tab_open_count}개`}>{tab_open_count > 99 ? "99+" : tab_open_count}</span>}
      </button>
    </div>
  );
}
