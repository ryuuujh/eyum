"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { SharedField } from "@/features/products/share";
import { workspace_href, type Country } from "@/lib/workspace_navigation";
import { basic_documents, classification_source, sg_heating_row } from "./checklist";
import { ChecklistResult, DemoTag, OfficialTag, type ChecklistFilter, type EvidenceUploadState } from "./checklist_result";
import { check_evidence_file, current_evidence, type EvidenceFile } from "./evidence";
import { useEvidenceOpen } from "./use_evidence_open";
import { hs_country_notice, hs_missing_notice, hs6_state_label } from "./hs6";
import { Hs6Status } from "./hs6_status";
import {
  animal_finding, classification, conflict_note, field_note, hs_stage, steam_answer, steam_label, steam_part_label, steam_question_id, steam_question_needed,
  type Answer, type Answers, type ReviewProduct, type Texts,
} from "./screening";
import { meat_fat_question_id, review_questions, small_amount_question_id, sfa_meat_fat_finding } from "./sfa_meat_fat";
import { sg_processed_egg_finding } from "./sg_processed_egg";
import {
  build_fact_sheet, default_pick, fact_question_id, is_sg_rule_question, only_heating_question, open_facts, question_fact, sheet_signature, target_of,
} from "./sg_rule_engine";
import { sg_reference_for, sg_heating_purpose, type SgReference } from "./sg_rules";
import { useSgPick } from "./use_sg_pick";
import type { SgPickStore } from "./sg_pick_store";
import {
  fr_comp_finding, fr_question_kind, is_fr_question,
} from "./eu_composite";

import { bundled_fr_reference, type FrReference } from "./fr_reference";
import { SgHsSummary } from "./sg_hs_candidates";
import { FrCnSummary, request_fr_cn } from "./fr_cn_panel";
import { HsCandidatePanel, useHsComparison } from "./hs_comparison_panel";
import { MissingCandidates, type HsListIds, type HsToggleProps, type HsView } from "./hs_candidate_controls";
import type { NotesByCountry } from "./review_draft";
import { select_hs_candidate } from "./hs_review_notes";
import { useRequests } from "./use_selected_screening";
import { sg_hs_list_key, sg_hs_list_open, type SgHsListState, type SgHsView } from "./sg_hs_view";
import { apply_choice, apply_text, empty_input, shown_wording, type ReviewInput, type ShownWording } from "./review_input";
import { history_title, question_title, type TitleView } from "./question_title";
import { changed_drafts, draft_countries, draft_sources, id_country, parse_draft, refreshed_pending_draft, remember_loaded, restart_country, restore_drafts, type CountryCode, type ReadyByCountry, type Recheck } from "./review_draft";
import { no_ready, prune_countries, toggle_ready, type ReadyItem } from "./ready_checks";
import { build_snapshot, numbered_name } from "./review_snapshot";
import { AccountChangedError } from "./storage";
import { apply_result_state, forget_deleted, on_result_deleted, result_block, result_for, result_state_key, save_of, send_result_save, with_save, type EvidenceLoad, type ResultSaves } from "./result_save";
import type { SaveState } from "./draft_saver";
import { account_notice, type ReviewAccount } from "./use_review_account";
import {
  current_index, edit_target, is_last_question, needs_pick, next_from_hs, next_question, open_target, previous_question, prune_trail, question_position,
  start_flow,
  type FlowMove, type FlowStage, type FlowTarget, type ReviewFlow,
} from "./review_flow";
import { entered_flows, loaded_flows, open_step, seen_question, shown_flow, shown_to_record } from "./review_nav";
import { default_result_title, title_of as result_title_of } from "./result_title";
import { ResultTitleForm } from "./result_title_form";
import styles from "./regulations.module.css";

// 규제 탭 검토 화면(2안, review_nav.ts). 한 제품의 ① HS 코드 · ② 제품 특성 · ③ 체크리스트 가운데 고른 단계 하나만 그린다.
// 단계는 위의 단계 탭(selected_products.tsx)이나 카드 버튼(‘다음’·‘이전’·체크리스트의 질문 버튼)으로 바꾼다. 제품 특성은 한 카드에 한 질문씩 바뀐다.
const sections = {
  hs: { no: 1, id: "review_hs", title: "HS 코드", detail: "1차 스크리닝 · HS 상태와 품목코드 검토 결과" },
  traits: { no: 2, id: "review_traits", title: "제품 특성", detail: "2차 스크리닝 · 이 제품과 수출국에 필요한 질문" },
  result: { no: 3, id: "review_result", title: "체크리스트", detail: "서류별 준비 상태와 남은 확인 사항" },
} as const;

// 단계 제목 줄: 번호 · 제목·설명 · (임시 저장 상태) · 상태 배지. 저장 상태(status)는 배지 바로 왼쪽에 작은 회색 글씨로 둔다(2026-12-10).
function SectionHead({ section, status, children }: { section: (typeof sections)[keyof typeof sections]; status?: ReactNode; children?: ReactNode }) {
  return <div className={styles.section_head} data-section-head>
    <b aria-hidden="true">{section.no}</b>
    <div><h2 id={`${section.id}_title`} tabIndex={-1}>{section.title}</h2><p>{section.detail}</p></div>
    {status}
    {children}
  </div>;
}

const ids = {
  hs_next: "review_hs_next", card: "review_question", card_title: "review_question_title",
  result_title: `${sections.result.id}_title`, docs_toggle: "basic_docs_toggle", docs_panel: "basic_docs_preview",
  save_line: "review_save_line", save_result: "review_save_result", panel: "product_regulation_review", bar: "review_step_bar",
  evidence_toggle: "review_evidence_toggle", evidence_panel: "review_evidence", evidence_title: "review_evidence_title",
} as const;
// ① 두 나라가 쓰는 후보 조회·AI 비교 패널. 기존 키보드 이동용 ID를 유지한다.
const sg_hs_ids: HsListIds = { toggle: "sg_hs_list_toggle", ai: "sg_hs_ai_toggle", panel: "sg_hs_list", title: "sg_hs_list_title" };

function reduced_motion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
// 근거 패널을 연 뒤: 패널 제목이 화면(탭 줄 아래 ~ 화면 아래)에 다 보이면 움직이지 않고, 밖에 있을 때만 제목을 탭 줄 바로 아래로 스크롤한다.
// 스크롤했으면 true. 초점은 옮기지 않는다(② 근거 패널은 초점이 펼치기 버튼에 남는다).
function show_evidence_title(id: string = ids.evidence_title) {
  const title = document.getElementById(id);
  if (!title) return false;
  const rect = title.getBoundingClientRect();
  const top = bar_bottom() + 8;
  if (rect.top >= top && rect.bottom <= window.innerHeight) return false;
  window.scrollBy({ top: rect.top - top, behavior: reduced_motion() ? "auto" : "smooth" });
  return true;
}
// ① HS 후보 패널을 연 뒤(2026-12-08): 제목이 화면 밖이라 스크롤할 때만 제목(tabIndex -1)에 초점도 옮긴다. 그래야 Tab이 패널의 ‘닫기’로 간다.
// 스크롤은 위 함수가 하므로 초점은 preventScroll로 옮긴다. 제목이 이미 보이면 화면·초점(펼치기 버튼)을 그대로 둔다.
export function reveal_hs_list_title() {
  if (!show_evidence_title(sg_hs_ids.title)) return false;
  document.getElementById(sg_hs_ids.title)?.focus({ preventScroll: true });
  return true;
}

// 패널 안 ‘닫기’ 뒤: 초점을 펼치기 버튼으로 돌리고, 그 버튼이 탭 줄에 가렸거나 화면 밖이면 화면 가운데로 옮긴다.
function return_focus(id: string) {
  const button = document.getElementById(id);
  if (!button) return;
  button.focus({ preventScroll: true });
  const rect = button.getBoundingClientRect();
  if (rect.top < bar_bottom() + 8 || rect.bottom > window.innerHeight) button.scrollIntoView({ block: "center", behavior: reduced_motion() ? "auto" : "smooth" });
}

// 단계 탭 줄(화면 상단에 고정)의 아래 끝(px). 이 위로 올라간 요소는 탭 줄에 가려 보이지 않는다.
function bar_bottom() {
  return document.getElementById(ids.bar)?.getBoundingClientRect().bottom ?? 0;
}
// element 윗변이 탭 줄 아래로 가려졌으면 탭 줄 바로 아래(8px)로 올린다. 이미 보이면 움직이지 않는다.
function keep_top(element: HTMLElement | null) {
  if (!element) return;
  const gap = element.getBoundingClientRect().top - (bar_bottom() + 8);
  if (gap < 0) window.scrollBy(0, gap);
}

// 이동 결과(review_flow.ts·review_nav.ts의 to)를 화면에 반영한다. 본문에는 한 단계만 있으므로 단계가 바뀌면 그 단계의 맨 위를 보이고,
// 초점은 preventScroll로 옮긴다. view: 제품 전환·국가 전환처럼 초점을 옮기지 않고 위치만 맞출 때(드롭다운·국가 선택에 초점이 남는다).
//   - hs·traits·result: 단계 제목에 초점. 질문 사이(card): 카드 제목에 초점.
//   - 체크리스트의 질문·입력란 버튼(target): ②를 열고 그 질문의 선택지(또는 입력란)에 초점을 둔다.
export type RevealTarget = FlowTarget | "view";
function reveal(to: RevealTarget) {
  const by_id = (id: string) => document.getElementById(id);
  const focus = (element: HTMLElement | null) => element?.focus({ preventScroll: true });
  const panel = by_id(ids.panel);
  if (to === "view") { keep_top(panel); return; }
  if (to === "hs" || to === "traits" || to === "result") {
    keep_top(panel);
    focus(by_id(to === "traits" ? ids.card_title : `${sections[to].id}_title`) ?? by_id(`${sections[to].id}_title`));
    return;
  }
  const card = by_id(ids.card);
  if (to === "card") {
    keep_top(card);
    focus(by_id(ids.card_title));
    return;
  }
  keep_top(panel);
  const field = by_id(to.target);
  const target = field && field.matches("input") ? field
    : card?.querySelector<HTMLElement>("input[type=radio]:checked") ?? card?.querySelector<HTMLElement>("input") ?? null;
  if (target && target.getBoundingClientRect().bottom > window.innerHeight - 16) target.scrollIntoView({ block: "center" });
  focus(target);
}

// 단계 탭과 검토 사이의 주고받기(selected_products.tsx).
//   - StepCommand: 화면이 열린 제품의 검토에 넘기는 명령. enter = 제품 전환(stage는 기준 단계, null이면 저장된 단계 복원), step = 단계 탭.
//     country: 명령이 생길 때의 수출국. 다른 국가에서 온 명령은 적용하지 않는다(진행 초안을 기다리는 동안 국가가 바뀐 경우).
//   - StepReport: 검토가 알려 주는 지금 단계와 누를 수 없는 탭. ready는 진행 초안까지 불러와 단계를 그리고 있는지.
//     단계별 동적 상태(HS 상태·답변 수·미답 수)는 탭이 아니라 각 단계 본문의 제목 줄 배지에 둔다(2026-12-06 3안).
export type StepCommand = { seq: number; code: string; kind: "enter" | "step"; country: string | null; stage: FlowStage | null };
export type StepReport = { stage: FlowStage; ready: boolean; blocked: FlowStage[] };

export type DraftLoad = { status: "off" | "loading" | "failed" | "skipped" }
  | { status: "ready"; resumed: Partial<Record<CountryCode, string>>; recheck: Partial<Record<CountryCode, Recheck>> };
// ready: 결과를 저장할 때의 그 국가 ‘준비 완료’ 체크(같은 값일 때만 ‘저장됨’·‘다시 시도’로 본다).
// 증빙 올리기 한 건(화면 상태). id는 파일을 고를 때 만든 파일 ID로, 다시 시도해도 같다(storage.ts upload_evidence가 한 건으로 끝낸다).
type EvidenceUpload = EvidenceUploadState & { id: string; file: File; item: ReadyItem; country: CountryCode; mime_type: string };
const upload_key = (country: CountryCode, entry: string) => `${country}|${entry}`;
const idle_save: SaveState = { status: "idle" };
// 이 페이지에서 만든 초안의 순번. 같은 페이지(client)의 초안끼리만 비교하므로 기기 시계 차이와 무관하다.
const page_id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random());
let last_seq = 0;
function next_seq() { last_seq = Math.max(Date.now(), last_seq + 1); return last_seq; }
const no_subscribe = () => () => {};
const time_format = new Intl.DateTimeFormat("ko-KR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
export function format_time(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : time_format.format(date);
}

// 단계 탭 바로 아래(본문 맨 위)에 남는, 사용자가 조치해야 할 저장 안내(2026-12-10 배치 정리): 로그인·계정 연결 안내(로그인 링크),
// 초안 불러오기를 건너뛴 안내, 임시 저장 실패와 ‘다시 시도’. 계정 연결 미설정(unconfigured) 안내는 여기 두지 않는다
// (①·② 단계 카드 맨 아래 AccountNote와 ③ ‘검토 결과 저장’ 설명에 한 번씩). 임시 저장 중·저장됨·첫 입력 전 안내·이어서 검토는 SaveStatus.
function SaveAlert({ account, load, state, country, retry }: {
  account: ReviewAccount; load: DraftLoad; state: SaveState; country: Country; retry: () => void;
}) {
  if (account.mode === "unconfigured") return null;
  if (account.mode !== "ready") return <span role="status" data-account-notice={account.mode}>
    {account_notice[account.mode]}
    {account.mode === "signed_out" && <> <Link href={workspace_href("/login_management", country)}>로그인</Link></>}
  </span>;
  if (load.status === "skipped") return <span role="status">진행 상태를 불러오지 못해 이 제품은 이번에 계정에 저장하지 않아요. 새로고침하면 다시 불러와요.</span>;
  if (state.status === "conflict") return <span role="alert" data-save-conflict>
    다른 창에서 먼저 저장해 자동 저장을 멈췄어요. 이 창의 입력은 아직 저장되지 않았어요.{" "}
    <button type="button" className={styles.link_button} onClick={retry}>최신 초안 불러오기</button>
  </span>;
  if (state.status === "failed") return <span role="alert" data-save-failed>
    임시 저장하지 못했어요. 입력은 이 화면에 그대로 있어요. <button type="button" className={styles.link_button} onClick={retry}>다시 시도</button>
  </span>;
  return null;
}
function has_alert(account: ReviewAccount, load: DraftLoad, state: SaveState) {
  if (account.mode === "unconfigured") return false;
  return account.mode !== "ready" || load.status === "skipped" || state.status === "failed" || state.status === "conflict";
}

// 단계 탭 바로 아래(본문 맨 위)의 조치 안내 줄: 재확인할 답(제품 정보 변경·동명 구성품), 임시 저장 실패·다시 시도, 초안 불러오기 건너뜀, 로그인 안내.
// 조치할 안내가 없으면 줄 자체를 그리지 않아 단계 탭과 본문 사이에 빈 줄·여백이 남지 않는다.
export function SaveBar({ account, load, state, country, retry, recheck }: {
  account: ReviewAccount; load: DraftLoad; state: SaveState; country: Country; retry: () => void; recheck?: Recheck;
}) {
  if (!recheck?.changed && !recheck?.unmatched && !has_alert(account, load, state)) return null;
  return <div id={ids.save_line} className={styles.save_line}
    data-save-state={account.mode === "ready" && load.status === "ready" ? state.status : load.status === "skipped" ? "skipped" : account.mode}>
    {recheck?.changed ? <span data-recheck="changed">저장한 뒤 제품 관리 정보가 바뀌어 다시 확인할 답 {recheck.changed}개가 있어요. 답하기 전에는 관련 판정이 ‘판정 대기’예요.</span> : null}
    {recheck?.unmatched ? <span data-recheck="unmatched">어느 구성품의 답인지 확신할 수 없어 복원하지 않은 답 {recheck.unmatched}개는 다시 확인해 주세요(같은 이름 구성품 등).</span> : null}
    <SaveAlert account={account} load={load} state={state} country={country} retry={retry} />
  </div>;
}

// 조치가 필요 없는 저장 상태(2026-12-10): ‘임시 저장 중…’·‘임시 저장됨 · 시각’(short), 첫 입력 전 자동 저장 안내(hint), ‘이어서 검토’(resumed).
// 단계 제목 줄의 배지 바로 왼쪽에 두고, 제목·안내·배지가 한 줄에 들어가지 않으면 그 안내만 카드 맨 아래로 옮긴다(useStatusPlace).
// 계정에 저장하지 않는 경우(로그인 전·연결 없음·불러오기 건너뜀)와 저장 실패 때는 저장 상태를 보이지 않는다(상단 SaveBar가 알린다).
export const save_texts = {
  saving: "임시 저장 중…",
  saved: (at: string) => `임시 저장됨 · ${format_time(at)}`,
  hint: "진행 상황은 자동으로 임시 저장돼요.",
  resumed_label: "이어서 검토",
  resumed: (at: string) => ` · ${format_time(at)} 저장`,
} as const;
// 제목 줄 칸은 숫자 너비를 고정(tabular-nums)하므로 오전·오후 두 글만 재면 어느 시각이든 그 너비 안에 든다.
const saved_samples = [save_texts.saved(new Date(2026, 11, 28, 22, 58).toISOString()), save_texts.saved(new Date(2026, 11, 28, 10, 58).toISOString())];
export type StatusKind = "short" | "hint";
export function save_status(account: ReviewAccount, load: DraftLoad, state: SaveState, resumed_at?: string) {
  if (account.mode !== "ready" || load.status !== "ready" || state.status === "failed" || state.status === "conflict") {
    return { kind: null, status: null, resumed: null };
  }
  const kind: StatusKind | null = state.status === "waiting" || state.status === "saving" || (state.status === "saved" && state.saved_at)
    ? "short" : resumed_at ? null : "hint";
  const status = kind === null ? null
    : state.status === "waiting" || state.status === "saving" ? <span role="status" data-save-status="saving">{save_texts.saving}</span>
    : state.status === "saved" && state.saved_at ? <span role="status" data-saved data-save-status="saved">{save_texts.saved(state.saved_at)}</span>
    : <span role="status" data-save-status="hint">{save_texts.hint}</span>;
  const resumed = kind === null && resumed_at ? <span role="status" data-resumed><b>{save_texts.resumed_label}</b>{save_texts.resumed(resumed_at)}</span> : null;
  return { kind, status, resumed };
}
// width: 제목 줄 안내 칸에 확보할 너비(px). 저장 중과 저장됨 · 시각 중 넓은 쪽(또는 그 안내의 너비)으로 고정해 둔다.
export type StatusPlace = { status: boolean; resumed: boolean; width: number };
// 기본(측정 전·서버 렌더): 짧은 저장 상태는 제목 줄, 긴 안내(첫 입력 전 안내·이어서 검토)는 카드 맨 아래.
export const default_place = (kind: StatusKind | null): StatusPlace => ({ status: kind === "short", resumed: false, width: 0 });

// 글 줄 수: 요소 안 글 조각의 서로 다른 줄(세로 위치) 수.
function line_count(element: HTMLElement) {
  const range = document.createRange();
  range.selectNodeContents(element);
  const tops = new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top)));
  return tops.size;
}
// 제목 줄 안내 칸을 실제 레이아웃으로 시험해 본다(2026-12-10 후속). 지금 제목 줄의 안내 칸을 잠시 숨기고, 같은 글꼴의 시험 칸을
// 배지 바로 앞에 넣어 ‘저장 중’과 ‘저장됨 · 시각’(가장 긴 시각) 가운데 넓은 쪽 너비로 고정한다. 그 너비에서
//   번호·제목·안내·배지가 한 줄(줄바꿈 없음)이고, 제목과 단계 설명의 줄 수가 안내가 없을 때와 같으면 제목 줄에 둔다.
// 아니면 카드 맨 아래. 저장 중과 저장됨은 같은 너비로 같은 판단을 하므로 바뀌어도 설명 줄 수·제목·카드 위치가 같다.
// 모두 그리기 전(useLayoutEffect)에 하고 시험 칸은 바로 뺀다. 측정할 수 없으면 null.
function measure_place(section_id: string, kind: StatusKind | null, resumed_at?: string): StatusPlace | null {
  const head = document.getElementById(section_id)?.querySelector<HTMLElement>("[data-section-head]");
  const box = head?.querySelector<HTMLElement>(":scope > div"), title = box?.querySelector<HTMLElement>("h2"), detail = box?.querySelector<HTMLElement>("p");
  if (!head || !box || !title || !detail || !head.clientWidth) return null;
  const badge = head.querySelector<HTMLElement>("[data-head-badge]");
  const shown = head.querySelector<HTMLElement>("[data-save-slot=head]");
  const shown_display = shown?.style.display ?? "";
  if (shown) shown.style.display = "none";
  const plain = { title: line_count(title), detail: line_count(detail) };
  const texts = kind === "short" ? [save_texts.saving, ...saved_samples] : kind === "hint" ? [save_texts.hint] : [""];
  // 시험 칸 하나: 이어서 검토(있으면)와 저장 상태 글. 글마다 너비를 재고 가장 넓은 너비로 고정해 한 줄인지 본다.
  const attempt = (with_resumed: boolean, with_status: boolean) => {
    const probe = document.createElement("span");
    probe.className = styles.head_status;
    probe.setAttribute("aria-hidden", "true");
    if (with_resumed && resumed_at) {
      const resumed = document.createElement("span"), label = document.createElement("b");
      label.textContent = save_texts.resumed_label;
      resumed.append(label, save_texts.resumed(resumed_at));
      probe.append(resumed);
    }
    const status = document.createElement("span");
    if (with_status) probe.append(status);
    head.insertBefore(probe, badge);
    let width = 0;
    for (const text of with_status ? texts : [""]) {
      status.textContent = text;
      width = Math.max(width, Math.ceil(probe.getBoundingClientRect().width));
    }
    probe.style.minWidth = `${width}px`;
    if (with_status) status.textContent = texts[texts.length - 1];
    const row = box.getBoundingClientRect(), spot = probe.getBoundingClientRect(), mark = badge?.getBoundingClientRect();
    const one_row = spot.top < row.bottom && (!mark || mark.top < row.bottom);
    const fits = one_row && line_count(title) === plain.title && line_count(detail) === plain.detail;
    probe.remove();
    return fits ? width : null;
  };
  let place: StatusPlace = { status: false, resumed: false, width: 0 };
  if (kind !== null) {
    const alone = attempt(false, true);
    if (alone !== null) place = { status: true, resumed: false, width: alone };
  } else if (resumed_at) {
    const alone = attempt(true, false);
    if (alone !== null) place = { status: false, resumed: true, width: alone };
  }
  if (shown) shown.style.display = shown_display;
  return place;
}
// 저장 상태의 자리(제목 줄 / 카드 맨 아래)와 제목 줄에 확보할 너비를 그리기 전에 정한다(useLayoutEffect). 창·글꼴이 바뀌면 다시 잰다.
function useStatusPlace(section_id: string, kind: StatusKind | null, resumed_at?: string): StatusPlace {
  const [place, set_place] = useState<StatusPlace>(() => default_place(kind));
  const measure = useRef<() => void>(() => {});
  // 렌더마다(단계·저장 상태·배지가 바뀔 때) 그리기 전에 잰다. 같은 판단이면 상태를 바꾸지 않는다.
  useLayoutEffect(() => {
    measure.current = () => {
      const next = measure_place(section_id, kind, resumed_at) ?? default_place(kind);
      set_place((old) => (old.status === next.status && old.resumed === next.resumed && old.width === next.width ? old : next));
    };
    measure.current();
  });
  useEffect(() => {
    const run = () => measure.current();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(run);
    const panel = document.getElementById(ids.panel);
    if (observer && panel) observer.observe(panel);
    void document.fonts?.ready.then(run);
    window.addEventListener("resize", run);
    return () => { observer?.disconnect(); window.removeEventListener("resize", run); };
  }, []);
  return place;
}

// 계정 연결 미설정 안내(①·② 단계 카드 맨 아래, 작게 한 번). ③은 저장 버튼 설명(save_result_note)에 같은 문장을 둔다.
export function AccountNote({ account }: { account: ReviewAccount }) {
  return account.mode === "unconfigured" ? <p className={styles.account_note} data-account-notice="unconfigured">{account_notice.unconfigured}</p> : null;
}

function recorded(field?: SharedField) {
  return [field?.value, field_note(field)].filter(Boolean).join(" · ");
}

function ProductFacts({ product, answers, href, country }: {
  product: ReviewProduct; answers: Answers; href: string; country: Country;
}) {
  const sg_facts = sg_reference_for(product).facts;
  const answer_labels: Record<string, string> = { no: "없음 확인", yes: "포함 확인", unknown: "공급처에 확인할 예정" };
  const steam_reply_labels: Record<string, string> = { yes: "증숙했어요", no: "증숙하지 않았어요", unknown: "제조사에 확인할 예정" };
  const meat_fat_labels: Record<string, string> = { no: "육류·동물성 유지 없음 확인", yes: "육류·동물성 유지 포함 확인", unknown: "공급처에 확인할 예정" };
  const small_labels: Record<string, string> = { yes: "SFA 소량 함유 사례 해당", no: "소량 함유 사례 아님", unknown: "소량 함유 사례 여부 판단 전" };
  const small = country.code === "sg" ? answers[small_amount_question_id] : undefined;
  return <details className={styles.evidence}>
    <summary>제품 관리에서 가져온 정보</summary>
    <dl className={styles.facts}>
      <div><dt>HS 6자리</dt><dd>{product.hs.kind === "registered" ? `${product.hs.value} · ${product.hs.status_label}` : hs6_state_label(product.hs)}</dd></div>
      <div><dt>보관 조건</dt><dd>{recorded(product.storage) || "미확인"}</dd></div>
      <div><dt>완제품 제조국</dt><dd>{recorded(product.made_in) || "미확인"}</dd></div>
    </dl>
    {product.parts.length ? <ul className={styles.parts}>{product.parts.map((part) => {
      const reply = answers[part.question_id];
      const steam_reply = answers[steam_question_id(product, part)];
      const meat_fat = country.code === "sg" ? answers[meat_fat_question_id(part)] : undefined;
      return <li key={part.question_id}>
        {/* 같은 이름 구성품은 제품 화면 순서의 번호(label, #23)로 구별한다. */}
        <strong>{numbered_name(part)}</strong> <span>{part.amount} {part.unit} × {part.quantity}</span>
        <p>원재료 · {recorded(part.ingredients) || "미확인"}</p>
        <p>동물성 원료 · {recorded(part.animal_field) || "미확인"}</p>
        {(part.steamed.kind !== "absent" || product.steam_parts.includes(part)) && <p data-steamed={part.steamed.kind}>공장 증숙 여부 · {steam_label(part.steamed)}</p>}
        {steam_question_needed(product, part) && steam_reply &&
          <p>이번 검토 답변(증숙) · {steam_reply_labels[steam_reply]}</p>}
        {reply && <p>이번 검토 답변 · {answer_labels[reply]}</p>}
        {meat_fat && (part.animal ?? reply) === "yes" && <p>이번 검토 답변(SFA) · {meat_fat_labels[meat_fat]}</p>}
        {part.egg === "yes" && <p data-egg-known>달걀 원료 · 원재료 알류 표시(확인됨)</p>}
        {country.code === "sg" && part.animal_egg_conflict && <p data-conflict role="note">{conflict_note(part)} 이 구성품은 질문 없이 ‘판정 대기 · 제품 정보 불일치’로 남아요.</p>}
        {country.code === "sg" && ["egg_ingredient", "egg_item_form", "egg_salted_preserved"].map((fact_id) => {
          const value = answers[fact_question_id(product, fact_id, target_of(product.parts.indexOf(part))) ?? ""];
          const label = value && sg_facts[fact_id].options.find((option) => option.value === value)?.label;
          return label ? <p key={fact_id}>이번 검토 답변(SFA 가공란) · {sg_facts[fact_id].label} · {label}</p> : null;
        })}
      </li>;
    })}</ul> : <p className={styles.note}>등록된 구성품이 없습니다.</p>}
    {small && <p className={styles.note}>완제품 답변(SFA) · {small_labels[small]}</p>}
    {country.code === "sg" && answers[sg_facts.egg_import_unit.question_kind] && <p className={styles.note}>완제품 답변(SFA 가공란) · {sg_facts.egg_import_unit.label} · {sg_facts.egg_import_unit.options.find((option) => option.value === answers[sg_facts.egg_import_unit.question_kind])?.label}</p>}
    <Link href={href}>제품 관리에서 원자료 보기</Link>
  </details>;
}

function Candidates({ reply }: { reply?: Answer }) {
  return <ul className={styles.candidates}>{(["yes", "no"] as const).map((value) => {
    const settled = reply === "yes" || reply === "no";
    return <li key={value} data-excluded={settled && value !== reply}>
      <strong>{value === "yes" ? "증숙한 떡" : "증숙하지 않은 떡"}</strong>
      <span>{settled ? (value === reply ? "남은 후보" : "제외") : "검토 중"}</span>
    </li>;
  })}</ul>;
}

type Question = ReturnType<typeof review_questions>[number];

// 질문 카드의 안내. 오른쪽 열(aside)에는 확인 목적·답변 참고 자료·공식 출처 링크를 늘 보이고(내부 스크롤 없음),
// 규칙별 판정·관련 서류·전체 출처와 확인일은 카드 아래의 별도 패널(EvidencePanel)에 둔다. 패널을 열어도 카드 높이와 이전·다음 위치는 그대로다.
// id: 출처를 고유하게 식별하는 값(규칙 데이터의 출처 ID 등). 같은 주소의 서로 다른 절(SFA 분류 FAQ·분류표)이 있어 주소로는 구별할 수 없다.
type GuideSource = { id: string; name: string; url: string };
type QuestionGuide = { title: ReactNode; reason: string; evidence: string; sources: GuideSource[]; panel_title: ReactNode; details: ReactNode };
const sg_source_link = (id: string, reference: SgReference): GuideSource => ({ id, name: reference.sources[id].title, url: reference.sources[id].url });
// 하단 상세 패널의 규칙 카드와 출처 구역. 규칙 카드는 규칙명 → 현재 판정·이유 → 적용 시 준비·확인 항목 순서이고(데스크톱은 두 규칙이 같은 줄에 맞춰 나란히),
// 공식 출처는 패널 맨 아래 한 구역에 모아 적용 대상(규칙·질문 공통)을 붙인다. 같은 주소는 링크를 한 번만 두고, 참조한 절이 다르면 절마다 남긴다.
type Verdict = { status: string; title: string };
type SourceUse = { key: string; name: string; section?: string; checked_on: string; tags: string[] };
type SourceGroup = { url: string; name: string; uses: SourceUse[] };

// 출처 구역의 적용 대상 표시(화면 문구). 규칙 데이터에 없는 규칙은 규칙명을 그대로 쓴다.
const rule_tags: Record<string, string> = { sg_meat_fat_small_amount: "육류·유지", sg_processed_egg: "가공란", sg_rte_heating: "섭취 전 가열", eu_composite: "COMP" };
const common_tag = "질문 공통";
// 자료명에서 반복되는 기관명 접두사를 빼 짧게 보인다(링크·절·확인일은 그대로).
const short_source_name = (name: string) => name.replace(/^싱가포르 식품청\(SFA\) · /, "").replace(/^EU 집행위원회 · /, "");

function group_sources(uses: (SourceUse & { url: string })[]): SourceGroup[] {
  const groups = new Map<string, SourceGroup>();
  for (const { url, ...use } of uses) {
    const group = groups.get(url) ?? { url, name: "", uses: [] };
    const same = group.uses.find((item) => item.key === use.key);
    if (same) same.tags = [...new Set([...same.tags, ...use.tags])];
    else group.uses.push({ ...use, tags: [...use.tags] });
    groups.set(url, group);
  }
  for (const group of groups.values()) {
    const names = [...new Set(group.uses.map((use) => use.name))];
    // 한 주소의 절이 여럿이면 자료명의 공통 앞부분(예: ‘일반 식품 분류’)을 링크 이름으로 쓴다.
    let common = names[0];
    for (const name of names.slice(1)) { let i = 0; while (i < common.length && common[i] === name[i]) i++; common = common.slice(0, i); }
    common = common.replace(/[\s·(]+$/, "");
    group.name = names.length > 1 && common.length >= 4 ? common : names.join(" / ");
  }
  return [...groups.values()];
}

function SourceSection({ groups, tag, children }: { groups: SourceGroup[]; tag: ReactNode; children?: ReactNode }) {
  return <section className={styles.evidence_source_block} aria-label="공식 출처" data-evidence-sources>
    <h5>공식 출처 {tag}</h5>
    <ul className={styles.evidence_sources}>{groups.map((group) => <li key={group.url} className={styles.evidence_source} data-source-url={group.url}>
      <a href={group.url} target="_blank" rel="noreferrer" data-why-source>{group.name} ↗</a>
      {group.uses.map((use) => <p key={use.key} data-source-use={use.key}>
        <span className={styles.source_tags}>{use.tags.map((item) => <span key={item} data-source-tag>{item}</span>)}</span>
        {group.uses.length > 1 && use.name !== group.name && <b>{use.name} · </b>}
        {use.section && <>{use.section} · </>}확인일 <time dateTime={use.checked_on}>{use.checked_on}</time>
      </p>)}
    </li>)}</ul>
    {children}
  </section>;
}

function RuleCard({ id, title, picked, verdict, children }: { id: string; title: string; picked: boolean; verdict: Verdict; children: ReactNode }) {
  return <section className={styles.evidence_rule} data-why-rule={id} data-verdict={verdict.status}>
    <h5>{title}{picked && <small className={styles.evidence_picked}>이 질문에 쓰인 규칙</small>}</h5>
    <p className={styles.evidence_status} aria-live="polite"><span className={styles.verdict} data-status={verdict.status}>{verdict.status}</span> {verdict.title}</p>
    <div className={styles.evidence_items}>{children}</div>
  </section>;
}

// 싱가포르 규칙 질문: 확인하려는 사실과, 이 사실을 쓰는 규칙마다 지금 판정·이유, 답에 따라 달라지는 준비·확인 항목(필요 조건·담당·시점).
// 모두 규칙 데이터(sg_rules.ts)에서 가져온다. AI가 쓴 문장은 여기에 쓰지 않는다.
function sg_rule_guide(question: Question, product: ReviewProduct, statuses: Record<string, Verdict>, picked_rule?: string): QuestionGuide {
  const reference = sg_reference_for(product);
  const { facts: sg_facts, rules: sg_rules, sources: sg_sources } = reference;
  const fact = sg_facts[question_fact(product, question.id)!.fact];
  const rules = sg_rules.filter((rule) => rule.facts.includes(fact.id));
  const tag = <OfficialTag label={fact.id === sg_heating_purpose ? "싱가포르 식품규정" : undefined} />;
  const use_of = (id: string, tags: string[]) => {
    const source = sg_sources[id];
    return { key: id, url: source.url, name: short_source_name(source.title), section: source.section, checked_on: source.checked_on, tags };
  };
  const uses = rules.flatMap((rule) => {
    const docs = rule.documents.filter((doc) => fact.affects.includes(doc.id));
    // 규칙이 쓰는 출처 = 이 답으로 달라지는 서류의 출처 + 이 질문(사실)의 분류 근거 중 규칙이 참조하는 것(rule.sources).
    // 예: 가공란 규칙은 서류 출처 외에 분류표(Eggs / Processed Eggs)를 분류 근거로 쓴다. 표시는 출처 ID(절) 단위로 붙는다.
    const from_docs = docs.flatMap((doc) => doc.source_ids);
    const basis = fact.source_ids.filter((id) => rule.sources.includes(id));
    return [...new Set([...from_docs, ...basis])].map((id) => use_of(id, [rule_tags[rule.id] ?? rule.title]));
  });
  // 질문(사실) 자체의 근거. 규칙 출처와 같은 자료면 같은 줄에 ‘질문 공통’을 더한다.
  const all = [...uses, ...fact.source_ids.map((id) => use_of(id, [common_tag]))];
  const cards = rules.map((rule) => {
    const docs = rule.documents.filter((doc) => fact.affects.includes(doc.id));
    // 필요 조건(required_when)이 ‘같음’이면 앞 항목과 같은 조건이다. 조건별로 묶어 조건을 먼저 보인다.
    const by_when: { when: string; docs: typeof docs }[] = [];
    for (const doc of docs) {
      if (doc.required_when === "같음" && by_when.length) by_when[by_when.length - 1].docs.push(doc);
      else by_when.push({ when: doc.required_when, docs: [doc] });
    }
    return <RuleCard key={rule.id} id={rule.id} title={rule.title} picked={rule.id === picked_rule} verdict={statuses[rule.id] ?? { status: "—", title: "" }}>
      <h6>적용 시 준비·확인 항목</h6>
      {by_when.length ? by_when.map((part) => <div key={part.docs[0].id} className={styles.evidence_when}>
        <p className={styles.evidence_condition}>필요 조건 · {part.when}</p>
        <ul className={styles.evidence_docs}>{part.docs.map((doc) => <li key={doc.id} data-why-doc={doc.id}>
          <strong>{doc.name}</strong>
          <small>{doc.owner} · {doc.timing}{doc.kind === "prep" ? " · 준비 업무" : ""}</small>
        </li>)}</ul>
      </div>) : <p className={styles.note}>이 답으로 달라지는 항목은 없어요. 이어지는 질문의 답으로 정해져요.</p>}
    </RuleCard>;
  });
  return {
    title: <>왜 이걸 묻나요? {tag}</>, reason: fact.why, evidence: fact.evidence, sources: fact.source_ids.map(id => sg_source_link(id, reference)),
    panel_title: <>근거 · {fact.label} {tag}</>,
    details: <>
      <p data-why-fact={fact.id}><b>확인하려는 사실</b> · {fact.ask}</p>
      <div className={styles.evidence_rules}>{cards}</div>
      <SourceSection groups={group_sources(all)} tag={tag} />
    </>,
  };
}

function fr_rule_guide(id: string, comp: ReturnType<typeof fr_comp_finding>, reference: FrReference): QuestionGuide {
  const { eu_composite_source, eu_composite_table, eu_composite_qna, eu_residue_source } = reference.sources;
  const eu_source_links = [
    { id: "eu_composite_source", ...eu_composite_source }, { id: "eu_composite_table", ...eu_composite_table }, { id: "eu_composite_qna", ...eu_composite_qna },
  ];
  const key = fr_question_kind(id);
  const residue = key === "residue" ? [eu_residue_source] : [];
  const groups = group_sources([eu_composite_source, eu_composite_table, eu_composite_qna, ...residue].map((source) => ({
    key: source.url, url: source.url, name: short_source_name(source.name), checked_on: source.checked_on, tags: [rule_tags.eu_composite],
  })));
  return {
    title: <>왜 이걸 묻나요? <OfficialTag label="EU 공식 규칙" /></>, ...reference.answer_guide[key],
    sources: key === "residue" ? [{ id: "eu_residue", ...eu_residue_source }, ...eu_source_links] : eu_source_links,
    panel_title: <>근거 · EU 복합식품 규칙 <OfficialTag label="EU 공식 규칙" /></>,
    details: <>
      <div className={styles.evidence_rules}>
        <RuleCard id="eu_composite" title="EU 복합식품 반입 증명(COMP·사적증명서·TRANSIT-COMP)" picked={false} verdict={comp}>
          <h6>판정 근거</h6>
          <p>{reference.why[key]}</p>
        </RuleCard>
      </div>
      <SourceSection groups={groups} tag={<OfficialTag label="EU 공식 규칙" />}>
        <p className={styles.note} data-unverified><small>원문 미대조: {reference.unverified.map((item) => item.name).join(", ")}</small></p>
      </SourceSection>
    </>,
  };
}

// 질문 안내에 쓰는 지금 판정들(국가·제품·답). 화면과 회귀 시험(tests/regulations_evidence_sources_test.mts)이 같은 값을 쓴다.
export function question_finding(country: Country, product: ReviewProduct, answers: Answers, texts: Texts) {
  const steam = steam_answer(product, answers);
  return {
    country, product, steam, code: classification(product, steam, country.code), animal: animal_finding(product, answers, country.code === "sg"),
    sfa: country.code === "sg" ? sfa_meat_fat_finding(product, answers) : null, egg: country.code === "sg" ? sg_processed_egg_finding(product, answers) : null,
    comp: country.code === "fr" ? fr_comp_finding(product, answers, texts) : null,
  };
}

export function question_guide({ question, answer, picked_rule, steam, country, product, code, animal, sfa, egg, comp }: {
  question: Question; answer?: Answer; picked_rule?: string; steam?: Answer; country: Country; product: ReviewProduct;
  code: ReturnType<typeof classification>; animal: ReturnType<typeof animal_finding>;
  sfa: ReturnType<typeof sfa_meat_fat_finding> | null; egg: ReturnType<typeof sg_processed_egg_finding> | null;
  comp: ReturnType<typeof fr_comp_finding> | null;
}): QuestionGuide {
  const reference = product.fr_reference ?? bundled_fr_reference;
  const eu_composite_source = reference.sources.eu_composite_source;
  if (product.steam_parts.some((part) => steam_question_id(product, part) === question.id)) return {
    title: <>{country.name} · 가공 상태별 후보 <DemoTag /></>,
    reason: "떡의 증숙 여부로 가공 상태별 시연 후보를 좁혀요.", evidence: "해당 떡의 공장 증숙 기록·제조사 회신",
    sources: [{ id: `classification_${country.code}`, ...classification_source(country, product) }],
    panel_title: <>근거 · {country.name} 가공 상태별 후보 <DemoTag /></>,
    details: <><Candidates reply={steam} /><p>{code.title}</p></>,
  };
  if (country.code === "sg" && sfa && egg && is_sg_rule_question(product, question.id)) {
    const statuses: Record<string, Verdict> = { sg_meat_fat_small_amount: sfa, sg_processed_egg: egg };
    if (question.id === sg_heating_purpose) {
      const row = sg_heating_row(product, { [sg_heating_purpose]: answer });
      if (row) statuses[row.id] = { status: row.status, title: row.reason };
    }
    return sg_rule_guide(question, product, statuses, picked_rule);
  }
  if (is_fr_question(question.id) && comp) return fr_rule_guide(question.id, comp, reference);
  return {
    title: <>동물성 원료 관련 서류 <DemoTag /></>,
    reason: "동물성 원료가 있는지에 따라 이어서 확인할 원료와 서류가 달라져요.", evidence: "원료 명세서·원재료 표시·공급처 회신",
    sources: country.code === "sg" ? [sg_source_link("sfa_classification_faq", sg_reference_for(product))] : [{ id: "eu_composite_source", ...eu_composite_source }],
    panel_title: <>근거 · 동물성 원료 관련 서류 <DemoTag /></>,
    details: <>
      {answer && <p className={styles.evidence_status} aria-live="polite"><strong>{animal.status}</strong> · {animal.reason}</p>}
      <p>{product.hs6 ? "현지 세부 후보는 별도 확인이 필요해요." : hs_country_notice[country.code]}</p>
      {sfa && <p>싱가포르에서는 ‘있어요’라고 답하면 육류·동물성 유지인지 이어서 물어요. SFA 평가 대상인지 가르는 정보예요.</p>}
      {comp && <>
        <p>프랑스에서는 ‘있어요’라고 답하면 가공 동물성 제품인지 이어서 물어요. EU 복합식품 공식 증명서(COMP) 필요 여부를 가르는 정보예요.</p>
        <a href={eu_composite_source.url} target="_blank" rel="noreferrer">{eu_composite_source.name} ↗</a>
      </>}
    </>,
  };
}

export function QuestionAside({ guide, open, toggle }: { guide: QuestionGuide; open: boolean; toggle: () => void }) {
  return <aside className={styles.aside} aria-label="질문 이유와 답변 근거">
    <h4>{guide.title}</h4>
    <div className={styles.answer_evidence}>
      <strong>확인 목적</strong>
      <p>{guide.reason}</p>
    </div>
    <div className={styles.answer_evidence}>
      <strong>답변 참고 자료</strong>
      <p>{guide.evidence}</p>
    </div>
    <div className={styles.answer_evidence}>
      <strong>공식 출처</strong>
      <ul className={styles.aside_sources}>{guide.sources.map((source) => <li key={source.id}>
        <a href={source.url} target="_blank" rel="noreferrer" data-aside-source={source.id}>{source.name} ↗</a>
      </li>)}</ul>
    </div>
    <button type="button" id={ids.evidence_toggle} className={styles.evidence_toggle} aria-expanded={open} aria-controls={ids.evidence_panel}
      onClick={toggle}>{open ? "관련 서류와 판정 근거 접기" : "관련 서류와 판정 근거 펼치기"}<span aria-hidden="true">{open ? "▲" : "▼"}</span></button>
  </aside>;
}

// 근거 패널: 질문 카드 바로 아래, 카드 전체 너비. 접혀 있으면 hidden으로 두어 aria-controls 대상은 늘 문서에 있다.
export function EvidencePanel({ guide, open, close }: { guide: QuestionGuide; open: boolean; close: () => void }) {
  return <section id={ids.evidence_panel} className={styles.evidence_panel} aria-labelledby={ids.evidence_title} hidden={!open} data-evidence-panel>
    <div className={styles.evidence_head}>
      <h4 id={ids.evidence_title} tabIndex={-1}>{guide.panel_title}</h4>
      <button type="button" onClick={close} data-evidence-close>닫기</button>
    </div>
    {open && guide.details}
  </section>;
}

// 검토 중에 보는 기본 선적서류 미리보기. 체크리스트의 같은 행(basic_documents)을 간단히 보여줄 뿐 검토 단계·답은 바꾸지 않는다.
export function BasicDocsPreview({ country, fr_reference, sg_reference, close }: { country: Country; fr_reference?: FrReference; sg_reference?: SgReference; close: () => void }) {
  return <div id={ids.docs_panel} className={styles.basic_docs} role="region" aria-labelledby={`${ids.docs_panel}_title`}>
    <h4 id={`${ids.docs_panel}_title`}>기본 선적서류 · 제품 특성 답과 관계없이 준비해요</h4>
    <ul>{basic_documents(country, fr_reference, sg_reference).map((row) => <li key={row.id} data-basic-doc={row.id}>
      <strong>{row.name}</strong>
      <span className={styles.basic_docs_meta}><span className={styles.badge_pending} data-status={row.status}>{row.status}</span> {row.owner} · {row.timing}</span>
      <p>{row.reason}</p>
      <a href={row.source.url} target="_blank" rel="noreferrer">{row.source.name} ↗</a>
    </li>)}</ul>
    <p className={styles.note}>미리보기만 보여줘요. 동물성 원료·국가별 서류를 포함한 전체 체크리스트는 위의 ③ 체크리스트 탭에서 언제든 볼 수 있어요.</p>
    <div className={styles.actions}><button type="button" onClick={close}>미리보기 닫기</button></div>
  </div>;
}

// 제품 특성 카드. 한 카드에 한 질문만 보이고 ‘이전’·‘다음’으로 카드 내용만 바뀐다(카드 id는 그대로).
// 선택지를 고르거나 글자를 입력해도 넘어가지 않는다. 다음 질문으로는 ‘다음’(마지막은 ‘체크리스트 보기’)으로만 간다.
// 질문 제목과 그 아래 안내(TitleView)는 question_title.ts가 정한다. ai: AI가 고른 다음 질문, default: AI 선택에 실패해 기본 질문을 쓴 다음 질문.
// 싱가포르 AI가 ②의 첫 질문을 고르는 동안의 대기 카드. 응답(실패 시 기본 질문)이 오면 같은 자리(카드 id)에 질문 카드가 그려진다.
export function QuestionWaitingCard({ docs_toggle, docs_panel, status }: { docs_toggle: ReactNode; docs_panel: ReactNode; status: ReactNode }) {
  return <div id={ids.card} className={styles.card} data-question-waiting role="status">
    <h3 id={ids.card_title} tabIndex={-1} className={styles.card_title}>다음 질문을 고르는 중입니다.</h3>
    <p className={styles.note}>싱가포르 공식 규칙을 바탕으로 이 제품에 먼저 확인할 질문을 고르고 있어요. 고르면 이 자리에 바로 보여요. 응답이 늦거나 실패하면 규칙 순서의 기본 질문을 보여요.</p>
    <div className={`${styles.actions} ${styles.flow_actions}`}>{docs_toggle}</div>
    {/* 카드 본문·버튼 → 기본 서류 미리보기(열렸을 때) → 계정 연결 미설정 안내(마지막) */}
    {docs_panel}
    {status}
  </div>;
}

export function QuestionCard({ question, position, answer, texts, view, last, guide, finding, set_input, previous, next, waiting_next, docs_toggle, docs_panel, status }: {
  question: Question; position: string; answer?: Answer; texts: Texts; view: TitleView; last: boolean; guide: boolean; waiting_next: boolean;
  finding: Omit<Parameters<typeof question_guide>[0], "question" | "answer" | "picked_rule">;
  set_input: (update: (old: ReviewInput) => ReviewInput, kind?: "text") => void; previous: () => void; next: () => void;
  docs_toggle: ReactNode; docs_panel: ReactNode; status: ReactNode;
}) {
  // 답하는 순간 화면에 보인 제목(AI 문장이면 대상 자리 템플릿도). 답이 실제로 바뀔 때만 저장된다(review_input.ts apply_choice).
  const wording: ShownWording = { text: view.title, by: view.source, ...(view.template ? { template: view.template } : {}) };
  // 근거 패널 펼침. 질문·국가가 바뀌면(이전으로 돌아온 경우 포함) 접힌 상태로 시작한다(렌더 중 상태 조정).
  // 제품 전환·단계 전환은 이 카드가 다시 만들어지므로 접힌다. 같은 질문에서 답을 바꾸면 열린 채 판정만 바뀐다.
  const guide_key = `${finding.country.code}:${question.id}`;
  const [evidence, set_evidence] = useState({ key: guide_key, open: false });
  if (evidence.key !== guide_key) set_evidence({ key: guide_key, open: false });
  const evidence_open = evidence.key === guide_key && evidence.open;
  const opened = useRef(false);
  useEffect(() => {
    if (!opened.current) return;
    opened.current = false;
    show_evidence_title();
  });
  function toggle_evidence() {
    opened.current = !evidence_open;
    set_evidence({ key: guide_key, open: !evidence_open });
  }
  function close_evidence() {
    set_evidence({ key: guide_key, open: false });
    return_focus(ids.evidence_toggle);
  }
  const guide_view = question_guide({ question, answer, picked_rule: view.pick?.rule_id, ...finding });
  return <><div id={ids.card} data-question={question.id} className={`${styles.card} ${styles.question_block}`} data-answered={!!answer}>
    <div className={styles.columns}>
      <div>
        <p className={styles.kicker} data-question-position>{position} · {question.label}{!answer && <span className={styles.unanswered_tag}>미답</span>}</p>
        <h3 id={ids.card_title} tabIndex={-1} className={styles.card_title} data-wording={view.source} data-wording-recorded={view.recorded ? "" : undefined}>{view.title}</h3>
        {view.notice && view.pick && <p className={styles.wording_notice} data-pick-by={view.notice} data-pick-rule={view.pick.rule_id}
          data-pick-fact={view.pick.fact_id} data-pick-target={view.pick.target} data-pick-source={view.pick.source_id}>
          {view.notice === "ai" ? <><a href={sg_reference_for(finding.product).sources[view.pick.source_id].url} target="_blank" rel="noreferrer">{question.id === sg_heating_purpose ? "싱가포르 식품규정" : "SFA 공식 근거"}</a>에 따라 AI가 고른 다음 질문이에요.{view.reviewed ? " 질문 문장은 검토된 기본 문구를 써요." : ""} </>
            : <>AI가 다음 질문을 고르지 못해 규칙 순서의 기본 질문을 보여요. 그대로 답할 수 있어요. </>}
        </p>}
        {guide && <p role="status" className={styles.flow_guide} data-flow-guide>결과를 열기 전에 답하지 않은 질문이 있어 이 질문으로 안내했어요. 바로 확인할 수 없으면 ‘모름’이나 ‘확인할게요’를 골라도 돼요.</p>}
        <p className={styles.note}>{question.help}</p>
        <fieldset key={question.id} className={styles.question} aria-labelledby={`${ids.card_title} q_${question.id}_legend`}>
          <legend id={`q_${question.id}_legend`}>답변 선택</legend>
          <div className={styles.options}>
            {question.options.map((option) => <label key={option.value}>
              <input type="radio" name={question.id} value={option.value} checked={answer === option.value}
                onChange={() => set_input((old) => apply_choice(old, question.id, option.value, wording))} />
              <span>{option.label}</span>
            </label>)}
          </div>
        </fieldset>
        {question.inputs?.filter((item) => !item.when || (answer && item.when.includes(answer))).map((item) => <label key={item.id} className={styles.text_input}>
          <span>{item.label}</span>
          {item.choices
            ? <select id={`input_${item.id}`} name={item.id} value={item.choices.some((choice) => choice.value === (texts[item.id] ?? "")) ? texts[item.id] ?? "" : ""}
              onChange={(event) => { const value = event.currentTarget.value; set_input((old) => apply_text(old, item.id, value), "text"); }}>
              {item.choices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
            </select>
            : <input type="text" id={`input_${item.id}`} name={item.id} value={texts[item.id] ?? ""} placeholder={item.placeholder}
              onChange={(event) => { const value = event.currentTarget.value; set_input((old) => apply_text(old, item.id, value), "text"); }} />}
          {item.help && <small>{item.help}</small>}
        </label>)}
      </div>
      <QuestionAside guide={guide_view} open={evidence_open} toggle={toggle_evidence} />
    </div>
    <div className={`${styles.actions} ${styles.flow_actions}`}>
      {docs_toggle}
      <button type="button" data-flow="previous" onClick={previous}>이전</button>
      <button type="button" className={styles.primary} data-flow="next" disabled={!answer || waiting_next}
        aria-describedby={answer ? undefined : `${ids.card}_need`} onClick={next}>{answer && waiting_next ? "다음 질문을 고르는 중…" : last ? "체크리스트 보기" : "다음"}</button>
    </div>
    {/* 답을 고르면 안내는 숨기되 자리는 남겨 카드 높이(페이지 끝의 스크롤 위치)가 바뀌지 않게 한다. */}
    <p id={`${ids.card}_need`} className={styles.flow_need} data-hidden={!!answer} aria-hidden={!!answer}>답을 고르면 다음으로 갈 수 있어요. 바로 확인할 수 없으면 ‘확인할게요’나 ‘모름’을 골라도 돼요.</p>
    {/* 카드 본문·버튼 → 기본 서류 미리보기(열렸을 때) → 계정 연결 미설정 안내(마지막). ‘관련 서류와 판정 근거’ 패널은 카드 밖(EvidencePanel). */}
    {docs_panel}
    {status}
  </div>
  <EvidencePanel guide={guide_view} open={evidence_open} close={close_evidence} /></>;
}

// 제품 코드별로 마운트를 유지해 답변·진행 단계·보던 질문·필터를 보관하고, 현재 열어 둔 제품만 화면에 그린다.
// register: 단계 탭 클릭·제품 전환 명령을 받을 함수를 화면에 등록한다(화면의 이벤트 처리 안에서 바로 부른다).
// entry: 이 제품으로 전환한 마지막 명령. 검토가 아직 없을 때(제품 정보를 불러오는 중) 전환됐으면, 진행 초안을 불러온 뒤 이 명령으로 진입 단계를 정한다.
// report: 지금 단계와 탭 요약을 화면에 알린다. user_step: 카드 버튼(‘다음’·‘이전’ 등)으로 사용자가 단계를 옮겼음을 알린다.
// user_edit: 사용자가 답·글자 입력을 바꿨음을 알린다(이후 제품 전환은 보던 단계 기준).
// 계정에 저장하지 않는 화면(비로그인·계정 연결 미설정)의 준비 완료 체크 보관소(제품코드 → 국가별 체크). 검토 화면(selected_products.tsx)이
// 계정마다 하나 만들어 넘긴다. ‘새 검토 시작’처럼 제품 정보를 다시 불러와 이 검토가 새로 만들어져도 같은 화면 안에서는 이 값으로 이어 간다.
// DB·브라우저 저장소에는 쓰지 않는다(새로고침하면 사라진다). 로그인 사용자는 진행 초안에서 복원하므로 쓰지 않는다.
export type ReadySession = Map<string, ReadyByCountry>;

export function RegulationReview({ country, product, active, reload_detail, sg_view, retry_hs, picks, account, entry, register, report, user_step, user_edit, ready_session }: {
  country: Country; product: ReviewProduct; active: boolean; reload_detail: () => void; sg_view: SgHsView; retry_hs: () => void;
  picks: SgPickStore; account: ReviewAccount; entry: StepCommand | null;
  register: (code: string, handler: (command: StepCommand) => void) => () => void; report: (value: StepReport) => void; user_step: () => void;
  user_edit: () => void; ready_session?: ReadySession;
}) {
  const [filter, set_filter] = useState<{ country: Country["code"]; value: ChecklistFilter } | null>(null);
  // 선택 답과 글자 입력(CN 코드·근거·최저온도). 변경은 review_input.ts의 함수로만 한다.
  const [input, set_input] = useState<ReviewInput>(empty_input);
  const { answers, texts } = input;
  // 진행 단계와 카드에 보이는 질문. 국가마다 따로 두고(처음 방문한 국가는 ①부터), 변경은 review_flow.ts·review_nav.ts의 함수로만 한다.
  // 답(input)은 국가 간에 공유한다.
  const [flows, set_flows] = useState<Partial<Record<Country["code"], ReviewFlow>>>({});
  const flow = flows[country.code] ?? start_flow;
  // ③ ‘준비 완료’ 체크(ready_checks.ts). 이 제품 검토 안에서 국가마다 따로 두고, 그 국가 초안에 함께 저장한다(답과 달리 국가 간 공유 없음).
  const [ready, set_ready_state] = useState<ReadyByCountry>(() => (account.mode === "ready" ? {} : ready_session?.get(product.code) ?? {}));
  // 체크 상태 변경. 계정에 저장하지 않는 화면이면 화면 보관소에도 바로 적는다(같은 이벤트에서 이 검토가 사라져도 남게).
  const set_ready = (next: ReadyByCountry) => {
    set_ready_state(next);
    if (account.mode !== "ready") ready_session?.set(product.code, next);
  };
  // 대상이 바뀐 서류의 체크 정리(ready_checks.ts prune_for): 답이 바뀌어 서류의 대상 구성품·봉지가 달라지면 그 서류의 기록을 지운다.
  // 모든 국가에 지금 답으로 적용한다(그 국가 ③을 열지 않았어도). 렌더 중 바로 갱신한다(React의 ‘렌더 중 상태 조정’). 지운 기록은 자동 임시 저장된다.
  const pruned_ready = prune_countries(product, input.answers, input.texts, ready);
  if (pruned_ready !== ready) set_ready(pruned_ready);
  const ready_now = pruned_ready[country.code] ?? no_ready;
  const [hs_notes, set_hs_notes] = useState<NotesByCountry>({});
  const notes_now = (hs_notes[country.code] ?? []).filter(note => !!product.hs6 && note.code.startsWith(product.hs6));
  const [docs_open, set_docs_open] = useState(false);
  // ① 후보 패널. 펼친 제품·국가·HS의 열쇠와 함께 둔다.
  const [hs_list, set_hs_list] = useState<SgHsListState & { view: HsView }>({ key: null, open: false, view: "all" });
  const hs_list_opened = useRef(false);
  // 첫 미답 질문으로 안내한 경우(그 국가·질문). 다음 이동에서 지운다.
  const [guide, set_guide] = useState<{ country: Country["code"]; id: string | null } | null>(null);
  // 이동 직후 한 번만 할 스크롤·초점. 렌더가 끝난 뒤 실행한다(AI 문구 도착 등 다른 렌더에는 아무것도 하지 않는다).
  const pending = useRef<RevealTarget | null>(null);
  // 단계 탭·제품 전환 명령을 처리하는 함수(렌더마다 effect에서 최신으로 바꾼다)와, 진행 초안을 불러오는 동안 온 제품 전환 명령.
  const handle = useRef<(command: StepCommand) => void>(() => {});
  const waiting_entry = useRef<StepCommand | null>(null);
  const latest = useRef<{ active: boolean; country: CountryCode; entry: StepCommand | null }>({ active, country: country.code, entry });
  // 지금 화면에 보이는 국가(안 보이면 null). 제품이나 국가를 바꿔 이 값이 바뀌면 그 단계의 맨 위를 보인다(초점은 옮기지 않음).
  const shown = useRef<string | null>(null);
  useEffect(() => {
    const key = active ? country.code : null;
    if (key !== shown.current) {
      shown.current = key;
      pending.current = null;
      if (key) reveal("view");
    } else {
      const to = pending.current;
      if (to && active) {
        pending.current = null;
        reveal(to);
      }
    }
  });
  // 계정 저장(진행 초안). 로그인한 사용자만. 이 제품의 국가별 초안을 처음 한 번 불러오고, 불러오는 동안에는 검토를 그리지 않아
  // 빈 첫 화면이 기존 초안을 덮어쓰지 않게 한다. 불러온 뒤에는 답·진행 위치가 바뀔 때마다 그 국가 초안을 자동 저장한다(draft_saver.ts).
  const store = account.mode === "ready" ? account : null;
  const [load, set_load] = useState<DraftLoad>(() => (store ? { status: "loading" } : { status: "off" }));
  const [evidence_load, set_evidence_load] = useState<EvidenceLoad>("loading");
  const [evidence_refresh, set_evidence_refresh] = useState(0);
  // 국가별로 마지막에 불러오거나 저장을 맡긴 초안(JSON). 같으면 다시 보내지 않는다.
  const known = useRef(new Map<CountryCode, string>());
  const draft_bases = useRef(new Map<CountryCode, string | null>());
  const replace_after_load = useRef<CountryCode | null>(null);
  const change_kind = useRef<"choice" | "text">("choice");
  useEffect(() => {
    if (!store || load.status !== "loading") return;
    let live = true;
    store.saver.settle(`${product.code}:`).then(() => (live ? store.store.load_drafts(product.code) : [])).then((loaded) => {
      if (!live) return;
      // 명시적으로 다시 불러온 국가만 교체한다. 조회가 실패하면 미저장 값과 버전도 그대로 남긴다.
      const replace = replace_after_load.current;
      if (replace && !loaded.some(row => row.country === replace && parse_draft(row.draft))) {
        set_load({ status: "failed" });
        return;
      }
      const { rows, bases } = draft_sources(loaded, code =>
        code === replace ? undefined : store.saver.unsent(`${product.code}:${code}`));
      const restored = restore_drafts(product, rows, replace ? loaded : undefined);
      if (replace) {
        // 증빙은 초안과 별도로 저장된다. 다른 창의 교체·해제를 확인하기 전까지 결과 저장을 막는다.
        set_evidence_load("loading");
        // 복구 전에 시작한 증빙 조회가 이미 진행 중이어도 그 응답을 폐기한다.
        set_evidence_refresh(value => value + 1);
        store.saver.discard_conflict(`${product.code}:${replace}`);
        for (const code of draft_countries) {
          if (code === replace) continue;
          const key = `${product.code}:${code}`;
          const pending = store.saver.unsent(key);
          if (pending) store.saver.update_unsent(key, refreshed_pending_draft(product, code, restored, pending, next_seq()));
        }
      }
      replace_after_load.current = null;
      draft_bases.current = bases;
      known.current.clear();
      remember_loaded(product, rows, restored, known.current);
      // 불러오는 동안 이 제품으로 전환했으면 불러온 진행 상태 위에서 진입 단계를 정한다(빈 ① 상태로 정하지 않는다).
      // 단, 그 명령이 생긴 제품·국가가 지금도 열려 있고 그 뒤 새 전환이 없을 때만(review_nav.ts entry_applies). 그사이 국가나 제품을 바꿨으면
      // 명령을 버리고 불러온 진행 상태를 그대로 보인다(다른 국가 초안을 ③ 등으로 바꿔 저장하지 않는다).
      const now = latest.current;
      const pending_entry = waiting_entry.current ?? (now.active ? now.entry : null);
      waiting_entry.current = null;
      set_input(restored.input);
      set_hs_notes(restored.hs_notes ?? {});
      set_ready_state(restored.ready); // 로그인 사용자(초안에서 복원): 화면 보관소는 쓰지 않는다
      set_flows(pending_entry?.kind === "enter"
        ? loaded_flows(restored.flows, pending_entry, { code: product.code, country: now.country, active: now.active, latest: now.entry })
        : restored.flows);
      shown.current = null;
      set_load({ status: "ready", resumed: restored.resumed, recheck: restored.recheck });
    }, (error) => {
      if (live && !(error instanceof AccountChangedError)) set_load({ status: "failed" });
    });
    return () => { live = false; };
  }, [store, load.status, product]);
  // 지금 답·진행 위치·준비 완료 체크를 국가별 초안으로 저장 대기열에 넣는다(바뀐 국가만).
  function persist(next_input: ReviewInput, next_flows: Partial<Record<CountryCode, ReviewFlow>>, next_ready: ReadyByCountry, kind: "choice" | "text", notes = hs_notes) {
    if (!store) return;
    for (const { country: code, payload } of changed_drafts(product, next_input, next_flows, known.current, next_ready, notes)) {
      // 순번(seq)과 이 페이지의 ID(client): 페이지를 떠날 때의 요청과 보내던 요청이 뒤바뀌어 도착해도 DB가 예전 값으로 덮지 않는다(마이그레이션 트리거).
      const ordered = { ...payload, seq: next_seq(), client: page_id, base_revision: draft_bases.current.get(code) ?? null };
      store.saver.schedule(`${product.code}:${code}`, (draft) => store.store.save_draft(product.code, code, draft), ordered, kind,
        (draft) => store.store.save_draft_on_exit(product.code, code, draft));
    }
  }
  useEffect(() => {
    if (!store || load.status !== "ready") return;
    persist(input, flows, ready, change_kind.current);
    change_kind.current = "choice";
  });
  // 제품·국가를 바꾸면 모아 두던 글자 입력을 바로 보낸다(마지막 입력이 그 초안에 남게).
  useEffect(() => {
    if (!store || !active) return;
    const key = `${product.code}:${country.code}`;
    return () => store.saver.flush(key);
  }, [store, active, product.code, country.code]);
  const save_key = `${product.code}:${country.code}`;
  const save_state = useSyncExternalStore(store ? store.saver.subscribe : no_subscribe,
    () => (store ? store.saver.state(save_key) : idle_save), () => idle_save);
  // ‘검토 결과 저장’. 같은 클릭의 중복 전송은 같은 요청 ID(한 건), 실패 후 ‘다시 시도’도 같은 요청 ID로 보낸다.
  // 서류별 증빙(evidence.ts). 로그인 사용자만. 이 제품의 내 증빙 목록을 한 번 불러오고, 올린 파일은 목록에 더한다.
  // 첨부·교체는 ‘준비 완료’ 체크와 판정을 바꾸지 않는다. 목록을 불러오지 못하면 지금 증빙을 알 수 없으므로 첨부 칸을 두지 않고,
  // 결과 저장도 막는다(result_save.ts result_block). 실패하면 ③의 ‘증빙 목록 다시 불러오기’로 다시 조회한다.
  const [evidence_files, set_evidence_files] = useState<EvidenceFile[]>([]);
  const [uploads, set_uploads] = useState<Record<string, EvidenceUpload>>({});
  const [removals, set_removals] = useState<ReadonlyMap<string, "busy" | "failed">>(new Map());
  function set_removal(key: string, status?: "busy" | "failed") {
    set_removals((old) => {
      const next = new Map(old);
      if (status) next.set(key, status); else next.delete(key);
      return next;
    });
  }
  useEffect(() => {
    if (!store || evidence_load !== "loading") return;
    let live = true;
    store.store.list_evidence(product.code).then((files) => {
      if (!live) return;
      set_evidence_files((local) => {
        // 파일 행은 추가만 되고 해제는 단방향이다. 재조회 중 끝난 다른 첨부·삭제도 유지한다.
        const merged = new Map(local.map((file) => [file.id, file]));
        for (const file of files) {
          if (!merged.get(file.id)?.detached) merged.set(file.id, file);
        }
        return [...merged.values()];
      });
      set_evidence_load("ready");
    }, (error) => {
      if (live && !(error instanceof AccountChangedError)) set_evidence_load("failed");
    });
    return () => { live = false; };
  }, [store, evidence_load, evidence_refresh, product.code]);
  const evidence_now = useMemo(() => current_evidence(evidence_files, product.code, country.code), [evidence_files, product.code, country.code]);
  const evidence_open = useEvidenceOpen(store?.store ?? null, { product_code: product.code, country: country.code });
  function send_upload(upload: EvidenceUpload) {
    if (!store) return;
    const key = upload_key(upload.country, upload.item.entry);
    set_uploads((old) => ({ ...old, [key]: { ...upload, status: "uploading", message: undefined } }));
    store.store.upload_evidence({ id: upload.id, product_code: product.code, country: upload.country, doc_key: upload.item.key, entry: upload.item.entry,
      file: upload.file, file_name: upload.name, mime_type: upload.mime_type }).then((file) => {
      set_evidence_files((old) => (old.some((item) => item.id === file.id) ? old : [...old, file]));
      set_uploads((old) => { const next = { ...old }; if (next[key]?.id === upload.id) delete next[key]; return next; });
    }, (error) => {
      if (error instanceof AccountChangedError) return;
      set_uploads((old) => (old[key]?.id === upload.id ? { ...old, [key]: { ...upload, status: "failed", message: "올리지 못했어요" } } : old));
    });
  }
  // 파일 고르기(첨부·교체). 같은 서류에 올리는 중이면 기다린다. 형식·크기가 맞지 않으면 올리지 않고 그 서류 옆에 이유를 보인다(다시 시도 없음).
  function attach_evidence(item: ReadyItem, file: File) {
    const key = upload_key(country.code, item.entry);
    if (uploads[key]?.status === "uploading" || removals.get(key) === "busy") return;
    const checked = check_evidence_file(file);
    if (!checked.ok) {
      set_uploads((old) => ({ ...old, [key]: { id: "", file, item, country: country.code, mime_type: "", status: "failed", name: file.name, message: checked.message, retryable: false } }));
      return;
    }
    set_removal(key);
    send_upload({ id: crypto.randomUUID(), file, item, country: country.code, mime_type: checked.type, status: "uploading", name: checked.name });
  }
  function retry_evidence(entry: string) {
    const upload = uploads[upload_key(country.code, entry)];
    if (upload?.status === "failed" && upload.retryable !== false) send_upload(upload);
  }
  const evidence_pending = new Map(Object.values(uploads).filter((upload) => upload.country === country.code).map((upload) => [upload.item.entry, upload] as const));
  const evidence_ready = !!store && evidence_load === "ready";
  async function detach_evidence(item: ReadyItem, file: { id: string }) {
    const key = upload_key(country.code, item.entry);
    if (!store || !evidence_ready || removals.get(key) === "busy" || uploads[key]?.status === "uploading") return;
    set_removal(key, "busy");
    set_uploads((old) => { const next = { ...old }; delete next[key]; return next; });
    try {
      await store.store.detach_evidence(file.id);
      set_evidence_files((old) => old.map((row) => row.id === file.id ? { ...row, detached: true } : row));
      set_removal(key);
    } catch (error) {
      if (!(error instanceof AccountChangedError)) {
        set_removal(key, "failed");
        // 응답만 유실됐을 수도 있다. 저장을 다시 허용하기 전에 서버 값을 대조한다.
        set_evidence_load("loading");
      }
    }
  }
  const removal_now = new Map<string, "busy" | "failed">();
  for (const [key, status] of removals) {
    if (key.startsWith(country.code + "|")) removal_now.set(key.slice(country.code.length + 1), status);
  }
  const removing_now = [...removal_now.values()].includes("busy");
  const evidence_notice = !store ? (account.mode === "signed_out" ? "증빙 첨부는 로그인한 계정에서 쓸 수 있어요." : "계정 연결이 없어 증빙을 첨부할 수 없어요.")
    : evidence_load === "failed" ? "증빙 목록을 불러오지 못해 지금은 첨부하거나 결과를 저장할 수 없어요."
    : evidence_load === "loading" ? "증빙 목록을 불러오는 중이에요." : undefined;
  const reload_evidence = () => set_evidence_load("loading");
  // 결과 저장 상태는 국가마다 따로(result_save.ts ResultSaves). 응답은 요청을 시작한 국가에만 넣는다. 보내는 중 표시도 국가별.
  const [result_saves, set_result_saves] = useState<ResultSaves>({});
  const result_save = save_of(result_saves, country.code);
  // 내 검토 이력에서 ③이 표시 중인 결과를 지우면 그 국가의 ‘저장됨’ 안내를 거둔다(다른 결과를 지우면 그대로, result_save.ts forget_deleted).
  useEffect(() => on_result_deleted((id) => set_result_saves((old) => forget_deleted(old, id))), []);
  const result_busy = useRef(new Set<CountryCode>());
  // ‘검토 결과 저장’을 눌러 연 이력 제목 입력(2026-12-09). 연 국가에서만 보이고, 국가를 바꾸거나 ‘새 검토 시작’을 누르면 닫는다.
  // initial은 연 순간의 기본 제목(제품명 · 수출국명 · 그날 날짜)이다.
  const [title_form, set_title_form] = useState<{ country: CountryCode; initial: string } | null>(null);
  // 국가를 떠나는 순간 연 제목 입력을 닫는다(2026-12-09 후속). 돌아와도 다시 열리지 않고, 버튼을 눌러야 그때의 기본 제목으로 새로 연다.
  // 제목 입력만 닫는다: 국가별 검토 초안·결과 저장 상태(실패한 저장의 ‘다시 시도’ 포함)는 그대로다.
  if (title_form && title_form.country !== country.code) set_title_form(null);
  // 싱가포르 ‘다음 질문’: 지금 제품·답의 익명 사실표로 서버에 요청한다(제품코드 + 사실표가 키, 제품 간에 섞지 않음).
  // 서버가 관련 규칙 후보와 열린 사실을 찾고, 모델이 그중 하나를 골라 질문을 쓴다. 실패하면 규칙 순서의 기본 질문.
  // 진행 초안을 불러오는 동안에는 요청하지 않는다(불러온 답으로 사실표가 바뀌므로).
  const sg = country.code === "sg";
  const sheet = build_fact_sheet(product, answers);
  const open = sg ? open_facts(sheet) : [];
  const request_pick = account.mode === "ready" && open.length > 0 && !only_heating_question(open);
  const pick_key = `${product.code}|${sheet_signature(sheet)}`;
  const pick_state = useSgPick(picks, pick_key, sheet,
    active && request_pick && load.status !== "loading");

  // 국가별 질문. 답에 따라 이어지는 질문(SFA·COMP)이 목록에 더해지고, 국가를 바꾸면 그 나라의 질문으로 다시 계산한다.
  const questions = review_questions(product, country.code, answers);
  const unanswered = questions.filter((question) => !answers[question.id]);
  // 지금 본문에 그리는 단계(2안: 한 단계만). ② 탭을 눌러 첫 질문을 기다리는 중이어도 ②.
  const stage: FlowStage = flow.view;
  // 후보 목록 패널은 이 제품이 화면에 보이고 ① 단계일 때만 열린다. 제품·국가·HS가 바뀌거나 단계를 떠나면 접힌 상태로 돌아간다
  // (렌더 중 상태 조정). 그래서 다시 돌아와도 이전에 펼친 목록이 따라오지 않는다.
  const fr_hs = country.code === "fr" && active && stage === "hs" ? product.hs6 : null;
  const fr_candidates = useRequests(fr_hs ? [fr_hs] : [], request_fr_cn);
  const fr_response = fr_hs ? fr_candidates.results.get(fr_hs) : undefined;
  const fr_rows = fr_response?.status === "ready" ? fr_response.value : undefined;
  const sg_catalog = sg && "candidates" in sg_view && sg_view.hs6 === product.hs6 ? sg_view : null;
  const official_rows = sg_catalog?.candidates ?? fr_rows;
  const catalog = fr_rows ? { country: "fr" as const, rows: fr_rows }
    : sg_catalog ? { country: "sg" as const, view: sg_catalog } : null;
  const hs_list_key = fr_rows?.length ? `fr:${product.code}:${fr_hs}`
    : sg_catalog && sg_hs_list_key(country.code, product.code, sg_catalog);
  const can_compare = account.mode === "ready";
  const selection = can_compare ? { notes: notes_now, change: change_candidate } : undefined;
  const hs_scope = hs_list_key && active && stage === "hs" ? JSON.stringify([account.key, hs_list_key, product.updated_at]) : null;
  const comparison = useHsComparison(can_compare ? hs_scope : null, country.code, product.code, product.hs6);
  const hs_list_now = sg_hs_list_open(hs_list, hs_scope, active && stage === "hs");
  if (hs_list.open && !hs_list_now) set_hs_list({ ...hs_list, open: false });
  const hs_buttons: HsToggleProps = {
    ids: sg_hs_ids, active_view: hs_list_now ? hs_list.view : null,
    toggle: toggle_hs_list, selected: notes_now.length,
    ai_status: !can_compare ? "disabled" : comparison.loading ? "loading" : comparison.result ? "ready" : "idle",
  };
  // 지금 고른 다음 질문(싱가포르). 응답 전이면 null이고 ‘다음’을 잠시 막는다. 요청 실패면 같은 규칙 순서의 기본 질문(default_pick).
  const local_default = (reason: string) => {
    const pick = default_pick(sheet);
    return pick ? { pick, by: "default" as const, fallback: reason } : null;
  };
  const chosen = !request_pick ? null
    : pick_state.status === "ready" ? (pick_state.result.status === "ok" ? pick_state.result : local_default("done_mismatch"))
      : pick_state.status === "failed" ? local_default("request_failed") : null;
  // 비로그인·로컬 시연 또는 가열 목적 단독 질문은 규칙 순서의 첫 질문을 즉시 연다.
  const local_first = !request_pick ? open[0] : undefined;
  const chosen_id = local_first ? fact_question_id(product, local_first.fact, local_first.target)
    : chosen ? fact_question_id(product, chosen.pick.fact_id, chosen.pick.target) : null;
  const pick_waiting = request_pick && pick_state.status === "waiting";
  // 다음으로 열 질문: 규칙 밖 미답 질문(시연 증숙 질문)이 있으면 그 질문, 아니면 고른 다음 질문. 프랑스는 목록 순서(undefined).
  const other_open = questions.find((item) => !answers[item.id] && !is_sg_rule_question(product, item.id));
  const next_id = !sg ? undefined : other_open ? other_open.id : chosen_id ?? null;
  // ②에 보이는 진행 상태(review_nav.ts shown_flow). 질문을 본 적 없이 ②를 열었으면(③을 먼저 미리 본 경우 포함) ①의 ‘다음’과 같은 첫 질문,
  // 싱가포르 AI가 첫 질문을 고르는 중이면 null(‘질문을 고르는 중’ 카드). 응답(실패 시 기본 질문)이 오면 다시 누르지 않아도 그 질문을 보인다.
  // 이 상태는 답하거나 카드 버튼을 누를 때 진행 상태로 확정한다(change_input·go).
  const waiting_first = pick_waiting && !other_open;
  const view_flow = shown_flow(flow, questions, answers, next_id, waiting_first);
  const card_flow = view_flow ?? flow;
  const index = view_flow ? current_index(view_flow, questions) : -1;
  const question = index >= 0 ? questions[index] : undefined;
  // 방문 기록에 이미 연 다음 질문이 있으면(‘이전’으로 돌아온 경우) AI 응답을 기다리지 않는다.
  const waiting_next = !!pick_waiting && !other_open && needs_pick(card_flow, questions, answers);
  // 제목과 그 아래 안내. ③의 미답 질문 버튼은 제목 글자만 쓰고 안내·링크는 넣지 않는다.
  const title_of = (item: Question): TitleView => question_title(item, input, chosen, chosen_id, product);
  const answered = questions.length - unanswered.length;
  // 증숙 여부: 제품 관리 확인값이 있으면 그 값(가공 상태 후보에만 사용)
  // steam: 증숙 질문 옆 가공 상태 후보에 쓰는 구성품 전체의 증숙 답(#23, steam_answer).
  const finding = question_finding(country, product, answers, texts);
  const { steam, code } = finding;
  const official = classification_source(country, product);
  const href = workspace_href(`/products/${encodeURIComponent(product.code)}`, country);
  // HS 미등록과 ‘코드가 있지만 확인 필요’를 구분한다. 어느 쪽이든 ‘다음’으로 제품 특성 질문을 시작할 수 있다.
  const hs_state = hs_stage(product);
  const hs_badge = { confirmed: "제품 HS 6자리 확인됨", needs_check: "코드 있음 · 확인 필요", missing: "HS 미등록" }[hs_state];
  const hs_title = {
    confirmed: "제품에 저장된 HS 코드로 1차 검토했습니다.",
    // 국가 공통 제목. 자동 조회 보류는 싱가포르 HS 카드(조회 대기)에서만 말한다.
    needs_check: "등록된 HS 코드가 아직 확인되지 않았어요",
    missing: "HS 6자리 미등록",
  }[hs_state];
  const hs_note = product.hs.kind === "registered"
    ? (product.hs6 ? `${product.name} · 한국 → ${country.name}`
      : `${product.name}에 HS ${product.hs.value}가 등록돼 있지만 아직 확인된 코드가 아니에요. 제품 관리에서 확인해 주세요.`)
    : hs_missing_notice;
  // HS가 확인되지 않은 동안의 국가별 안내: 싱가포르는 후보 조회 조건, 프랑스는 CN 직접 입력(HS가 선행 조건이 아님).
  const hs_hint = hs_state === "missing" ? hs_country_notice[country.code]
    : "HS 확인과 별개로 ‘다음’을 눌러 제품 특성 질문에 바로 답할 수 있어요. 체크리스트는 위의 ③ 탭에서 언제든 볼 수 있어요.";

  // 카드 위 질문 번호: 싱가포르는 실제로 연 순서(방문 기록), 프랑스는 목록 순번.
  const position = question_position(card_flow, questions, sg);
  // 답 변경: 입력을 바꾸고, 답 변경으로 사라진 질문을 국가별 방문 기록에서 뺀다(review_flow.ts prune_trail).
  function change_input(update: (old: ReviewInput) => ReviewInput, kind?: "text") {
    change_kind.current = kind ?? "choice";
    const next = update(input);
    if (next === input) return;
    set_input(next);
    user_edit();
    // ②에 고른 첫 질문을 보이던 중이면(아직 진행 상태에 없음) 답하는 순간 그 질문을 진행 상태로 확정한다(답으로 다음 선택이 바뀌어도 카드가 그대로).
    const commit = stage === "traits" && view_flow && view_flow !== flow ? view_flow : null;
    set_flows((old) => {
      let changed = !!commit;
      const base = commit ? { ...old, [country.code]: commit } : old;
      const pruned: Partial<Record<Country["code"], ReviewFlow>> = { ...base };
      for (const code of Object.keys(base) as Country["code"][]) {
        const flow_now = base[code];
        if (!flow_now) continue;
        const after = prune_trail(flow_now, review_questions(product, code, next.answers));
        if (after !== flow_now) { pruned[code] = after; changed = true; }
      }
      return changed ? pruned : old;
    });
  }
  // by_user: 사용자가 단계를 옮겼음(이후 제품 전환의 기준). focus: 끝나면 그 단계·질문에 초점(제품 전환은 위치만 맞춘다).
  function go(move: FlowMove | null, by_user = true, focus = true) {
    if (!move) return;
    pending.current = focus ? move.to : "view";
    set_flows((old) => ({ ...old, [country.code]: move.flow }));
    set_guide(move.guide ? { country: country.code, id: move.flow.current } : null);
    if (by_user) user_step();
  }
  // 단계 탭·제품 전환으로 그 단계를 연다(review_nav.ts open_step). ③은 보기만 바꾸고 답·결과 이력은 그대로다.
  // ②의 첫 질문을 고르는 중이면 질문 없이 ②를 바로 연다(본문은 ‘질문을 고르는 중’, 응답이 오면 shown_flow가 그 질문을 보인다).
  function choose_step(target: FlowStage, by_user: boolean, focus: boolean) {
    go(open_step(flow, questions, target, answers, next_id, !seen_question(flow) && waiting_first), by_user, focus);
  }
  // 체크리스트·미답 목록의 질문 버튼(q_{질문})과 입력란 버튼(input_{입력}). 그 질문을 카드에 열고 대상으로 이동한다.
  const go_target = (target: string) => go(open_target(flow, questions, target));

  // ‘준비 완료’ 체크·해제: 지금 국가의 기록만 바꾼다. 답·판정·다른 국가와 다른 제품의 체크는 그대로다. 선택 답처럼 바로 임시 저장한다.
  // entry: 체크 칸 항목의 기록(대상 범위가 있으면 ‘키@범위’, ready_checks.ts).
  function change_ready(entry: string, value: boolean) {
    const next = toggle_ready(ready_now, entry, value);
    if (next === ready_now) return;
    change_kind.current = "choice";
    set_ready({ ...pruned_ready, [country.code]: next });
    user_edit();
  }

  function change_candidate(code: string, checked: boolean, name?: string) {
    change_kind.current = "choice";
    set_hs_notes(old => ({ ...old, [country.code]: select_hs_candidate(old[country.code] ?? [], code, checked, name) }));
    user_edit();
  }

  // ‘새 검토 시작’: 지금 제품·국가의 진행 초안만 처음부터(review_draft.ts restart_country). 그 국가의 준비 완료 체크도 비운다. 저장한 결과 이력은 그대로다.
  function restart() {
    const other = draft_countries.filter((code) => code !== country.code);
    const other_active = other.some((code) => !!flows[code] || known.current.has(code)
      || [...Object.keys(input.answers), ...Object.keys(input.texts)].some((id) => id_country(id) === code));
    const next_input = restart_country(input, country.code, other_active);
    const next_flows = { ...flows, [country.code]: start_flow };
    const next_ready: ReadyByCountry = { ...pruned_ready };
    delete next_ready[country.code];
    const next_notes = { ...hs_notes };
    delete next_notes[country.code];
    set_hs_notes(next_notes);
    set_input(next_input);
    set_ready(next_ready);
    set_filter(null);
    set_flows(next_flows);
    // 아래 reload_detail이 이 화면을 다시 만들므로 effect를 기다리지 않고 바로 저장을 맡긴다(다시 만든 화면은 저장이 끝난 뒤 불러온다).
    if (load.status === "ready") persist(next_input, next_flows, next_ready, "choice", next_notes);
    set_result_saves((old) => with_save(old, country.code, { status: "idle" }));
    set_title_form(null);
    if (load.status === "ready") set_load({ ...load, resumed: { ...load.resumed, [country.code]: undefined }, recheck: { ...load.recheck, [country.code]: undefined } });
    set_guide(null);
    set_docs_open(false);
    pending.current = null;
    user_step();
    reload_detail();
    requestAnimationFrame(() => keep_top(document.getElementById(ids.panel)));
  }

  function toggle_hs_list(view: HsView) {
    if (!hs_scope || (view === "ai" && !can_compare)) return;
    const open = !hs_list_now || hs_list.view !== view;
    hs_list_opened.current = open;
    set_hs_list({ key: hs_scope, open, view });
    if (open && view === "ai" && !comparison.loading && !comparison.result && !comparison.error) {
      void comparison.compare();
    }
  }
  function close_hs_list() {
    set_hs_list({ ...hs_list, open: false });
    return_focus(hs_list.view === "ai" ? sg_hs_ids.ai : sg_hs_ids.toggle);
  }
  function close_docs() {
    set_docs_open(false);
    document.getElementById(ids.docs_toggle)?.focus({ preventScroll: true });
  }
  // ‘기본 서류 먼저 보기’: ③을 열기 전, 보고 있는 단계(①이면 HS 카드, ②면 질문 카드)에 하나만 둔다. ③을 열면 전체 체크리스트에 같은 행이 있다.
  const docs_in_hs = stage === "hs";
  const docs_toggle = stage !== "result" && <button type="button" id={ids.docs_toggle} className={styles.docs_toggle}
    aria-expanded={docs_open} aria-controls={docs_open ? ids.docs_panel : undefined} onClick={() => set_docs_open((open) => !open)}>
    {docs_open ? "기본 서류 미리보기 닫기" : "기본 서류 먼저 보기"}
  </button>;
  const docs_panel = stage !== "result" && docs_open && <BasicDocsPreview country={country} fr_reference={product.fr_reference} sg_reference={product.sg_reference} close={close_docs} />;

  // 단계 탭·제품 전환 명령 처리(화면의 이벤트 처리 안에서 불린다). 진행 초안을 다 불러온 뒤(loaded)에만 바로 적용하고,
  // 불러오는 중에 온 제품 전환은 불러온 뒤 그 진행 상태 위에서 적용한다(위 불러오기 effect). 단계 탭은 불러오는 동안 화면이 막는다.
  //   - step(단계 탭) → 그 단계(review_nav.ts open_step). enter(제품 전환) → 처음 검토하는 제품은 ①, 검토한 제품은 기준 단계 또는 저장된 단계.
  // 그리고 지금 단계·누를 수 없는 탭(② 첫 질문을 고르는 중)을 화면에 알린다.
  const loaded = account.mode !== "checking" && load.status !== "loading" && load.status !== "failed";
  // ②에 고른 첫 질문 카드가 실제로 보이면(열린 제품·국가, 초안을 다 불러옴) 그 질문 ID·방문 위치를 진행 상태에 기록한다(review_nav.ts shown_to_record).
  // 그러면 자동 임시 저장이 그 질문을 보내 답하기 전에 새로고침해도 같은 질문이 열린다. ‘고르는 중’만 보이거나 화면에 없는 제품·국가는 기록하지 않는다.
  // 렌더 중 바로 갱신한다(React의 ‘렌더 중 상태 조정’ 방식). 기록한 뒤에는 shown_flow가 같은 값을 돌려주므로 한 번만 일어난다.
  const record = shown_to_record(flow, view_flow, active && loaded);
  if (record) set_flows((old) => ({ ...old, [country.code]: record }));
  // 단계 탭은 모두 누를 수 있다(2026-12-06 보완: AI가 첫 질문을 고르는 중에도 ②는 바로 열린다).
  const blocked: FlowStage[] = [];
  useEffect(() => {
    latest.current = { active, country: country.code, entry };
    handle.current = (command) => {
      if (!loaded) {
        if (command.kind === "enter") waiting_entry.current = command;
        return;
      }
      if (command.kind === "step") {
        if (command.stage) choose_step(command.stage, true, true);
        return;
      }
      if (command.country !== country.code) return;
      const next = entered_flows(flows, country.code, command.stage);
      if (next === flows) return;
      pending.current = "view";
      set_flows(next);
    };
    if (active && loaded) report({ stage, ready: true, blocked });
  });
  useEffect(() => register(product.code, (command) => handle.current(command)), [register, product.code]);
  // 후보 목록을 펼친 뒤: 패널 제목이 화면 밖이면 제목을 탭 줄 바로 아래로 옮기고 제목에 초점을 둔다(reveal_hs_list_title).
  useEffect(() => {
    if (!hs_list_opened.current) return;
    hs_list_opened.current = false;
    if (hs_list_now) reveal_hs_list_title();
  });

  // 임시 저장 상태의 자리(2026-12-10): 단계 제목 줄의 배지 왼쪽, 한 줄에 들어가지 않으면 카드 맨 아래.
  const resumed_now = load.status === "ready" ? load.resumed[country.code] : undefined;
  const inline_status = save_status(account, load, save_state, resumed_now);
  const status_place = useStatusPlace(sections[stage].id, inline_status.kind, inline_status.resumed ? resumed_now : undefined);

  if (!active) return null;
  if (account.mode === "checking") return <p role="status" className={styles.message}>{account_notice.checking}</p>;
  if (load.status === "loading") return <p role="status" className={styles.message}>이어서 검토할 진행 상태를 불러오는 중이에요.</p>;
  if (load.status === "failed") return <div role="alert" className={styles.message}>
    <h3>저장해 둔 진행 상태를 불러오지 못했어요</h3>
    <p className={styles.note}>다시 불러오거나, 이번에는 계정에 저장하지 않고 검토할 수 있어요(기존 초안은 바뀌지 않아요).</p>
    <div className={styles.actions}>
      <button type="button" className={styles.primary} onClick={() => set_load({ status: "loading" })}>다시 불러오기</button>
      <button type="button" onClick={() => set_load({ status: "skipped" })}>저장하지 않고 검토</button>
    </div>
  </div>;

  // 지금 제품·국가의 저장 내용 열쇠(답·입력·문구, 준비 완료 체크, 증빙 파일 ID). 국가를 오가며 새로 만든 Map이어도 내용이 같으면 같다.
  const result_key = result_state_key(product.code, country.code, input, ready_now, evidence_now, notes_now);
  // 지금 제품·국가에서 올리는 중인 증빙(이 화면은 이 제품만 다룬다). 다른 국가의 업로드는 막지 않는다.
  const uploading_now = Object.values(uploads).some((upload) => upload.country === country.code && upload.status === "uploading");
  const block = result_block(!!store, evidence_load, uploading_now || removing_now);
  // 버튼: 실패한 저장의 ‘다시 시도’는 같은 요청 ID·스냅샷·제목으로 바로 보낸다. 그 밖에는 제목 입력을 연다(저장은 제목을 정한 뒤).
  function open_title() {
    if (!store || block || result_busy.current.has(country.code)) return;
    if (result_now?.status === "failed") { save_result(); return; }
    set_title_form({ country: country.code, initial: default_result_title(product.name, country.name, new Date()) });
  }
  function save_result(title?: string) {
    const code = country.code;
    if (!store || block || result_busy.current.has(code)) return;
    set_title_form(null);
    result_busy.current.add(code);
    // 지금 내용의 실패한 저장이면 그 요청 ID·스냅샷으로 다시 보낸다(result_save.ts result_request). 아니면 새 요청 ID.
    // 이력의 답한 질문 문장은 답한 순간의 기록(history_title), 미답 질문은 지금 제목.
    // 준비 완료는 누른 순간 화면의 체크 상태(ready_now)다. 자동 임시 저장의 응답을 기다리지 않는다.
    void send_result_save({
      store: store.store, evidence_load, uploading: uploading_now, save: result_save, country: code, key: result_key, title,
      // 이미 지운 결과의 늦은 ‘저장됨’ 응답은 ‘검토 결과 저장’으로 둔다(result_save.ts apply_result_state)
      on_state: (next) => set_result_saves((old) => apply_result_state(old, next)),
      build: () => build_snapshot(country, product, answers, texts, (item) => history_title(item, input, chosen, chosen_id, product),
        (item) => shown_wording(input, item.id)?.by ?? "unrecorded", ready_now, evidence_now, notes_now),
    }).finally(() => { result_busy.current.delete(code); });
  }
  const recheck = load.status === "ready" ? load.recheck[country.code] : undefined;
  // 조치할 안내(재확인·저장 실패·다시 시도·불러오기 건너뜀·로그인)는 단계 탭 바로 아래 한 줄. 없으면 줄을 그리지 않는다.
  function resolve_save() {
    if (save_state.status !== "conflict") return store?.saver.retry(save_key);
    if (!window.confirm("최신 초안을 불러올까요? 이 국가의 입력과 두 나라의 공통 답이 저장된 값으로 바뀌어요.")) return;
    replace_after_load.current = country.code;
    set_load({ status: "loading" });
  }
  const save_line = <SaveBar account={account} load={load} state={save_state} country={country} retry={resolve_save} recheck={recheck} />;
  // 임시 저장 상태·첫 입력 전 안내·이어서 검토: 제목 줄(head_status) 또는 카드 맨 아래(foot_status)에 한 번.
  const head_items = <>{status_place.resumed && inline_status.resumed}{status_place.status && inline_status.status}</>;
  const foot_items = <>{!status_place.resumed && inline_status.resumed}{!status_place.status && inline_status.status}</>;
  const head_status = (status_place.resumed && inline_status.resumed) || (status_place.status && inline_status.status)
    ? <span className={styles.head_status} data-save-slot="head" data-save-state={save_state.status}
      style={status_place.width ? { minWidth: status_place.width } : undefined}>{head_items}</span> : null;
  const foot_status = (!status_place.resumed && inline_status.resumed) || (!status_place.status && inline_status.status)
    ? <p className={styles.foot_status} data-save-slot="foot" data-save-state={save_state.status}>{foot_items}</p> : null;
  // 카드 맨 아래: 계정 연결 미설정 안내 또는 제목 줄에 들어가지 않은 저장 안내(둘은 함께 나오지 않는다)
  const account_note = <><AccountNote account={account} />{foot_status}</>;
  // 지금 답·준비 완료 체크·국가로 저장한 상태만 ‘저장됨’·‘실패’로 보인다. 답이나 체크를 바꾸면 다음 저장은 새 이력이다.
  const result_now = result_for(result_save, country.code, result_key);
  // 제목 입력은 연 국가에서, 저장할 수 있을 때만 보인다(저장 중·막힘·계정 없음이면 닫힌 것으로 본다).
  const title_open = !!title_form && title_form.country === country.code && !!store && !block && result_now?.status !== "saving";
  // 저장 버튼과 그 설명(aria-describedby). 계정 연결 미설정이면 두 요소를 한 줄로 묶어 설명을 버튼 바로 옆에 둔다(좁으면 버튼 아래로 줄바꿈).
  const save_button = <>
      <button type="button" className={styles.primary} id={ids.save_result} data-save-result={result_now?.status ?? "idle"}
        disabled={!!block || result_now?.status === "saving"} aria-describedby={`${ids.save_result}_note`}
        aria-expanded={result_now?.status === "failed" ? undefined : title_open} aria-controls={title_open ? `${ids.save_result}_title` : undefined}
        onClick={() => (title_open ? set_title_form(null) : open_title())}>
        {result_now?.status === "saving" ? "저장 중…" : result_now?.status === "failed" ? "다시 시도" : result_now?.status === "saved" ? "다시 저장" : "검토 결과 저장"}
      </button>
      <p id={`${ids.save_result}_note`} className={styles.save_note} role="status" data-result-note data-account-notice={account.mode === "unconfigured" ? "unconfigured" : undefined}>
        {!store ? (account.mode === "signed_out" ? "검토 결과 저장은 로그인이 필요해요." : account.mode === "unconfigured" ? account_notice.unconfigured : "계정 연결 설정이 없어 검토 결과를 저장할 수 없어요.")
          : result_now?.status === "saving" ? "검토 결과를 저장하는 중이에요."
          : block === "evidence_loading" ? "증빙 목록을 확인하는 중이에요. 확인이 끝나면 첨부한 증빙과 함께 저장할 수 있어요."
          : block === "evidence_failed" ? "증빙 목록을 불러오지 못해 결과를 저장할 수 없어요. 체크리스트의 ‘증빙 목록 다시 불러오기’를 눌러 주세요."
          : block === "evidence_uploading" && removing_now ? "증빙 삭제가 확인되면 저장할 수 있어요."
          : block === "evidence_uploading" ? "증빙 업로드가 끝나면 저장할 수 있어요. 올린 파일이 체크리스트에 보인 뒤 저장해 주세요."
          : result_now?.status === "saved" ? `저장됨 · ‘${result_title_of(result_now.summary)}’ · ${format_time(result_now.summary.saved_at)} · 검토 결과 보관함에서 볼 수 있어요${result_now.summary.pending_count ? ` (판정 대기 ${result_now.summary.pending_count}건 포함)` : ""}`
          : result_now?.status === "failed" ? "저장하지 못했어요. 화면의 결과는 그대로예요. ‘다시 시도’는 같은 요청으로 한 번만 저장해요."
          : title_open ? "이력 제목을 확인하고 ‘이 제목으로 저장’을 누르면 저장돼요."
          : "현재 화면의 전체 체크리스트(판정 대기 포함)와 서류별 준비 상태·첨부한 증빙을 제목을 붙여 검토 결과 보관함에 한 건으로 저장합니다. 저장할 때마다 별도 이력이 남아요."}
      </p>
      {title_open && title_form && <div id={`${ids.save_result}_title`} className={styles.title_slot}>
        <ResultTitleForm key={`${title_form.country}:${title_form.initial}`} id={`${ids.save_result}_title_input`} initial={title_form.initial}
          on_submit={(title) => save_result(title)}
          on_cancel={() => { set_title_form(null); document.getElementById(ids.save_result)?.focus({ preventScroll: true }); }} />
      </div>}
  </>;
  const result_actions = <>
    {questions.length > 0 && <button type="button" data-flow="edit" onClick={() => { const target = edit_target(questions, answers); if (target) go_target(target); }}>답변 수정</button>}
    <button type="button" onClick={restart}>새 검토 시작</button>
    {account.mode === "unconfigured" ? <div className={styles.save_pair}>{save_button}</div> : save_button}
  </>;

  return <>
    {save_line}
    {stage === "hs" && <section id={sections.hs.id} className={styles.review_section} aria-labelledby={`${sections.hs.id}_title`}>
      <SectionHead section={sections.hs} status={head_status}>
        <span className={hs_state === "confirmed" ? styles.badge_confirmed : styles.badge_pending} data-hs-state={hs_state} data-head-badge>{hs_badge}</span>
      </SectionHead>
      <div className={styles.card}>
        <div className={styles.columns}>
          <div>
            <p className={styles.kicker}>1차 스크리닝 결과</p>
            <h3 className={styles.card_title}>{hs_title}</h3>
            <p className={styles.note}>{hs_note}</p>
            <Hs6Status hs6={product.hs} />
            {hs_state !== "confirmed" && <p className={styles.next_hint} data-hs-hint>{hs_hint}</p>}
          </div>
          <aside className={styles.aside}>
            {country.code === "fr" && <FrCnSummary rows={fr_rows} hs6={product.hs6} failed={fr_response?.status === "failed"}
              retry={() => { if (fr_hs) fr_candidates.reload(fr_hs); }} {...hs_buttons} />}
            {country.code === "sg" && <SgHsSummary view={sg_view} retry={retry_hs} has_panel={hs_list_key !== null} {...hs_buttons} />}
            {official_rows && <MissingCandidates rows={official_rows} selection={selection} />}
            {product.process_example ? <>
              <h4>{country.name} · 가공 상태별 후보 <DemoTag /></h4>
              <Candidates reply={steam} />
              {product.steam_parts.map((part) => <p key={part.question_id} data-steam-record>제품 관리 · {steam_part_label(product, part)} 공장 증숙 여부 · {steam_label(part.steamed)}</p>)}
              <p>{code.title}</p>
              <p>{code.reason}</p>
            </> : product.hs6 || country.code === "fr" ? null : <>
              <h4>먼저 확인할 자료</h4>
              <p>싱가포르는 HS 8자리와 관할기관(CA)을 확인합니다.</p>
            </>}
            <a href={official.url} target="_blank" rel="noreferrer">{official.name} ↗</a>
          </aside>
        </div>
        <div className={`${styles.actions} ${styles.flow_actions}`}>
          {docs_in_hs && docs_toggle}
          <Link href={href}>제품 관리 열기</Link>
          {/* 질문이 있으면 ② 탭과 같다(첫 질문을 고르는 중이면 ②를 바로 열고 ‘질문을 고르는 중’). 질문이 없으면 ③으로. */}
          <button type="button" id={ids.hs_next} className={styles.primary} data-flow="hs_next"
            onClick={() => (questions.length ? choose_step("traits", true, true) : go(next_from_hs(flow, questions, next_id, answers)))}>{questions.length ? "다음 · 제품 특성" : "다음 · 체크리스트"}</button>
        </div>
        {docs_in_hs && docs_panel}
        <ProductFacts product={product} answers={answers} href={href} country={country} />
        {account_note}
      </div>
      {/* 후보 목록은 카드 밖, 카드 바로 아래 전체 너비. 카드 안 버튼(기본 서류·제품 관리·다음)은 펼쳐도 같은 자리다. */}
      {hs_list_key && product.hs6 && catalog &&
        <HsCandidatePanel ids={sg_hs_ids} active_view={hs_buttons.active_view} close={close_hs_list}
          catalog={catalog} comparison={comparison} selection={selection} />}
    </section>}

    {stage === "traits" && <section id={sections.traits.id} className={styles.review_section} aria-labelledby={`${sections.traits.id}_title`}>
      <SectionHead section={sections.traits} status={head_status}>
        {/* 탭에서 뺀 ② 상태(2026-12-06 3안): 질문이 있으면 답변 수, 없으면 ‘추가 질문 없음’. 첫 질문을 고르는 중이면 아래 카드가 알린다. */}
        <span className={unanswered.length ? styles.badge_pending : styles.badge_confirmed} data-traits-state data-head-badge>{questions.length ? `답변 ${answered}/${questions.length}` : "추가 질문 없음"}</span>
      </SectionHead>
      {question ? <QuestionCard question={question} position={`질문 ${position.no}/${position.total}`} answer={answers[question.id]} texts={texts}
        view={title_of(question)} last={is_last_question(card_flow, questions, answers, next_id)} finding={finding}
        set_input={change_input}
        guide={guide?.country === country.code && guide.id === question.id}
        previous={() => go(previous_question(card_flow, questions, sg))} next={() => go(next_question(card_flow, questions, answers, next_id))} waiting_next={waiting_next}
        docs_toggle={!docs_in_hs && docs_toggle} docs_panel={!docs_in_hs && docs_panel} status={account_note} /> : !view_flow ? <QuestionWaitingCard docs_toggle={!docs_in_hs && docs_toggle} docs_panel={!docs_in_hs && docs_panel}
        status={account_note} /> : <div className={styles.card}>
        <h3 id={ids.card_title} tabIndex={-1} className={styles.card_title}>{product.parts.length ? "제품의 확인값을 반영했어요" : "등록된 구성품이 없습니다"}</h3>
        <p className={styles.note}>{product.parts.length ? "제품 관리에서 확인한 값으로 충분해 추가 질문 없이 ③ 체크리스트에서 결과를 볼 수 있어요."
          : "구성품 정보가 필요한 항목은 판정 대기로 두고 기본 서류를 확인할 수 있어요."}</p>
        {account_note}
      </div>}
    </section>}

    {stage === "result" && <section id={sections.result.id} className={styles.review_section} aria-labelledby={`${sections.result.id}_title`}>
      <SectionHead section={sections.result} status={head_status}>
        <span className={unanswered.length ? styles.badge_pending : styles.badge_confirmed} data-head-badge>{unanswered.length ? `답변 ${unanswered.length}개 남음 · 체크리스트 표시 중` : "체크리스트 표시 중"}</span>
      </SectionHead>
      {/* 답을 바꿔 새 질문이 생기는 등 미답 질문이 있어도 체크리스트를 그린다. 답에 의존하는 행만 판정 대기와 답이 필요한 질문으로 남는다. */}
      {unanswered.length > 0 && <div className={styles.card} data-checklist="partial" role="status">
        <h3 className={styles.card_title}>아직 답하지 않은 질문 {unanswered.length}개 · 아래 체크리스트는 지금 답으로 판단한 결과예요</h3>
        <p className={styles.note}>답에 의존하는 항목은 ‘판정 대기’로 두고, 답하면 그 항목이 갱신돼요. 바로 확인할 수 없으면 ‘확인할게요’나 ‘모름’을 골라도 돼요.</p>
        <ul className={styles.pending_list}>{unanswered.map((item) => <li key={item.id}>
          <button type="button" data-target={`q_${item.id}`} onClick={() => go_target(`q_${item.id}`)}>
            <small>{item.label}</small><span>{title_of(item).title}</span>
          </button>
        </li>)}</ul>
      </div>}
      <ChecklistResult key={country.code} country={country} product={product} answers={answers} texts={texts}
        filter={filter?.country === country.code ? filter.value : "전체"} set_filter={(value) => set_filter({ country: country.code, value })}
        actions={result_actions} go_question={go_target} question_title={(item) => title_of(item).title}
        ready={ready_now} set_ready={change_ready}
        hs_notes={notes_now}
        evidence={{ current: evidence_now, open: evidence_open.open, opening: evidence_open.opening, notice: evidence_notice,
          ...(store && evidence_load === "failed" ? { reload: reload_evidence } : {}),
          ...(evidence_ready ? { attach: attach_evidence, detach: detach_evidence, removal: removal_now, retry: retry_evidence, pending: evidence_pending } : {}) }}>
        <ProductFacts product={product} answers={answers} href={href} country={country} />
        {foot_status}
      </ChecklistResult>
    </section>}
  </>;
}
