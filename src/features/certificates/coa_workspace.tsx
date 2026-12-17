"use client";

// CoA 등록 및 번역 작업 화면.
// [상단] 제목 줄은 없음 (2026-12-10). [보관함]·[+ 신규]는 임시로 첫 줄 왼쪽에
// [현재 작업 카드] 원본 파일 · 제품 · 원본 언어 · 번역 언어 · 사용 국가 · 번역본 상태 / 오른쪽 아래 AI 번역 · 임시 저장 · 검수 완료 · 내보내기
// [비교] 왼쪽 50% 원본 미리보기, 오른쪽 50% 번역본 편집 (각각 스크롤·확대·전체화면)
// AI 결과는 검수 전 초안이다. 검수 완료는 회사 담당자의 번역 확인이며 규제 적합성·공식 승인이 아니다.
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAccount } from "../login_management/account_session";
import { absent_pages, drop_source_page_breaks, opened_blocks, with_image_fix, type ImageFix, first_version, mark_my_edits, my_edit_places, plain_view, align_tables_to_source, with_label_tabs, with_list_numbers, with_signature_lines, without_signature_kind, check_against_source, find_lot, has_any_target, split_unread, summarize_checks, strip_approved_baseline, strip_saved_baseline, verify_blocks, without_judgement_words, with_ai_baseline, with_approved_baseline, type DocBlock } from "./coa_document";
import { CoaArchive, empty_filter, type ArchiveFilter } from "./coa_archive";
import { CoaDialog, useAsk } from "./coa_dialog";
import { export_data } from "./coa_export";
import { useExportName } from "./coa_export_dialog";
import { ai_readable_mimes, docx_mime, original_accept, xlsx_mime } from "./coa_files";
import { apply_docx_layout, read_docx_layout } from "./coa_docx_layout";
import { apply_xlsx_layout, read_xlsx_layout } from "./coa_xlsx_layout";
import { apply_pdf_line_align, apply_pdf_table_align, read_pdf_layout } from "./coa_pdf_layout";
import { detect_language, language_label, source_languages, suggested_country, target_languages, unjudged_languages } from "./coa_languages";
import { NewCoaDialog } from "./coa_new_dialog";
import { OriginalPane, TranslationPane } from "./coa_panes";
import { LanguageSelect } from "./coa_target_select";
import {
  CoaAccountChanged,
  CoaStoreError,
  file_pending,
  original_file,
  team_mode,
  delete_original,
  delete_translation,
  last_key,
  list_originals,
  list_translations,
  new_id,
  on_change,
  save_translation,
  status_labels,
  type CoaOriginal,
  type CoaStatus,
  type CoaTranslation,
  get_original,
  update_original,
  update_translation,
  read_rules_version,
  strict_columns_of,
  confirmed_pages_of,
  account_id,
} from "./coa_storage";
import { deliver_ai_result } from "./coa_ai_job";
import styles from "./coa.module.css";
import { MobileMore } from "../../components/mobile_more";

type Work = { blocks: DocBlock[]; country: string | null; label: string; ai_model: string | null };
type AiInfo = { enabled: boolean; model: string; reason: string | null };
/** toast: 끝났다는 알림 — 화면을 밀지 않고 아래쪽에 잠깐 떴다가 저절로 사라진다. 오류와 할 일이 남은 알림은 위쪽 줄에 남는다 (2026-12-10 담당자 요청) */
type Message = { kind: "ok" | "error"; text: string; toast?: boolean } | null;
const toast_ms = 3000;


/** "2026.12.03" (한국 시간) */
function format_day(iso: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
  return parts.replaceAll("-", ".");
}

/** 이미지 비교용 짧은 열쇠 (data URL 전체를 비교 글에 넣지 않게): 길이·끝 32자·크기·자리·정렬 */
const image_key = (block: DocBlock) => (block.image ? `${block.image.data_url.length}:${block.image.data_url.slice(-32)}:${block.image.width_mm ?? ""}:${block.image.position ?? ""}:${block.image.align ?? ""}:${block.image.offset_x_mm ?? ""}:${block.image.offset_y_mm ?? ""}:${block.image.height_mm ?? ""}` : null);
/** 펜으로 그린 획 비교용 (2026-12-08) */
const ink_key = (block: DocBlock) => (block.ink?.length ? JSON.stringify(block.ink) : null);

/** 내용 비교용: 칸(문단)의 원문·번역 글과 무시한 경고, 칸 이미지만 (화면 기준 글·검수 완료 글 기록은 뺀다) */
const targets_of = (blocks: DocBlock[]) =>
  JSON.stringify(
    blocks.map((block) =>
      block.kind === "table"
        ? [block.rows.map((row) => row.cells.map((cell) => [cell.source, cell.target, cell.ignored ?? []])), image_key(block), ink_key(block), block.align ?? null]
        : [block.source, block.target, block.ignored ?? [], image_key(block), ink_key(block)],
    ),
  );

function type_label(mime: string) {
  if (mime === "application/pdf") return "PDF";
  if (mime.startsWith("image/")) return "이미지";
  if (mime.includes("wordprocessingml")) return "Word";
  if (mime.includes("spreadsheetml")) return "Excel";
  if (mime === "text/csv") return "CSV";
  return "텍스트";
}

/** 되돌리기 한 단계: 바뀌기 전 블록과 그때 글 커서 자리 */
type FocusSpot = { loc: string; index: number; start: number; end: number };
type HistoryStep = { blocks: DocBlock[]; merge: string | null; at: number; focus: FocusSpot | null };

/** 번역본 글 칸에 커서가 있으면 그 칸(data-loc)과 칸 안 몇 번째 글 칸인지, 선택 범위 */
function focus_spot(): FocusSpot | null {
  const area = document.activeElement;
  if (!(area instanceof HTMLTextAreaElement) || !area.closest("[data-undo-doc]")) return null;
  const host = area.closest<HTMLElement>("[data-loc]");
  if (!host?.dataset.loc) return null;
  return { loc: host.dataset.loc, index: [...host.querySelectorAll("textarea")].indexOf(area), start: area.selectionStart, end: area.selectionEnd };
}

/** 되돌린 뒤 그 변경 때의 글 칸·커서로 (칸이 없어졌으면 그대로) */
function restore_focus(spot: FocusSpot | null) {
  if (!spot) return;
  requestAnimationFrame(() => {
    const host = document.querySelector(`[data-undo-doc] [data-loc="${CSS.escape(spot.loc)}"]`);
    const area = host?.querySelectorAll("textarea")[spot.index];
    if (!area) return;
    area.focus({ preventScroll: false });
    const end = Math.min(spot.end, area.value.length);
    area.setSelectionRange(Math.min(spot.start, end), end);
  });
}

function default_target(source: string, top_country: string | null) {
  const preferred = top_country === "FR" ? "fr" : "en";
  if (preferred !== source) return preferred;
  return target_languages.find((language) => language.code !== source)?.code ?? "en";
}

/** 끝났다는 알림: 화면 아래에 작게 떴다가 3초 뒤 저절로 닫힌다 (마우스를 올리고 있는 동안은 남는다).
 *  가로 자리는 원본·번역본 두 칸의 가운데(두 칸 사이) — 2026-12-10 담당자 요청. 두 칸이 없으면(처음 화면) 화면 가운데 */
function Toast({ text, on_close }: { text: string; on_close: () => void }) {
  const [held, set_held] = useState(false);
  const [center, set_center] = useState<number | null>(null);
  useEffect(() => {
    if (held) return;
    const timer = window.setTimeout(on_close, toast_ms);
    return () => window.clearTimeout(timer);
  }, [text, held, on_close]);
  useEffect(() => {
    const place = () => {
      const box = document.querySelector(`.${styles.compare}`)?.getBoundingClientRect();
      set_center(box && box.width > 0 ? Math.round(box.left + box.width / 2) : null);
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [text]);
  return (
    <div className={styles.toast} role="status" style={center === null ? undefined : { left: center }} onMouseEnter={() => set_held(true)} onMouseLeave={() => set_held(false)}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m5 12.5 4.5 4.5L19 7.5" />
      </svg>
      <span>{text}</span>
    </div>
  );
}

/** 안내·오류 문구 상자. 오른쪽 X로 닫는다 */
function MessageBox({ message, on_close }: { message: NonNullable<Message>; on_close: () => void }) {
  return (
    <div className={`${message.kind === "error" ? styles.alert : styles.alert_info} ${styles.message_box}`} role={message.kind === "error" ? "alert" : "status"}>
      <span>{message.text}</span>
      <button type="button" className={styles.message_close} onClick={on_close} aria-label="안내 닫기">
        ×
      </button>
    </div>
  );
}

/** 팀원 모두에게 보이는 자료를 지울 때의 확인 문구 (PM 유정현, 2026-12-10 — 모든 탭 같은 문구) */
const shared_delete_text = "삭제하면 모든 팀원의 목록에서 사라집니다. 삭제할까요?";

/** 삭제 확인 창 내용 (2026-12-11 담당자 요청 — 한 문장으로 늘어놓던 것을 지울 자료 카드 + 경고 한 줄로) */
function DeleteMessage({ name, detail, warn }: { name: string; detail: string; warn: string }) {
  return (
    <div className={styles.delete_message}>
      <div className={styles.delete_target}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
          <path d="M14 3v5h5" />
        </svg>
        <span>
          <b>{name}</b>
          <small>{detail}</small>
        </span>
      </div>
      <p className={styles.delete_warn}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3 2 20h20z" />
          <path d="M12 10v4M12 17v.5" />
        </svg>
        {warn}
      </p>
    </div>
  );
}

/** 좁은 화면 전용 [원본][번역본] 탭 (넓은 화면에서는 CSS가 숨긴다) */
function PaneTabs({ view, on_change }: { view: "source" | "target"; on_change: (view: "source" | "target") => void }) {
  return (
    <div className={styles.pane_tabs} role="tablist" aria-label="원본·번역본 보기">
      {([["source", "원본"], ["target", "번역본"]] as const).map(([key, label]) => (
        <button key={key} type="button" role="tab" className={styles.pane_tab} aria-selected={view === key} onClick={() => on_change(key)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function CoaWorkspace({ top_country }: { top_country: string | null }) {
  const account = useAccount();
  const author = account.profile?.name ?? "";
  const { ask, node: ask_node } = useAsk();
  const { export_as, node: export_node } = useExportName();

  const [originals, set_originals] = useState<CoaOriginal[]>([]);
  const [translations, set_translations] = useState<CoaTranslation[]>([]);
  const [loaded, set_loaded] = useState(false);
  const [ai, set_ai] = useState<AiInfo | null>(null);

  const [current_id, set_current_id] = useState<string | null>(null);
  const [target_lang, set_target_lang] = useState("en");
  const [work, set_work] = useState<Work>({ blocks: [], country: null, label: "", ai_model: null });
  // 번역문이 통째로 바뀐 횟수 (번역본 칸의 펜 되돌리기 기록을 그 번역문에서만 쓰게)
  const [doc_gen, set_doc_gen] = useState(0);
  const [saved, set_saved] = useState<CoaTranslation | null>(null);
  const [dirty, set_dirty] = useState(false);

  // ---- 번역본 전체 되돌리기·다시 하기 (2026-12-10 담당자 요청 — 어떤 변경이든 Ctrl+Z) ----
  // 번역본 칸의 모든 변경(글·행·줄·칸 지우기·이미지·펜·칸 사이 빈 줄·경고 무시·AI 다시 번역·끝난 AI 번역 적용)을 바뀌기 전 블록으로 쌓는다.
  // 같은 칸 글을 이어 치는 것은 1.2초 넘게 멈출 때까지 한 단계. 다른 번역본을 열거나 닫으면(doc_gen이 바뀌면) 기록을 비운다
  const history = useRef<{ gen: number; past: HistoryStep[]; future: HistoryStep[] }>({ gen: 0, past: [], future: [] });
  const [history_size, set_history_size] = useState({ gen: 0, past: 0, future: 0 });
  const work_ref = useRef(work);
  const image_fix = useRef<ImageFix | null>(null);
  const exporting = useRef(false);
  // 화면의 문서가 통째로 바뀐 횟수(다른 성적서·언어를 열거나 닫음). 기다리는 일(저장·확인 창)이 끝났을 때 아직 같은 문서인지 가리는 데 쓴다.
  // 화면 상태(doc_gen)는 다시 그려져야 바뀌므로, 바뀌는 그 자리에서 바로 올리는 값을 따로 둔다
  const doc_token = useRef(0);
  // 진행 중인 저장. 저장이 끝나기 전에는 다른 저장을 받지 않고, 문서를 바꾸는 일(열기·언어 바꾸기·닫기·지우기)은 저장이 끝나기를 기다린다
  const saving = useRef<Promise<unknown> | null>(null);
  // 지금까지 시작한 저장의 수 — 목록을 읽는 사이 저장이 있었는지 가린다
  const save_seq = useRef(0);
  const dirty_ref = useRef(dirty);
  useEffect(() => {
    dirty_ref.current = dirty;
  }, [dirty]);
  useEffect(() => {
    work_ref.current = work;
  }, [work]);
  const history_now = () => {
    if (history.current.gen !== doc_gen) history.current = { gen: doc_gen, past: [], future: [] };
    return history.current;
  };
  const history_sync = () => {
    const h = history_now();
    set_history_size({ gen: h.gen, past: h.past.length, future: h.future.length });
  };
  /** 바뀌기 전 블록을 기록한다. merge가 바로 앞 단계와 같고 1.2초 안이면 앞 단계에 묶는다 */
  const remember = (before: DocBlock[], merge?: string) => {
    const h = history_now();
    const now = Date.now();
    const last = h.past.at(-1);
    if (merge && last && last.merge === merge && now - last.at < 1200 && !h.future.length) last.at = now;
    else {
      h.past.push({ blocks: before, merge: merge ?? null, at: now, focus: focus_spot() });
      if (h.past.length > 300) h.past.shift();
    }
    h.future = [];
    history_sync();
  };
  const step_history = (back: boolean) => {
    const h = history_now();
    const step = (back ? h.past : h.future).pop();
    if (!step) return;
    (back ? h.future : h.past).push({ blocks: work_ref.current.blocks, merge: null, at: 0, focus: focus_spot() });
    work_ref.current = { ...work_ref.current, blocks: step.blocks };
    set_work((current) => ({ ...current, blocks: step.blocks }));
    set_dirty(true);
    history_sync();
    restore_focus(step.focus);
  };
  const can_undo = history_size.gen === doc_gen && history_size.past > 0;
  // Ctrl+Z(⌘Z) 되돌리기, Ctrl+Y·Ctrl+Shift+Z 다시 하기: 번역본 칸 안(글 칸 포함)이나 아무 칸에도 초점이 없을 때. 다른 입력 칸(검색·이름 등)은 그 칸의 되돌리기
  const step_ref = useRef(step_history);
  useEffect(() => {
    step_ref.current = step_history;
  });
  useEffect(() => {
    const on_key = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing) return;
      const redo = event.code === "KeyY" || (event.code === "KeyZ" && event.shiftKey);
      if (event.code !== "KeyZ" && !redo) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const free = !target || target === document.body;
      const in_doc = Boolean(target?.closest("section")?.querySelector("[data-undo-doc]")) && !(target?.matches("input, select, textarea") && !target.closest("[data-undo-doc]"));
      if (!free && !in_doc) return;
      // 열린 창이 있으면(숨겨 둔 창은 빼고) 문서를 되돌리지 않는다
      if (free && [...document.querySelectorAll<HTMLElement>("[role=dialog], dialog[open]")].some((box) => box.offsetParent !== null || box.getClientRects().length > 0)) return;
      event.preventDefault();
      step_ref.current(!redo);
    };
    window.addEventListener("keydown", on_key, true);
    return () => window.removeEventListener("keydown", on_key, true);
  }, []);
  const [busy, set_busy] = useState("");
  // 좁은 화면(62rem 이하, 원본·번역본이 위아래로 쌓이는 폭)에서는 [원본][번역본] 탭으로 하나씩 본다 (12/14 채채, 반응형). 넓은 화면은 지금처럼 나란히
  const [pane_view, set_pane_view] = useState<"source" | "target">("source");
  const [message, set_message] = useState<Message>(null);
  const close_message = useCallback(() => set_message(null), []);

  const [show_new, set_show_new] = useState(false);
  const [new_file, set_new_file] = useState<File | null>(null);
  const [drop_over, set_drop_over] = useState(false);
  const file_input_ref = useRef<HTMLInputElement>(null);
  const [show_archive, set_show_archive] = useState(false);
  const [filter, set_filter] = useState<ArchiveFilter>(empty_filter);
  const [show_export, set_show_export] = useState(false);
  const [manual, set_manual] = useState<string | null>(null);
  const export_ref = useRef<HTMLSpanElement>(null);

  const original = originals.find((item) => item.id === current_id) ?? null;

  // 상단 수출국은 새 번역 언어를 추천할 때만 쓴다. 바뀌어도 열려 있는 성적서·번역문을 다시 불러오지 않는다 (미저장 번역 보호)
  // 공통 위쪽 줄(보관함 버튼을 끼워 넣을 곳). 화면이 붙은 뒤에 찾는다
  const [top_bar, set_top_bar] = useState<Element | null>(null);
  const page_ref = useCallback((node: HTMLDivElement | null) => set_top_bar(node ? document.querySelector(".top_bar") : null), []);
  const top_country_ref = useRef(top_country);
  useEffect(() => {
    top_country_ref.current = top_country;
  }, [top_country]);

  // 예전 규칙(read_rules_version보다 낮음)으로 등록한 원본은 열 때 한 번 다시 읽어 새 규칙을 적용한다 (서버에서 글자만 다시 읽음, AI 사용 안 함)
  // - PDF: 확인 필요 쪽(그림 결과표) 다시 찾기
  // - 프로그램이 읽은 글자(PDF 글자층·Word·엑셀·CSV/TXT)는 새 규칙으로 다시 읽은 글자로 바꾼다 (엑셀 5.0%·1904 날짜, CSV 빈칸 등)
  // - AI 글자 인식·직접 입력한 원문은 건드리지 않는다
  const rechecked = useRef(new Set<string>());
  useEffect(() => {
    if (!original || (original.read_version ?? 1) >= read_rules_version || rechecked.current.has(original.id)) return;
    rechecked.current.add(original.id);
    const target = original;
    (async () => {
      try {
        const form = new FormData();
        form.append("file", new File([await original_file(target)], target.file_name, { type: target.mime }));
        const response = await fetch("/certificates/api/extract", { method: "POST", body: form });
        if (!response.ok) return;
        const read = (await response.json()) as { status?: CoaOriginal["read_status"]; method?: CoaOriginal["read_method"]; text?: string | null; missing_pages?: number[]; note?: string; pages?: number };
        const missing = Array.isArray(read.missing_pages) && read.missing_pages.length ? read.missing_pages : undefined;
        // 다시 읽는 사이 이름·메모를 고쳤거나 원본을 지웠을 수 있다 → 최신 기록에 이 값들만 덮어쓰고, 지워졌으면 아무것도 하지 않는다
        await update_original(target.id, (current) => {
          const changes: Partial<CoaOriginal> = { read_version: read_rules_version };
          if (current.mime === "application/pdf") {
            changes.missing_pages = missing;
            changes.pages = current.pages ?? read.pages ?? null;
          }
          const program_read = current.read_method === "pdf_text" || current.read_method === "office_text" || current.read_method === "plain_text" || current.read_status !== "extracted";
          const human_or_ai = current.read_method === "ai_ocr" || current.read_method === "manual";
          if (!human_or_ai && program_read && read.status === "extracted" && read.text) {
            changes.source_text = read.text;
            changes.read_status = "extracted";
            changes.read_method = read.method ?? current.read_method;
            changes.read_note = read.note ?? current.read_note;
            changes.lot = current.lot ?? find_lot(read.text);
          } else if (missing) changes.read_note = read.note ?? current.read_note;
          return changes;
        });
      } catch {
        // 다시 확인하지 못해도 작업은 계속할 수 있다
      }
    })();
  }, [original]);

  // 팀 보관함: 연 원본의 파일을 받아 온다 (목록에는 파일이 없다). 받으면 목록을 다시 읽어 미리보기에 넣는다
  const file_wanted = original && file_pending(original) ? original : null;
  const file_wanted_key = file_wanted ? `${file_wanted.id}/${file_wanted.file_id ?? ""}` : "";
  const file_wanted_ref = useRef(file_wanted);
  useEffect(() => {
    file_wanted_ref.current = file_wanted;
  });
  useEffect(() => {
    const target = file_wanted_ref.current;
    if (!file_wanted_key || !target) return;
    let active = true;
    original_file(target).then(
      async () => {
        if (!active) return;
        try {
          set_originals(await list_originals());
        } catch {
          // 목록을 다시 못 읽어도 다음 새로고침 때 보인다
        }
      },
      (failure) => active && set_message({ kind: "error", text: failure instanceof Error ? failure.message : "원본 파일을 받지 못했습니다." }),
    );
    return () => {
      active = false;
    };
  }, [file_wanted_key]);

  // 지금 화면에 열린 성적서·번역 언어 (AI 번역이 끝났을 때 결과를 어디에 넣을지 판단)
  const view_ref = useRef({ id: current_id, lang: target_lang });
  useEffect(() => {
    view_ref.current = { id: current_id, lang: target_lang };
  }, [current_id, target_lang]);

  const refresh = useCallback(async () => {
    try {
      const [next_originals, next_translations] = await Promise.all([list_originals(), list_translations()]);
      set_originals(next_originals);
      set_translations(next_translations);
      return { next_originals, next_translations };
    } catch (failure) {
      set_message({ kind: "error", text: failure instanceof Error ? failure.message : "보관함을 불러오지 못했습니다." });
      return null;
    }
  }, []);

  /** 원본 하나를 열고, 그 원본의 번역본(언어)을 작업 칸에 올린다 */
  const load = useCallback(
    (item: CoaOriginal, lang: string | undefined, all: CoaTranslation[]) => {
      const mine = all.filter((translation) => translation.original_id === item.id).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      const country = top_country_ref.current;
      const wanted = lang ?? mine[0]?.target_lang ?? default_target(item.source_lang, country);
      // 원본과 같은 언어는 저장된 번역본이 있을 때만 연다
      const chosen = wanted === item.source_lang && !mine.some((translation) => translation.target_lang === wanted) ? default_target(item.source_lang, country) : wanted;
      const record = mine.find((translation) => translation.target_lang === chosen) ?? null;
      set_current_id(item.id);
      set_target_lang(chosen);
      set_saved(record);
      // 처음 번역이 없는 예전 번역본은 연 때의 글을 기준으로 삼아, 그 뒤에 바뀐 낱말을 '저장된 번역과 다름'으로 보인다
      set_work(record ? { blocks: opened_blocks(record.blocks, record.status === "approved", chosen, item.source_text), country: record.country, label: record.label, ai_model: record.ai_model } : { blocks: [], country: suggested_country(chosen, country), label: "", ai_model: null });
      doc_token.current += 1;
      set_doc_gen((n) => n + 1);
      set_dirty(false);
      set_message(null);
      try {
        window.localStorage.setItem(last_key, JSON.stringify({ id: item.id, lang: chosen }));
      } catch {
        // 마지막 작업 기억은 실패해도 괜찮다
      }
    },
    [],
  );

  // 처음: 보관함 불러오고, 주소에 번역본이 있으면(HOME '이어서 할 작업'의 [이어서]: ?coa=원본 id&lang=언어) 그것을,
  // 없으면 마지막에 작업한 CoA(없으면 최근 등록)를 연다
  useEffect(() => {
    let active = true;
    (async () => {
      const lists = await refresh();
      if (!active) return;
      set_loaded(true);
      // 주소로 연 번역본. 한 번 읽고 주소에서 뺀다 (새로고침·다른 성적서로 옮긴 뒤에도 다시 끌려오지 않게, ?country=는 그대로)
      const query = new URLSearchParams(window.location.search);
      const wanted_id = query.get("coa");
      const wanted_lang = query.get("lang");
      if (wanted_id !== null || wanted_lang !== null) {
        query.delete("coa");
        query.delete("lang");
        const rest = query.toString();
        window.history.replaceState(window.history.state, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
      }
      if (!lists) return;
      if (wanted_id) {
        const wanted = lists.next_originals.find((item) => item.id === wanted_id);
        const has_translation = Boolean(wanted && wanted_lang && lists.next_translations.some((item) => item.original_id === wanted_id && item.target_lang === wanted_lang));
        if (wanted && has_translation) return load(wanted, wanted_lang ?? undefined, lists.next_translations);
        // 원본은 있고 그 언어 번역본만 지워졌으면 그 원본(최근 번역본)을, 원본도 없으면 평소처럼 연다
        if (wanted) load(wanted, undefined, lists.next_translations);
        else open_last(lists);
        set_message({ kind: "error", text: wanted ? "HOME에서 연 번역본을 찾지 못했습니다(지워졌을 수 있음). 이 성적서의 최근 번역본을 열었습니다." : "HOME에서 연 CoA를 찾지 못했습니다(지워졌을 수 있음)." });
        return;
      }
      open_last(lists);
    })();
    /** 마지막에 작업한 CoA(없으면 최근 등록)를 연다. 마지막에 [닫기]로 닫았으면 초기 화면 그대로 */
    function open_last(lists: { next_originals: CoaOriginal[]; next_translations: CoaTranslation[] }) {
      if (!lists.next_originals.length) return;
      let last: { id?: string; lang?: string; closed?: boolean } = {};
      try {
        last = JSON.parse(window.localStorage.getItem(last_key) ?? "{}");
      } catch {
        last = {};
      }
      if (last.closed) return;
      const first = lists.next_originals.find((item) => item.id === last.id) ?? [...lists.next_originals].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
      load(first, first.id === last.id ? last.lang : undefined, lists.next_translations);
    }
    fetch("/certificates/api/ai", { cache: "no-store" })
      .then((response) => response.json())
      .then((body: AiInfo) => active && set_ai(body))
      .catch(() => active && set_ai({ enabled: false, model: "", reason: "AI 상태를 확인하지 못했습니다." }));
    const stop = on_change(() => {
      refresh();
    });
    return () => {
      active = false;
      stop();
    };
  }, [refresh, load]);

  // 저장하지 않은 수정이 있으면 창을 닫을 때 경고
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // 내보내기 메뉴 바깥 누르면 닫기
  useEffect(() => {
    if (!show_export) return;
    const close = (event: MouseEvent) => {
      if (!export_ref.current?.contains(event.target as Node)) set_show_export(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [show_export]);

  /** 초기 화면에서 파일을 놓거나 고르면 그 파일이 들어간 등록 창을 연다 */
  function open_new(file: File) {
    set_new_file(file);
    set_show_new(true);
  }

  /** 작업 화면 파일 이름 옆 [변경]: 신규 CoA 등록 창을 연다 (2026-12-10 담당자 요청, 전에는 보관함). 등록하면 그 원본으로 넘어가므로 저장 전 수정이 있으면 먼저 묻는다 */
  async function change_file() {
    if (!(await leave_ok())) return;
    set_new_file(null);
    set_show_new(true);
  }

  /** 진행 중인 저장이 끝나기를 기다린다 (저장 도중 문서가 바뀌거나 지워지지 않게) */
  async function wait_save() {
    while (saving.current) await saving.current.catch(() => null);
  }

  /**
   * 마지막 저장까지 담긴 목록을 읽는다: 진행 중인 저장이 끝난 뒤에 읽고, 읽는 사이 저장이 시작됐으면 다시 읽는다.
   * 문서를 여는 곳(보관함 열기·언어 바꾸기·새 CoA)은 이 목록으로 연다 — 저장이 끝나기 전에 읽은 목록으로 열면 화면에 이전 값이 뜨고,
   * 거기서 다른 칸만 고쳐 저장해도 방금 저장한 값까지 이전 값으로 되돌아갔다 (PR #61 5차 리뷰 2026-12-12)
   */
  async function fresh_lists() {
    for (;;) {
      await wait_save();
      const seq = save_seq.current;
      const lists = await refresh();
      if (!saving.current && save_seq.current === seq) return lists;
    }
  }

  async function leave_ok() {
    // 저장이 끝난 뒤의 상태로 묻는다 (저장 중에 누르면 방금 저장한 수정을 '저장하지 않은 수정'으로 묻지 않게)
    await wait_save();
    if (!dirty_ref.current) return true;
    return ask({ title: "저장하지 않은 수정", message: "저장하지 않고 이동하면 수정한 번역 내용 삭제", confirm: "저장하지 않고 이동", danger: true });
  }

  /** 보관함 [열기]. lang이 null이면 원본만 연다 (2026-12-10 담당자 요청: 원본 줄 [열기]는 저장된 번역본을 열지 않음) —
   *  아직 번역본이 없는 번역 언어(평소 기본 언어 먼저)를 골라 번역본 칸을 비워 둔다. 모든 언어에 번역본이 있으면 평소처럼 최근 번역본 */
  async function open(original_id: string, lang?: string | null) {
    // 목록을 먼저 읽고, 떠나도 되는지는 문서를 바꾸기 바로 앞에서 묻는다 — 묻고 나서 목록을 기다리면 그 사이 고친 글이 경고 없이 사라진다
    // (PR #61 4차 리뷰 2026-12-12). leave_ok와 load 사이에는 기다림을 두지 않는다
    const lists = await fresh_lists();
    if (!(await leave_ok())) return;
    const item = lists?.next_originals.find((entry) => entry.id === original_id);
    if (item && lists) {
      let chosen = lang ?? undefined;
      if (lang === null) {
        const done = new Set(lists.next_translations.filter((translation) => translation.original_id === item.id).map((translation) => translation.target_lang));
        const first = default_target(item.source_lang, top_country_ref.current);
        const order = [first, ...target_languages.map((language) => language.code).filter((code) => code !== first)];
        chosen = order.find((code) => code !== item.source_lang && !done.has(code));
      }
      load(item, chosen, lists.next_translations);
    }
    set_show_archive(false);
  }

  // 진행 중인 AI 요청 (오른쪽 [취소]로 끊는다)
  const ai_abort = useRef<AbortController | null>(null);
  const [cancelable, set_cancelable] = useState(false);
  // 번역 중인 성적서·언어: 그 번역본을 보고 있으면 번역본 칸 가운데에, 다른 것을 보고 있으면 위 진행 줄에 보인다
  const [ai_job, set_ai_job] = useState<{ id: string; lang: string; title: string } | null>(null);
  const job_here = Boolean(ai_job && original && ai_job.id === original.id && ai_job.lang === target_lang);
  // AI 번역이 시작되면 [번역본] 탭으로 넘겨 진행 상황을 보여 준다 (렌더 중 상태 맞추기: 이전 값과 다를 때 한 번만)
  const [job_seen, set_job_seen] = useState(job_here);
  if (job_seen !== job_here) {
    set_job_seen(job_here);
    if (job_here) set_pane_view("target");
  }

  async function post_ai(form: FormData) {
    const controller = new AbortController();
    ai_abort.current = controller;
    const response = await fetch("/certificates/api/ai", { method: "POST", body: form, signal: controller.signal });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error((body as { error?: string }).error ?? `AI 처리 실패 (${response.status})`);
    return body;
  }

  /** 화면이 바뀐 뒤 끝난 AI 번역 (지금 화면은 건드리지 않음): 저장된 번역본이 있으면 덮어쓰지 않고 '끝난 AI 번역'으로 적어 두고, 처음 번역이면 '임시 저장'으로 넣는다 */
  // still_mine: 번역을 요청한 계정이 지금도 로그인해 있는지 — 쓰기 바로 앞에서 다시 본다 (PR #56 3차 리뷰, coa_ai_job.ts)
  async function store_finished_translation(job: { original: CoaOriginal; lang: string }, body: { blocks: DocBlock[]; model: string }, still_mine: () => Promise<boolean>, started_by: string | null): Promise<"stored" | "skipped" | "account_changed"> {
    // started_by: 번역을 시작한 계정 ID — 저장 함수 끝까지 넘겨, 쓰는 순간에 계정이 다르거나 확인할 수 없으면 저장소가 쓰지 않는다 (PR #56 4차 리뷰)
    if (!started_by) return "account_changed";
    try {
      return await store_finished_as(job, body, still_mine, started_by);
    } catch (failure) {
      if (failure instanceof CoaAccountChanged) return "account_changed";
      throw failure;
    }
  }

  async function store_finished_as(job: { original: CoaOriginal; lang: string }, body: { blocks: DocBlock[]; model: string }, still_mine: () => Promise<boolean>, started_by: string): Promise<"stored" | "skipped" | "account_changed"> {
    if (!(await get_original(job.original.id))) {
      set_message({ kind: "error", text: `"${job.original.title}" 원본이 번역 중에 삭제되어, 끝난 번역 결과는 저장하지 않았습니다.` });
      return "skipped";
    }
    const all = await list_translations();
    const existing = all.find((translation) => translation.original_id === job.original.id && translation.target_lang === job.lang) ?? null;
    const now = new Date().toISOString();
    // 저장된 번역본이 있으면 덮어쓰지 않는다 (2026-12-09 담당자 요청 — 아무것도 누르지 않았는데 이전 번역본이 새 번역으로 바뀌고 검수 완료가 풀렸음).
    // 끝난 번역은 pending_ai에만 적어 두고, 그 번역본을 다시 열면 [적용]·[버리기]를 고른다. 번역문·상태·수정 시각은 그대로
    if (existing) {
      if (!(await still_mine())) return "account_changed";
      const written = await update_translation(existing.id, () => ({ pending_ai: { blocks: body.blocks, model: body.model, at: now } }), started_by);
      // 그사이 그 번역본이 삭제됐으면 적히지 않는다: '완료 · 열어 적용'이 아니라 저장되지 않았다고 알린다 (PR #56 4차 리뷰)
      if (!written) {
        set_message({ kind: "error", text: `"${job.original.title}" ${language_label(job.lang)} 번역본이 번역 중에 삭제되어, 끝난 번역 결과는 저장되지 않았습니다. 필요하면 다시 번역해 주세요.` });
        await refresh();
        return "skipped";
      }
      set_message({ kind: "ok", text: `"${job.original.title}" ${language_label(job.lang)} 번역 완료 · 저장된 번역본은 그대로 · 그 번역본을 열어 새 번역 적용 또는 버리기 선택` });
      await refresh();
      return "stored";
    }
    // 처음 번역(저장된 번역본이 없음)은 덮어쓸 것이 없으므로 바로 임시 저장으로 넣는다
    const next_status: CoaStatus = "draft";
    const entry = { at: now, by: author, action: `AI 번역 (다른 화면으로 이동한 뒤 완료) → ${status_labels[next_status]}` };
    const record: CoaTranslation = {
          id: new_id(),
          original_id: job.original.id,
          target_lang: job.lang,
          country: suggested_country(job.lang, top_country_ref.current),
          label: "",
          blocks: body.blocks,
          status: "draft",
          ai_model: body.model,
          created_at: now,
          created_by: author,
          updated_at: now,
          updated_by: author,
          approved_at: null,
          approved_by: null,
          history: [entry],
    };
    if (!(await still_mine())) return "account_changed";
    await save_translation(record, null, started_by);
    set_message({ kind: "ok", text: `"${job.original.title}" ${language_label(job.lang)} 번역 완료 · 그 번역본에 임시 저장(지금 화면에는 미반영) · 보관함에서 열어 확인` });
    return "stored";
  }

  /**
   * AI가 번역하며 알려 준 원문 언어를 원본 언어로 삼는다 (미확인·등록 때 규칙으로 짐작한 언어 모두 덮어씀, 2026-12-10부터).
   * 예전에 담당자가 직접 고른 언어는 바꾸지 않는다 (최신 기록 기준으로 확인). 화면 안내에 붙일 문구를 돌려준다.
   */
  async function fill_source_lang(job: { original: CoaOriginal; lang: string }, code: string | undefined) {
    if (!code || code === "unknown" || !source_languages.some((language) => language.code === code)) return "";
    let filled = false;
    const next = await update_original(job.original.id, (current) => {
      // 2026-12-10 담당자 요청: 원본 언어는 고르는 칸 없이 AI 판단을 따른다 — 등록 때 규칙으로 정한 언어도 AI 판단으로 덮어씀(예전에 담당자가 고른 언어만 그대로)
      if (current.lang_by === "person" || (current.source_lang === code && current.lang_by === "ai")) return {};
      filled = true;
      return { source_lang: code, lang_by: "ai", updated_at: new Date().toISOString() };
    });
    if (!next || !filled) return "";
    const same = code === job.lang ? ` · 원문이 번역 언어와 같은 ${language_label(code)} — 번역 언어 확인 필요` : "";
    return same;
  }

  /** 끝난 AI 번역 적용: 화면에 넣기만 한다 (그 화면에서 번역이 끝났을 때와 같이 '아직 저장 전') */
  async function apply_pending() {
    const pending = saved?.pending_ai;
    if (!saved || !pending || busy) return;
    if (dirty) {
      const ok = await ask({ title: "끝난 AI 번역 적용", message: "저장하지 않은 수정 있음 · 적용하면 화면의 번역문이 새 AI 번역으로 모두 교체", confirm: "적용", danger: true });
      if (!ok) return;
    }
    const token = doc_token.current;
    const next = await update_translation(saved.id, () => ({ pending_ai: undefined }));
    // 기다리는 사이 다른 문서를 열었으면 그 화면에는 넣지 않는다
    if (doc_token.current !== token) return;
    if (next) set_saved(next);
    // 적용 전 번역문으로 Ctrl+Z 되돌리기 가능
    remember(work_ref.current.blocks);
    set_work((current) => ({ ...current, blocks: drop_source_page_breaks(pending.blocks), ai_model: pending.model }));
    set_dirty(true);
    // 적용 알림은 띄우지 않는다 (2026-12-10 담당자 요청 — '끝난 AI 번역' 줄이 사라지고 번역문이 바뀌는 것으로 보임). 남아 있던 안내 줄만 지운다
    set_message(null);
  }

  async function drop_pending() {
    if (!saved?.pending_ai || busy) return;
    const ok = await ask({ title: "끝난 AI 번역 버리기", message: "적용하지 않은 새 AI 번역 삭제 · 지금 번역본은 그대로 유지", confirm: "버리기", danger: true });
    if (!ok) return;
    const token = doc_token.current;
    const next = await update_translation(saved.id, () => ({ pending_ai: undefined }));
    if (doc_token.current !== token) return;
    if (next) set_saved(next);
    // 버림 알림은 띄우지 않는다 (2026-12-10 담당자 요청 — 확인 창에서 직접 골랐고 '끝난 AI 번역' 줄이 사라지는 것으로 보임)
    set_message(null);
  }

  async function run_ai_translate() {
    if (!original || busy) return;
    if (!ai?.enabled) return set_message({ kind: "error", text: ai?.reason ?? "AI를 사용할 수 없습니다." });
    // 글자를 못 읽었거나 일부 쪽(그림 결과표 등)이 확인 필요면, 또는 담당자가 원하면 원본 파일을 AI가 직접 읽는다
    const use_file = !original.source_text || Boolean(original.missing_pages?.length);
    if (use_file && !ai_readable_mimes.includes(original.mime)) return set_message({ kind: "error", text: "이 문서는 글자를 읽지 못해 번역할 수 없습니다. 원문을 직접 입력해 주세요." });
    // 다시 번역 확인 창은 두지 않는다 (2026-12-10 담당자 요청 — 버튼을 누르면 바로 번역). 번역 중 [취소]하면 지금 번역문이 그대로 남고,
    // 끝나도 화면에만 들어가 '저장 전'이므로 저장하지 않고 나가면 저장된 번역본은 그대로다
    // 번역을 요청한 성적서·언어 (도중에 다른 성적서를 열거나 언어를 바꿔도 결과는 여기에만 저장한다)
    const job = { original, lang: target_lang };
    // 번역을 요청한 계정 (끝났을 때 계정이 바뀌어 있으면 결과를 버린다 — PR #56 2차 리뷰: 같은 브라우저에서 번역 중에 계정을 바꾸면
    // 앞 계정이 요청한 결과가 새 계정의 화면·임시 저장본·끝난 AI 번역으로 들어갈 수 있었음)
    const started_by = await account_id();
    // 적용하지 않은 앞선 번역이 있으면 버린다 (새 번역이 그것을 대신함)
    if (saved?.pending_ai) {
      const token = doc_token.current;
      const cleared = await update_translation(saved.id, () => ({ pending_ai: undefined }));
      if (cleared && doc_token.current === token) set_saved(cleared);
    }
    set_busy("AI가 원본 양식대로 번역하는 중… (30초~2분)");
    set_ai_job({ id: original.id, lang: target_lang, title: original.title });
    set_cancelable(true);
    set_message(null);
    try {
      const form = new FormData();
      form.append("action", "translate");
      form.append("source", original.source_lang);
      form.append("target", job.lang);
      if (use_file) form.append("file", new File([await original_file(original)], original.file_name, { type: original.mime }));
      else {
        form.append("text", original.source_text ?? "");
        // 글자를 읽은 PDF도 원본 파일을 같이 보내 AI가 모양(가로선·표 선·굵기·크기·정렬)을 보게 한다. 글은 읽어 낸 글자 기준
        // (2026-12-10 담당자 요청 — 원본의 가로선이 빠지고, 선 없는 항목 칸이 선 있는 표로 나왔음).
        // 등록 때 AI 글자 인식으로 글자를 읽어 둔 사진(PNG·JPEG·WebP)도 같이 보낸다 (2026-12-10 담당자 확인 — 그림 원본도 열 넓이·합친 칸 등을 옮기게)
        if (ai_readable_mimes.includes(original.mime)) form.append("file", new File([await original_file(original)], original.file_name, { type: original.mime }));
      }
      const reply = (await post_ai(form)) as { blocks: DocBlock[]; model: string; source_language?: string };
      // 화면에 넣거나 초안에 쓰는 순간까지 요청한 계정인지 본다 (PR #56 3차 리뷰 — 응답 직후에만 확인해, 그 뒤 원본 파일·표 서식을 읽는 동안
      // 계정이 바뀌면 앞 계정의 번역이 새 계정에 들어갈 수 있었음). 확인 순서는 coa_ai_job.ts
      const delivered = await deliver_ai_result({
        started_by,
        who: account_id,
        prepare: async () => {
          const lang_note = await fill_source_lang(job, reply.source_language);
          // 원본 서명·직인을 누끼 따서 자동으로 넣던 단계(2026-12-10)는 2026-12-11 담당자 요청으로 뺐다 — 원본에 따라 잘리거나 인쇄 글자가 남았음.
          // 서명 칸은 글만, 서명·직인 이미지는 담당자가 [이미지 넣기]·Ctrl+V로 넣는다
          let marked = reply.blocks;
          // Word 원본: 파일 안에 적힌 모양(정렬·글자 크기·굵기·열 넓이·합친 칸·표 선)을 직접 읽어 넣는다 (2026-12-10 담당자 요청, coa_docx_layout.ts — AI 비용 없음).
          // 못 읽으면 번역은 그대로
          if (job.original.mime === docx_mime) {
            try {
              const layout = await read_docx_layout(new Uint8Array(await (await original_file(job.original)).arrayBuffer()));
              if (layout) marked = apply_docx_layout(marked, layout);
            } catch {
              // 모양 없이 그대로
            }
          }
          // 엑셀 원본도 같은 방식 (칸 서식·열 넓이·합친 칸, coa_xlsx_layout.ts)
          if (job.original.mime === xlsx_mime) {
            try {
              const layout = await read_xlsx_layout(new Uint8Array(await (await original_file(job.original)).arrayBuffer()));
              if (layout) marked = apply_xlsx_layout(marked, layout);
            } catch {
              // 모양 없이 그대로
            }
          }
          // 글자 PDF 원본: 표 칸 정렬을 PDF 안 글자 자리로 정한다 (2026-12-11 담당자 요청, coa_pdf_layout.ts — AI가 왼쪽 정렬 표를 가운데로 알려 줄 때가 있었음).
          // 글자가 없는 스캔 PDF나 못 읽은 파일은 AI가 알려 준 정렬 그대로
          if (job.original.mime === "application/pdf") {
            try {
              // 한 줄짜리 칸(서명 줄 등)의 왼쪽·가운데·오른쪽도 글자 자리로 (2026-12-13 담당자 화면 — 오른쪽 끝 서명 줄을 AI가 가운데로 알려 줌)
              const layout = await read_pdf_layout(await original_file(job.original));
              marked = apply_pdf_line_align(apply_pdf_table_align(marked, layout.segments), layout.lines);
            } catch {
              // 모양 없이 그대로
            }
          }
          // 빈칸이 빠져 값이 옆 칸으로 밀린 표는 원문 줄을 보고 빈칸을 제자리에 다시 넣는다 (서버에서도 한 번 맞추고, 여기서 한 번 더)
          // 번호로 시작하는 줄('1. …')을 AI가 글머리표로 읽어 번호를 떼었으면 원문 줄을 보고 번호를 되돌린다 (with_list_numbers)
          // 칸마다 AI가 처음 번역한 글을 적어 두어, 담당자가 낱말을 바꾸면 '처음 번역과 다름'으로 보이게 한다
          const body = { lang_note, blocks: with_ai_baseline(with_label_tabs(with_signature_lines(without_signature_kind(with_list_numbers(align_tables_to_source(marked, job.original.source_text), job.original.source_text), job.lang), job.original.source_text))), model: reply.model };
          return body;
        },
        on_screen: () => view_ref.current.id === job.original.id && view_ref.current.lang === job.lang,
        show: (body) => {
          const lang_note = body.lang_note;
          // 다시 번역하면 처음부터: 고친 글·넣은 이미지·펜 그림을 모두 새 AI 번역으로 바꾼다 (2026-12-08 담당자 요청 — 넣은 그림이 남아 리셋이 안 된 것처럼 보임)
          // 다시 번역도 Ctrl+Z로 앞 번역문으로 되돌릴 수 있게 기록한다 (처음 번역은 빈 문서라 기록하지 않음)
          if (has_any_target(work_ref.current.blocks)) remember(work_ref.current.blocks);
          set_work((current) => ({ ...current, blocks: body.blocks, ai_model: body.model }));
          set_dirty(true);
          // 완료 알림은 토스트 (2026-12-10 담당자 요청, 저장 버튼 옆 '저장 전' 칩은 같은 날 담당자 요청으로 뺌 — 저장할 것이 있으면 [임시저장]이 켜짐). 원본 언어를 AI가 정했으면 틀렸는지 봐야 하므로 그때만 위쪽 줄에 남긴다
          set_message(lang_note ? { kind: "ok", text: `AI 번역 초안 완성${lang_note}` } : { kind: "ok", text: "AI 번역 초안 완성", toast: true });
        },
        store: (body, still_mine) => store_finished_translation(job, body, still_mine, started_by),
      });
      if (delivered === "account_changed") set_message({ kind: "error", text: `"${job.original.title}" 번역 중에 계정이 바뀌어, 끝난 번역 결과는 넣지 않았습니다. 필요하면 다시 번역해 주세요.` });
    } catch (failure) {
      // 취소 알림은 띄우지 않는다 (2026-12-10 담당자 요청 — 흐리던 번역문이 그대로 돌아오는 것으로 보임)
      if (failure instanceof DOMException && failure.name === "AbortError") set_message(null);
      else set_message({ kind: "error", text: `AI 번역 실패: ${failure instanceof Error ? failure.message : "다시 시도해 주세요."} 기존 번역문은 그대로입니다.` });
    } finally {
      ai_abort.current = null;
      set_cancelable(false);
      set_ai_job(null);
      set_busy("");
    }
  }


  async function update_source(text: string, method: CoaOriginal["read_method"], note: string) {
    if (!original) return;
    const source_lang = original.source_lang === "unknown" ? detect_language(text) : original.source_lang;
    const next = await update_original(original.id, (current) => ({ source_text: text, read_status: "extracted", read_method: method, read_note: note, source_lang, lot: current.lot ?? find_lot(text), updated_at: new Date().toISOString() }));
    if (!next) return set_message({ kind: "error", text: "원본이 삭제되어 저장하지 못했습니다." });
    // 새로 판단한 원본 언어가 번역 언어와 같으면 번역 언어를 다른 언어로 바꾼다 (예: 영어 → 영어 방지)
    if (source_lang === target_lang && !dirty_ref.current && view_ref.current.id === next.id) load(next, default_target(source_lang, top_country), translations);
  }

  async function change_target(lang: string) {
    if (!original || lang === target_lang) return;
    // 방금 저장한 번역본이 목록에 아직 없을 수 있어 새로 읽는다 (옛 목록으로 열면 저장본을 못 찾아 빈 칸으로 열리고, 다시 저장할 때 번역본이 하나 더 생긴다)
    // 목록을 읽은 뒤에 묻는다: 목록을 기다리는 사이 고친 글이 있으면 '저장하지 않은 수정'을 묻고, 답을 들은 바로 그 자리에서 언어를 바꾼다
    // (PR #61 4차 리뷰 2026-12-12 — 묻고 나서 목록을 기다려, 그 사이 고친 글이 경고 없이 사라졌음)
    const token = doc_token.current;
    const lists = await fresh_lists();
    if (!(await leave_ok())) return;
    // 기다리는 사이 다른 성적서를 열었거나 화면을 비웠으면 그만둔다 (옛 성적서로 되돌아가지 않게)
    if (doc_token.current !== token) return;
    load(original, lang, lists?.next_translations ?? translations);
  }

  /** 번역본 저장. status를 주지 않으면 지금 상태 유지 (처음이면 '임시 저장', 검수 완료본을 고쳐 저장하면 '재검수 필요' — PR #44 리뷰) */
  async function save(status?: CoaStatus, action = "임시 저장", extra: Partial<CoaTranslation> = {}) {
    // 저장이 끝나기 전에 다시 누른 저장은 받지 않는다 (같은 번역본이 두 개 생기거나, 앞 저장 결과를 모르는 채 덮어쓰지 않게)
    if (saving.current) {
      set_message({ kind: "error", text: "저장하는 중입니다. 저장이 끝난 뒤 다시 눌러 주세요." });
      return null;
    }
    save_seq.current += 1;
    const run = save_now(status, action, extra);
    saving.current = run;
    try {
      return await run;
    } finally {
      saving.current = null;
    }
  }

  async function save_now(status: CoaStatus | undefined, action: string, extra: Partial<CoaTranslation>) {
    // 저장할 문서는 저장을 누른 이 순간 화면의 것으로 못 박는다. 아래 확인을 기다리는 사이 언어를 바꾸거나 화면을 비워도 그 문서는 섞이지 않는다
    // (PR #61 3차 리뷰 2026-12-12 — 기다린 뒤에 화면을 읽어, 검수 완료 저장 중 언어를 바꾸면 다른 언어 글이 이 번역본의 승인본으로 들어가고
    //  화면을 비우면 빈 문서가 검수 완료로 저장됐음)
    const work = work_ref.current;
    const token = doc_token.current;
    const same_doc = () => doc_token.current === token;
    if (!original || !work.blocks.length) return null;
    // 이 함수가 아는 성적서·언어(original·target_lang·saved)와 화면의 문서가 같은 것일 때만 저장한다
    if (view_ref.current.id !== original.id || view_ref.current.lang !== target_lang) return null;
    // 번역문이 하나도 없는 문서는 검수 완료로 저장하지 않는다
    if (status === "approved" && !has_any_target(work.blocks)) {
      set_message({ kind: "error", text: "번역문이 없어 검수 완료로 저장할 수 없습니다." });
      return null;
    }
    // 그사이 원본이 지워졌으면 저장하지 않는다 (지운 원본의 번역본이 남지 않게)
    if (!(await get_original(original.id))) {
      set_message({ kind: "error", text: "원본이 삭제되어 저장할 수 없습니다." });
      return null;
    }
    // 보관함에서 바꾼 번역본 이름·메모 등 최신 값을 기준으로 저장한다
    const stored = saved ? ((await list_translations()).find((translation) => translation.id === saved.id) ?? saved) : null;
    const now = new Date().toISOString();
    const next_status: CoaStatus = status ?? (!saved ? "draft" : saved.status === "approved" ? "needs_rereview" : saved.status);
    // 검수 완료로 저장하면 칸마다 지금 글을 검수 완료 글로 적는다 (다시 열 때 그대로인 칸의 경고는 숨김)
    // 검수 완료가 아니면(임시 저장 등) 검수 완료 글 기준을 빼서, 검수 때 넘긴 경고도 다시 보이게 한다 (2026-12-08 담당자 요청)
    // 저장을 기다리는 동안 더 고치면 아래에서 '저장 필요'로 남긴다
    const blocks = strip_saved_baseline(next_status === "approved" ? with_approved_baseline(work.blocks) : strip_approved_baseline(work.blocks));
    // 검수 완료한 적이 있는 번역본의 내용을 바꿔 저장할 때만 '수정' 시각을 남긴다 (처음 저장·임시저장본을 고친 저장·상태만 바꾼 저장은 그대로,
    // 2026-12-13 담당자 요청). 검수 완료 글 기록은 내용 수정으로 치지 않는다. 이 값은 지금 화면에 보이지 않는다(보관함 '수정' 표시를 뺌)
    const edited_at = stored?.approved_at && targets_of(stored.blocks) !== targets_of(blocks) ? now : stored?.edited_at;
    const record: CoaTranslation = {
      id: saved?.id ?? new_id(),
      original_id: original.id,
      target_lang,
      country: work.country,
      label: stored?.label ?? work.label,
      note: stored?.note,
      // 아직 적용하지 않은 끝난 AI 번역은 지금 번역문을 저장해도 남긴다 ([적용]·[버리기]를 눌러야 없어짐)
      ...(stored?.pending_ai ? { pending_ai: stored.pending_ai } : {}),
      // 쪽 대조 확인은 검수 완료 때만 남긴다 (초안·검수 대기로 저장하면 지워져, 다음 검수 때 다시 확인)
      pages_confirmed: next_status === "approved" ? (extra.pages_confirmed ?? confirmed_pages_of(stored)) : undefined,
      blocks,
      status: next_status,
      ai_model: work.ai_model,
      created_at: stored?.created_at ?? now,
      created_by: stored?.created_by ?? author,
      updated_at: now,
      updated_by: author,
      edited_at,
      // 검수 완료는 [검수 완료]로 저장할 때만 새로 적는다. 고쳐 저장한 사람은 승인자가 되지 않고 마지막 검수 완료 기록은 남는다
      approved_at: next_status === "approved" ? now : (stored?.approved_at ?? null),
      approved_by: next_status === "approved" ? author : (stored?.approved_by ?? null),
      history: [...(stored?.history ?? []), { at: now, by: author, action: `${action} → ${status_labels[next_status]}` }].slice(-50),
    };
    try {
      // 저장된 기록을 화면 기준으로 삼는다 (팀 보관함은 DB가 상태·사람·시각을 정한다). 검수 완료는 화면에서 대조한 원본 파일 ID와 함께
      const stored_record = await save_translation(record, original.file_id ?? null);
      await update_original(original.id, () => ({ updated_at: now })).catch(() => null);
      // 그사이 다른 문서가 화면에 올라왔으면(막아 두었지만 혹시라도) 그 화면의 상태는 건드리지 않는다 — 저장된 기록만 돌려준다
      if (!same_doc()) return stored_record;
      set_saved(stored_record);
      // 저장을 기다리는 사이 더 고쳤으면 그 글은 아직 저장되지 않았다 — '저장 필요'로 남긴다 (2026-12-12 재검토 1 — 전에는 임시저장이 꺼져 나중 입력이 저장된 것처럼 보였음)
      const now_work = work_ref.current;
      const still_dirty = now_work.blocks !== work.blocks || now_work.country !== work.country || now_work.label !== work.label || now_work.ai_model !== work.ai_model;
      set_dirty(still_dirty);
      // 저장이 끝나기를 기다리던 일(언어 바꾸기·닫기)이 화면이 다시 그려지기 전에 이어지므로, 그쪽이 보는 값도 바로 맞춘다
      dirty_ref.current = still_dirty;
      // 화면에도 바로 반영해 검수 완료 직후 경고가 사라지게 한다
      // (저장을 기다리는 사이 더 고쳤으면 검수 완료 글로 적지 않는다 — 고친 글은 검수 받은 글이 아니다)
      if (next_status === "approved") set_work((current) => (current.blocks === work.blocks ? { ...current, blocks: with_approved_baseline(current.blocks) } : current));
      else set_work((current) => ({ ...current, blocks: strip_approved_baseline(current.blocks) }));
      // 되돌리기 기록의 앞 번역문에는 검수 완료 표시(경고 숨김)를 남기지 않는다 — 되돌린 글은 검수 받은 글이 아니므로 경고를 다시 보인다
      const kept = history_now();
      for (const step of [...kept.past, ...kept.future]) step.blocks = strip_approved_baseline(step.blocks);
      try {
        window.localStorage.setItem(last_key, JSON.stringify({ id: original.id, lang: target_lang }));
      } catch {
        // 무시
      }
      return stored_record;
    } catch (failure) {
      if (same_doc()) set_message({ kind: "error", text: `${failure instanceof CoaStoreError ? failure.message : "저장하지 못했습니다."} 수정 내용은 화면에 그대로 있습니다. 다시 저장해 주세요.` });
      // 팀 보관함: 내용 저장은 됐는데 검수 완료만 거절된 경우 등 — 저장된 번역본을 이 화면의 번역본으로 잡아, 다시 저장할 때 새 번역본을 또 만들지 않게 한다
      if (team_mode && !saved) {
        const lists = await refresh();
        const now_saved = lists?.next_translations.find((translation) => translation.original_id === original.id && translation.target_lang === target_lang);
        if (now_saved && same_doc()) set_saved(now_saved);
      }
      return null;
    }
  }

  async function save_draft() {
    const record = await save(undefined, "임시 저장");
    if (record) set_message({ kind: "ok", text: team_mode ? "임시 저장 완료 · 나만 보는 임시 저장본" : "임시 저장 완료 · 보관함에서 다시 열기 가능", toast: true });
  }

  async function approve() {
    const token = doc_token.current;
    const checked_blocks = work_ref.current.blocks;
    // 판정 낱말을 읽지 못하는 언어면 화면과 같게 판정 낱말은 대조하지 않는다
    const no_judge = unjudged_languages([original?.source_lang, target_lang]).length > 0;
    // 화면과 같게: 처음 AI 번역에서는 맞았는데 내가 고쳐서 원문과 달라진 값은 빨강이 아니라 주황 '내가 고친 곳' (2026-12-11 담당자 지적 —
    // 화면은 '직접 확인 1'인데 이 창은 빨강 '원본과 다른 곳 남음'이었음)
    const partial = Boolean(original?.missing_pages?.length);
    const strict = original ? strict_columns_of(original) : false;
    const first_blocks = first_version(work.blocks);
    const first_checks = without_judgement_words(no_judge, () => verify_blocks(first_blocks, target_lang));
    const checks = without_judgement_words(no_judge, () => verify_blocks(work.blocks, target_lang));
    const source = original ? without_judgement_words(no_judge, () => check_against_source(original.source_text, work.blocks, partial, strict)) : null;
    const first_source = original && source?.available ? without_judgement_words(no_judge, () => check_against_source(original.source_text, first_blocks, partial, strict)) : null;
    // '내가 고친 곳'은 글자만 있는 글로 가른다 (문서 화면의 위치 조정은 고친 것으로 세지 않는다)
    const plain_blocks = plain_view(work.blocks);
    const marked = mark_my_edits(checks, plain_blocks, first_blocks, first_checks, first_source);
    const summary = summarize_checks(marked);
    // AI가 못 읽은 칸의 빠진 값은 아래 '원문 확인 필요'로 세므로 '업로드한 원문과 다른 곳'에서는 뺀다. 내가 고친 칸의 고칠 곳도 뺀다
    const mine_at = source ? my_edit_places(source, first_source, plain_blocks, first_blocks, marked) : new Set<string>();
    const split = source ? split_unread(source, plain_blocks) : null;
    const source_left = split ? split.count - split.fixes.filter((fix) => fix.at !== null && mine_at.has(fix.at)).length : 0;
    // 빨강(고칠 곳): 원본 파일과 다른 값(값이 있는 줄이 통째로 빠진 것 포함), 번역본에 빠진 줄, 저장한 뒤 바뀐 숫자. 주황(직접 확인): 짝 확인·빈 칸·AI가 못 읽은 칸
    const to_fix = source_left > 0 || summary.mismatch > 0 || Boolean(source?.missing_lines.length) || absent_pages(work.blocks, original?.pages).length > 0;
    // 낱말 목록으로 읽은 것이 다름(판정·낱말 비교 표현·시험명과 결과의 짝)은 주황: 칸 검사의 summary.manual(칸에서 [이 경고 무시]한 것은 빠진다)과 원본 대조의 pair_mismatch
    // 낱말만 고친 칸(화면 '내가 고친 곳 — 실수인지 확인', 위 '직접 확인'에 셈)도 주황 (2026-12-11 캡처에서 화면은 '직접 확인 1'인데 창은 상자 없음)
    const to_check = Boolean(source && (source.pair_unverified.length || source.pair_mismatch.length || source.column_unsure.length)) || summary.empty > 0 || summary.unclear > 0 || summary.manual > 0 || summary.mine > 0 || mine_at.size > 0 || summary.edited > 0 || summary.saved_edited > 0;
    const ok = await ask({
      title: "검수 완료 저장",
      message: (
        <>
          {/* 남은 표시가 있으면 상자 하나로만 알린다: 무엇이 남았는지 한 줄, 어디서 보는지·저장하면 어떻게 되는지 한 줄 (2026-12-10 담당자 요청 — 줄이 많아 복잡했음).
              검수 완료 = 검수가 끝남: 남은 표시는 확인한 것으로 기록되어 다시 열 때 숨는다 (그 뒤 고친 칸은 다시 표시). 자세한 내용은 번역본 칸 위 [자세히]에서 본다 */}
          {to_fix || to_check ? (
            <p className={styles.alert} style={to_fix ? undefined : { background: "#fff7ed", color: "#b45309", borderColor: "#fed7aa" }}>
              {/* 문구는 담당자 시안대로 (2026-12-11): 색(빨강 고칠 곳·주황 직접 확인만)은 그대로, 글은 두 경우 같게 */}
              <b style={{ display: "block" }}>확인이 필요한 항목이 남아 있습니다</b>
              <span style={{ display: "block", marginTop: ".125rem", fontSize: ".8125rem" }}>번역본에서 표시된 항목을 확인해 주세요.</span>
            </p>
          ) : (
            <p>현재 번역본을 &lsquo;검수 완료&rsquo; 상태로 저장</p>
          )}
        </>
      ),
      // 창 제목·안내 문장이 이미 '검수 완료'를 말하므로 버튼은 짧게 (2026-12-05 담당자 요청)
      confirm: "저장",
      check: "원본과 번역본의 모든 항목을 대조하고 확인했습니다.",
      // 원본에 '확인 필요' 쪽(그림 결과표)이 있으면 그 쪽을 원본 PDF와 직접 대조했다는 확인을 따로 받는다
      checks: original?.missing_pages?.length ? [`원본 ${original.missing_pages.join(", ")}쪽(그림으로 된 결과표)을 원본 PDF와 직접 대조했습니다.`] : undefined,
    });
    if (!ok) return;
    // 검수 완료로 저장하는 것은 위에서 확인한 바로 그 문서여야 한다 (확인 창이 떠 있는 사이 끝난 AI 번역 등으로 화면이 바뀌었으면 다시 확인)
    if (doc_token.current !== token || work_ref.current.blocks !== checked_blocks) {
      set_message({ kind: "error", text: "확인하는 사이 번역본이 바뀌었습니다. 내용을 확인한 뒤 [검수 완료]를 다시 눌러 주세요." });
      return;
    }
    const record = await save("approved", "검수 완료", { pages_confirmed: original?.missing_pages ?? [] });
    if (record) set_message({ kind: "ok", text: team_mode ? "검수 완료 저장 · 모든 팀원의 보관함에 공유" : "검수 완료 저장 · 보관함에서 다시 열기·내보내기 가능", toast: true });
  }

  async function do_export(kind: "docx" | "pdf") {
    set_show_export(false);
    // 저장을 기다리는 사이 다시 누른 내보내기는 받지 않는다 (같은 문서를 두 번 저장하지 않게)
    if (!original || exporting.current) return;
    exporting.current = true;
    try {
      await export_now(kind, original);
    } finally {
      exporting.current = false;
    }
  }

  async function export_now(kind: "docx" | "pdf", original: CoaOriginal) {
    let record = saved;
    // 방금 저장한 문서인지 (그러면 저장본이 곧 저장한 순간의 화면이다)
    const just_saved = dirty || !record;
    // 저장하는 순간의 미리보기가 계산한 그림 자리 — 저장을 기다리는 사이 화면이 바뀌어도 저장한 문서에 맞는 것을 쓴다
    const fix_then = image_fix.current;
    if (dirty || !record) {
      const ok = await ask({ title: "저장 후 내보내기", message: "화면의 번역본을 임시 저장한 뒤 내보내기 진행", confirm: "내보내기" });
      if (!ok) return;
      record = await save(undefined, "내보내기 전 저장");
      if (!record) return;
      // 저장했으므로 앞의 안내(원본 언어 판단 등)를 그대로 두지 않는다. 저장 알림은 띄우지 않음 (2026-12-10 담당자 요청 — 바로 앞 '저장하고 내보내기'를 직접 골랐고 곧 내보내기가 열림)
      set_message(null);
    }
    const data = export_data(original, record);
    // 쪽 경계에 걸친 그림은 미리보기가 계산한 자리로 — 출력에만 쓰고 문서는 그대로 (리뷰 6)
    // 내보내는 것은 언제나 저장본이다 (2026-12-12 재검토 1 — 화면의 글을 내보내면, 저장을 기다리는 사이 고친 글이 저장본과 다르게 나갔음).
    // 방금 저장한 문서는 저장본 그대로(저장한 순간의 화면과 글자 하나까지 같다), 고치지 않은 문서는 화면에 올릴 때와 같은 정리를 거친 것(data.blocks).
    // 그림 자리 보정은 문서 모양이 저장본과 같은 계산만 쓴다 (with_image_fix가 가린다)
    const blocks = just_saved ? record.blocks : data.blocks;
    const fixed = with_image_fix(blocks, fix_then);
    export_as(kind, { ...data, blocks: fixed === blocks ? with_image_fix(blocks, image_fix.current) : fixed });
  }

  /** 지금 작업 중인 CoA를 닫고 초기 화면으로 (원본·번역본은 보관함에 그대로 남는다) */
  async function close_work() {
    if (!(await leave_ok())) return;
    set_current_id(null);
    set_saved(null);
    set_work({ blocks: [], country: null, label: "", ai_model: null });
    doc_token.current += 1;
    set_doc_gen((n) => n + 1);
    set_dirty(false);
    set_message(null);
    try {
      // 다시 접속해도 초기 화면이 보이도록 "닫음"을 기억한다
      window.localStorage.setItem(last_key, JSON.stringify({ closed: true }));
    } catch {
      // 무시
    }
  }

  async function remove_original(item: CoaOriginal) {
    const count = translations.filter((translation) => translation.original_id === item.id).length;
    // 팀 보관함: 원본은 팀원 모두의 자료 → PM이 정한 확인 문구 그대로 (2026-12-10)
    const ok = await ask({
      title: "원본 삭제",
      message: <DeleteMessage name={item.title} detail={count ? `원본과 번역본 ${count}건 함께 삭제` : "원본 삭제"} warn={team_mode ? shared_delete_text : "지우면 되돌릴 수 없습니다."} />,
      confirm: "삭제",
      danger: true,
    });
    if (!ok) return;
    // 진행 중인 저장이 끝난 뒤에 지운다 (지운 뒤에 저장이 끝나 번역본이 되살아나지 않게)
    await wait_save();
    try {
      await delete_original(item.id);
    } catch (failure) {
      set_message({ kind: "error", text: failure instanceof Error ? failure.message : "원본을 삭제하지 못했습니다." });
      return;
    }
    if (item.id === current_id) {
      set_current_id(null);
      set_saved(null);
      set_work({ blocks: [], country: null, label: "", ai_model: null });
      doc_token.current += 1;
      set_doc_gen((n) => n + 1);
      set_dirty(false);
    }
  }

  async function remove_translation(item: CoaTranslation) {
    // 팀 보관함: 저장한 결과는 PM 확인 문구, 내 임시 저장본은 나만 보던 자료라 지워도 다른 팀원 목록은 그대로
    const lang = language_label(item.target_lang);
    const message = !team_mode ? (
      <DeleteMessage name={`${lang} 번역본`} detail="번역본만 삭제 · 원본은 그대로" warn="지우면 되돌릴 수 없습니다." />
    ) : item.shared ? (
      <DeleteMessage name={`${lang} 번역본`} detail="팀 보관함의 저장 결과" warn={shared_delete_text} />
    ) : (
      <DeleteMessage name={`${lang} 내 임시 저장본`} detail={item.shared_id ? "팀원 모두가 보는 저장 결과는 그대로" : "다른 팀원에게는 보이지 않던 자료"} warn="지우면 되돌릴 수 없습니다." />
    );
    const ok = await ask({ title: item.shared || !team_mode ? "번역본 삭제" : "임시 저장본 삭제", message, confirm: "삭제", danger: true });
    if (!ok) return;
    await wait_save();
    try {
      await delete_translation(item.id);
    } catch (failure) {
      set_message({ kind: "error", text: failure instanceof Error ? failure.message : "번역본을 삭제하지 못했습니다." });
      return;
    }
    if (saved?.id === item.id) {
      set_saved(null);
      set_work((current) => ({ ...current, blocks: [] }));
      doc_token.current += 1;
      set_doc_gen((n) => n + 1);
      set_dirty(false);
      // 내 임시 저장본을 지웠고 뒤에 팀의 저장 결과가 있으면 그것을 다시 연다
      if (team_mode && !item.shared && item.shared_id) void open(item.original_id, item.target_lang);
    }
  }

  const has_blocks = work.blocks.length > 0;
  // 원본의 '확인 필요' 쪽 중 지금 번역본에서 아직 대조 확인하지 않은 쪽 (검수 완료본이어도 다시 확인해 저장할 수 있게)
  const unconfirmed_pages = original ? (original.missing_pages ?? []).filter((page) => !confirmed_pages_of(saved).includes(page)) : [];

  // 맨 위 제목 줄('CoA 등록 및 번역' · [CoA 보관함] · [+ 신규 CoA 등록])은 뺐다 (2026-12-10 담당자).
  // [보관함]은 공통 위쪽 줄 오른쪽(국가 선택을 가린 자리)에 둔다. 공통 틀 파일은 고치지 않고, CoA 화면이 그 줄 안에 버튼을 끼워 넣는다
  // — 공통 틀에 `.top_bar`가 없으면 버튼이 나오지 않으므로 틀이 바뀌면 함께 확인할 것
  const archive_button = top_bar
    ? createPortal(
        <button type="button" className={styles.top_archive} onClick={() => set_show_archive(true)}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4.2l1.8 2h9A1.5 1.5 0 0 1 21 9.5v8A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          </svg>
          보관함
          {originals.length > 0 && <span className={styles.top_archive_count}>{originals.length}</span>}
        </button>,
        top_bar,
      )
    : null;
  // [+ 신규]는 뺐다 (2026-12-10 담당자): 새로 등록하려면 작업 화면 비우기(휴지통)로 처음 화면에 돌아가 올리기 칸을 쓴다

  return (
    <div className={styles.page} ref={page_ref}>
      {archive_button}
      {message?.toast && <Toast text={message.text} on_close={close_message} />}
      {/* 화면 제목은 화면 읽기 프로그램용으로만 남긴다 */}
      <h1 className={styles.sr_only}>CoA 등록 및 번역</h1>

      {!loaded ? (
        <p className={styles.hint}>보관함 불러오는 중…</p>
      ) : !original ? (
        <>
          {/* 초기 화면: 파일을 끌어다 놓거나 고르면 그 파일이 들어간 등록 창이 열린다 (제품만 고르면 등록) */}
          <section className={`${styles.card} ${styles.first_upload}`} aria-label="원본 올리기">
            <label
              className={styles.upload_drop}
              data-over={drop_over || undefined}
              onDragOver={(event) => {
                event.preventDefault();
                set_drop_over(true);
              }}
              onDragLeave={() => set_drop_over(false)}
              onDrop={(event) => {
                event.preventDefault();
                set_drop_over(false);
                const file = event.dataTransfer.files?.[0];
                if (file) open_new(file);
              }}
            >
              <span className={styles.file_icon} aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                  <path d="M14 3v5h5" />
                  <path d="M12 17v-6" />
                  <path d="m9.5 13.5 2.5-2.5 2.5 2.5" />
                </svg>
              </span>
              <span className={styles.upload_text}>
                <strong>{originals.length ? "새 CoA 등록 또는 보관함에서 열기" : "새 CoA 등록"}</strong>
                <span>파일 끌어다 놓기 또는 눌러서 선택 · PDF, Word, Excel, 이미지(PNG·JPG) · 최대 20MB</span>
              </span>
              <input
                ref={file_input_ref}
                type="file"
                accept={original_accept}
                className={styles.sr_only}
                aria-label="원본 파일 선택"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) open_new(file);
                }}
              />
            </label>
          </section>
          {message && !message.toast && <MessageBox message={message} on_close={() => set_message(null)} />}
          <PaneTabs view={pane_view} on_change={set_pane_view} />
          <div className={`${styles.compare} ${styles.compare_first}`} data-view={pane_view}>
            {[
              { title: "원본", kind: "source", note: "새로 등록하거나 보관함에서 연 CoA 표시" },
              { title: "번역본", kind: "target", note: "원본과 같은 양식의 번역본 표시" },
            ].map((pane) => (
              <section key={pane.title} className={styles.pane} aria-label={`${pane.title} (비어 있음)`}>
                <div className={styles.pane_head}>
                  <div className={styles.pane_title}>{pane.title}</div>
                </div>
                {/* 빈 칸: 꾸밈 없이 안내 글 한 줄만 */}
                <div className={`${styles.pane_body} ${styles.first_body}`}>
                  <span className={styles.first_icon} aria-hidden="true">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                      <path d="M14 3v5h5" />
                      {pane.kind === "source" ? (
                        <path d="M9 13h6M9 16.5h4" />
                      ) : (
                        <path d="m9 17 3-6.5 3 6.5M10 15h4" />
                      )}
                    </svg>
                  </span>
                  <span className={styles.first_note}>{pane.note}</span>
                </div>
              </section>
            ))}
          </div>
        </>
      ) : (
        <>
          {/* 작업 줄 (한 줄, 작업 순서대로): 파일 │ 원본 언어 → 번역 언어 + AI 번역 │ 지우기 · 다운로드 │ 임시저장 · 저장 */}
          <section className={`${styles.card} ${styles.top_line}`} aria-label="현재 작업 정보">
            <div className={styles.work_file}>
              <span className={styles.file_icon_plain} aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                  <path d="M14 3v5h5" />
                  <path d="M9 13h6M9 17h4" />
                </svg>
              </span>
              <div className={styles.work_file_text}>
                <span className={styles.file_line}>
                  <span className={styles.file_name}>{original.file_name}</span>
                  {/* 12/14 27차(채채: 밑줄 [변경]이 잘 안 보임) → 테두리 작은 알약 [파일 변경] */}
                  <button type="button" className={styles.change_link} onClick={() => void change_file()}>파일 변경</button>
                </span>
                <span className={styles.field_note}>
                  {type_label(original.mime)}{original.pages ? ` · ${original.pages}쪽` : ""} · {format_day(original.created_at)} 업로드
                  {/* 이미지 쪽 표시는 뺐다 (2026-12-08 담당자 요청): 번역본 대조 줄의 회색 안내·쪽 구분선과 겹침 */}
                </span>
              </div>
            </div>

            <span className={styles.top_sep} aria-hidden="true" />

            <div className={styles.top_langs}>
              {/* 원본 언어: 고르는 목록 없이 상자에 '원문'만 (2026-12-10 담당자 요청). [AI 번역]을 하면 '원문' 대신 AI가 판단한 언어 이름('영어')만.
                  등록 때 규칙으로 짐작한 언어는 화면에 내지 않고 번역 언어 목록에서 빼는 데만 쓴다 */}
              <span className={styles.lang_field}>
              <span
                className={`${styles.select} ${styles.source_box}`}
                role="note"
                aria-label="원본 언어"
              >
                {(original.lang_by === "ai" || original.lang_by === "person") && original.source_lang !== "unknown" ? language_label(original.source_lang) : "원문"}
              </span>
              </span>
              <span className={styles.lang_arrow} aria-hidden="true">→</span>
              <label className={styles.lang_field}>
                <LanguageSelect
                  className={styles.select}
                  aria_label="번역 언어"
                  value={target_lang}
                  exclude={original.source_lang}
                  keep={translations.filter((translation) => translation.original_id === original.id).map((translation) => translation.target_lang)}
                  on_change={(code) => change_target(code)}
                />
              </label>
              <button type="button" className={`${styles.button_ai} ${styles.top_ai}`} onClick={() => run_ai_translate()} disabled={Boolean(busy) || !ai?.enabled || (!original.source_text && !ai_readable_mimes.includes(original.mime))}>
                AI 번역
              </button>
            </div>

            <span className={styles.top_sep} aria-hidden="true" />

            <div className={styles.top_actions_line}>
              {/* 12/14 반응형: 좁은 화면에서는 비우기·내보내기·임시저장을 [⋯] 안으로, [저장]만 밖에 (넓은 화면은 그대로) */}
              <MobileMore>
                <button type="button" className={styles.button_clear} onClick={close_work} disabled={Boolean(busy)} aria-label="작업 화면 비우기">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
                  </svg>
                </button>
                <span ref={export_ref} className={styles.menu_wrap}>
                  {/* 12/14 26차(채채: 다운로드 문구 통일): 라벨링 탭과 같은 [내보내기 ⌄] + 형식 이름만 */}
                  <button type="button" className={`${styles.button} ${styles.export_menu_btn}`} aria-haspopup="menu" aria-expanded={show_export} onClick={() => set_show_export((value) => !value)} disabled={Boolean(busy)}>
                    내보내기
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" /></svg>
                  </button>
                  {show_export && (
                    <span className={`${styles.menu} ${styles.menu_down}`} role="menu">
                      {/* 번역본 내보내기 (원본 파일 내려받기는 보관함에서) */}
                      <button type="button" role="menuitem" disabled={!has_blocks} onClick={() => do_export("pdf")}>PDF (.pdf)</button>
                      <button type="button" role="menuitem" disabled={!has_blocks} onClick={() => do_export("docx")}>Word (.docx)</button>
                    </span>
                  )}
                </span>
                <span className={styles.top_sep} aria-hidden="true" />
                <button type="button" className={styles.button} onClick={save_draft} disabled={Boolean(busy) || !has_blocks || (!dirty && Boolean(saved))}>임시저장</button>
              </MobileMore>
              <button type="button" className={styles.button_primary} onClick={approve} disabled={Boolean(busy) || !has_any_target(work.blocks) || (saved?.status === "approved" && !dirty && !unconfirmed_pages.length)}>
                저장
              </button>
            </div>
          </section>

          {((busy && !job_here) || (message && !message.toast)) && (
            <div aria-live="polite">
              {busy && !job_here ? (
                <div className={styles.progress_row}>
                  <p className={styles.progress} role="status">
                    <span className={styles.spinner} aria-hidden="true" />
                    {/* 다른 성적서·언어를 보는 중이면 어느 번역인지 알린다 (지금 칸의 번역으로 오해하지 않게) */}
                    {ai_job ? `"${ai_job.title}" ${language_label(ai_job.lang)} 번역 중… (끝나면 그 번역본에 임시 저장)` : busy}
                  </p>
                  {/* AI 번역 중에만: 진행 문구 바로 옆 [취소]로 번역 중단 */}
                  {cancelable && (
                    <button type="button" className={`${styles.button} ${styles.small}`} onClick={() => ai_abort.current?.abort()}>
                      취소
                    </button>
                  )}
                </div>
              ) : message && !message.toast ? (
                <MessageBox message={message} on_close={() => set_message(null)} />
              ) : null}
            </div>
          )}

          {/* 번역 중에 다른 성적서를 열어 화면에 넣지 못한 AI 번역: 저장된 번역본은 그대로 두고 여기서 고른다 */}
          {saved?.pending_ai && !job_here && (
            <div className={`${styles.alert_info} ${styles.message_box}`} role="status" data-pending="">
              <span>
                끝난 AI 번역이 있습니다 ({new Date(saved.pending_ai.at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })} 완료). 아직 적용하지 않아 지금 보이는 번역본은 이전 그대로입니다.
              </span>
              <span className={styles.pending_actions}>
                <button type="button" className={styles.button} onClick={() => void drop_pending()} disabled={Boolean(busy)}>
                  버리기
                </button>
                <button type="button" className={styles.button_primary} onClick={() => void apply_pending()} disabled={Boolean(busy)}>
                  적용
                </button>
              </span>
            </div>
          )}
          <PaneTabs view={pane_view} on_change={set_pane_view} />
          <div className={`${styles.compare} ${styles.compare_tall}`} data-view={pane_view}>
{file_pending(original) ? (
              // 팀 보관함: 원본 파일을 받아 오는 동안
              <section className={styles.pane} aria-label="원본 (불러오는 중)">
                <div className={styles.pane_head}>
                  <div className={styles.pane_title}>원본</div>
                </div>
                <div className={styles.pane_body} style={{ background: "var(--color_surface)", padding: ".75rem" }}>
                  <p className={styles.hint}>원본 파일 불러오는 중…</p>
                </div>
              </section>
            ) : (
                        <OriginalPane
              key={original.id}
              file={original.file}
              pages={original.pages ?? null}
              mime={original.mime}
              source_text={original.source_text}
              title={original.file_name}
              actions={
                <div className={styles.top_actions}>
                  <button type="button" className={styles.button} onClick={() => set_manual("")}>원문 직접 입력</button>
                </div>
              }
            />
            )}
            <TranslationPane
              key={`${original.id}:${target_lang}`}
              target_lang={target_lang}
              blocks={work.blocks}
              can_undo={can_undo}
              on_undo={() => step_history(true)}
              source_text={original.source_text}
              missing_pages={original.missing_pages}
              unconfirmed_pages={unconfirmed_pages}
              total_pages={original.pages}
              strict_columns={strict_columns_of(original)}
              unjudged_langs={unjudged_languages([original.source_lang, target_lang])}
              on_output_fix={(fix) => {
                image_fix.current = fix;
              }}
              on_change={(blocks, merge) => {
                remember(work_ref.current.blocks, merge);
                work_ref.current = { ...work_ref.current, blocks };
                set_work((current) => ({ ...current, blocks }));
                set_dirty(true);
              }}
              header={
                <>
                  <span className={styles.pane_icon} data-tone="green" aria-hidden="true">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m5 8 6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6" />
                    </svg>
                  </span>
                  <span>번역본</span>
                </>
              }
              working={
                job_here ? (
                  <div className={styles.working} role="status" aria-live="polite">
                    <span className={styles.spinner} aria-hidden="true" />
                    <strong>AI가 원본 양식대로 번역하는 중…</strong>
                    <span>30초~2분 걸립니다.{has_any_target(work.blocks) ? " 취소하면 지금 번역문이 그대로 남습니다." : ""}</span>
                    {cancelable && (
                      <button type="button" className={`${styles.button} ${styles.small}`} onClick={() => ai_abort.current?.abort()}>
                        취소
                      </button>
                    )}
                  </div>
                ) : undefined
              }
              empty={
                original.source_text ? (
                  <>
                    {/* 글자를 못 읽은 경우와 같은 모양: 아이콘 · 굵은 한 줄 · 회색 안내 한 줄 (번역은 위쪽 [AI 번역]) */}
                    <div className={styles.no_text}>
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                        <path d="M14 3v5h5" />
                        <path d="M9 13h6M9 17h4" />
                      </svg>
                      <strong>번역본 없음</strong>
                      <span>위쪽 [AI 번역]으로 번역 시작</span>
                    </div>
                    {/* 번역본은 AI 번역으로만 만든다 (AI 처음 번역 기록이 없는 번역본이 보관함에 들어가지 않게 — 담당자 요청으로 [직접 번역 시작] 삭제) */}
                    {!ai?.enabled && ai && <p className={styles.hint}>{ai.reason}</p>}
                  </>
                ) : (
                  <>
                    {ai_readable_mimes.includes(original.mime) && ai?.enabled ? (
                      <div className={styles.no_text}>
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4" />
                          <path d="M14 3v5h5v3" />
                          <circle cx="16.5" cy="16.5" r="3" />
                          <path d="m21 21-2.4-2.4" />
                        </svg>
                        <strong>원본 문서의 텍스트를 추출하지 못했습니다.</strong>
                        <span>상단의 &lsquo;AI 번역&rsquo;을 눌러 문서 인식 및 번역을 시도해 주세요.</span>
                      </div>
                    ) : (
                      <>
                        <p>원본에서 글자를 읽지 못했습니다 ({original.read_note.replace(/[.\s]*AI 글자 인식이 필요합니다\.?/, "").replace(/\.$/, "")}).</p>
                        {/* AI를 쓸 수 없을 때(키 없음·지원하지 않는 파일)만 원문을 직접 넣는 길을 남긴다 */}
                        {!ai?.enabled && ai && <p className={styles.hint}>{ai.reason}</p>}
                        <div className={styles.top_actions}>
                          <button type="button" className={styles.button} onClick={() => set_manual("")}>원문 직접 입력</button>
                        </div>
                      </>
                    )}
                  </>
                )
              }
            />
          </div>
        </>
      )}

      {show_new && (
        <NewCoaDialog
          author={author}
          initial_file={new_file}
          on_close={() => {
            set_show_new(false);
            set_new_file(null);
          }}
          on_created={async (item) => {
            // 등록 창은 목록을 읽은 뒤에 닫는다 (창이 닫힌 뒤 목록을 기다리는 사이 고친 글이 사라지지 않게)
            const lists = await fresh_lists();
            set_show_new(false);
            set_new_file(null);
            load(item, undefined, lists?.next_translations ?? []);
          }}
        />
      )}

      {show_archive && (
        <CoaArchive
          originals={originals}
          translations={translations}
          current_id={current_id}
          filter={filter}
          on_filter={set_filter}
          on_close={() => set_show_archive(false)}
          on_open={(id, lang) => open(id, lang)}
          on_pin={(item) => void update_original(item.id, (current) => ({ pinned: !current.pinned })).catch((failure) => set_message({ kind: "error", text: failure instanceof Error ? failure.message : "저장하지 못했습니다." }))}
          on_edit_original={async (item, changes) => {
            await update_original(item.id, () => ({ ...changes, updated_at: new Date().toISOString() }));
          }}
          on_edit_translation={async (item, changes) => {
            await update_translation(item.id, () => ({ ...changes, updated_at: new Date().toISOString() }));
            // 지금 열려 있는 번역본이면 화면 값도 바꿔, 다음 저장 때 옛 이름으로 덮어쓰지 않게 한다
            if (saved?.id === item.id) {
              set_saved((current) => (current ? { ...current, ...changes } : current));
              set_work((current) => ({ ...current, label: changes.label }));
            }
          }}
          on_delete_original={remove_original}
          on_delete_translation={remove_translation}
        />
      )}

      {manual !== null && original && (
        <CoaDialog
          title="원문 직접 입력"
          on_close={() => set_manual(null)}
          wide
          footer={
            <>
              <button type="button" className={styles.button} onClick={() => set_manual(null)}>취소</button>
              <button
                type="button"
                className={styles.button_primary}
                disabled={manual.trim().length < 5}
                onClick={async () => {
                  await update_source(manual.trim(), "manual", "담당자가 직접 입력");
                  set_manual(null);
                }}
              >
                원문 저장
              </button>
            </>
          }
        >
          <p className={styles.hint}>원본에 적힌 그대로 입력합니다. 표의 칸은 탭 또는 &quot; | &quot;로 나누면 번역본에서도 표로 유지됩니다. 숫자·단위·LOT는 원본과 똑같이 적어 주세요.</p>
          <textarea className={styles.textarea} style={{ minHeight: "18rem" }} value={manual} onChange={(event) => set_manual(event.target.value)} placeholder={"예)\nCERTIFICATE OF ANALYSIS\nProduct: ...\nTest item | Result | Unit | Method"} />
        </CoaDialog>
      )}

      {ask_node}
      {export_node}
    </div>
  );
}
