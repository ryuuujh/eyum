"use client";

// CoA 등록 및 번역 작업 화면.
// [상단] 제목 · CoA 보관함 · 신규 CoA 등록
// [현재 작업 카드] 원본 파일 · 제품 · 원본 언어 · 번역 언어 · 사용 국가 · 번역본 상태 / 오른쪽 아래 AI 번역 · 임시 저장 · 검수 완료 · 내보내기
// [비교] 왼쪽 50% 원본 미리보기, 오른쪽 50% 번역본 편집 (각각 스크롤·확대·전체화면)
// AI 결과는 검수 전 초안이다. 검수 완료는 회사 담당자의 번역 확인이며 규제 적합성·공식 승인이 아니다.
import { useCallback, useEffect, useRef, useState } from "react";
import { useAccount } from "../login_management/account_session";
import { absent_pages, align_tables_to_source, without_signature_kind, check_against_source, find_lot, has_any_target, split_unread, summarize_checks, strip_approved_baseline, strip_saved_baseline, verify_blocks, without_judgement_words, with_ai_baseline, with_approved_baseline, with_saved_baseline, type DocBlock } from "./coa_document";
import { CoaArchive, empty_filter, type ArchiveFilter } from "./coa_archive";
import { CoaDialog, useAsk } from "./coa_dialog";
import { export_data } from "./coa_export";
import { useExportName } from "./coa_export_dialog";
import { ai_readable_mimes, original_accept } from "./coa_files";
import { detect_language, language_label, source_languages, suggested_country, target_languages, unjudged_languages } from "./coa_languages";
import { NewCoaDialog } from "./coa_new_dialog";
import { OriginalPane, TranslationPane } from "./coa_panes";
import { LanguageSelect } from "./coa_target_select";
import {
  CoaStoreError,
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
} from "./coa_storage";
import styles from "./coa.module.css";

type Work = { blocks: DocBlock[]; country: string | null; label: string; ai_model: string | null };
type AiInfo = { enabled: boolean; model: string; reason: string | null };
type Message = { kind: "ok" | "error"; text: string } | null;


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

function default_target(source: string, top_country: string | null) {
  const preferred = top_country === "FR" ? "fr" : "en";
  if (preferred !== source) return preferred;
  return target_languages.find((language) => language.code !== source)?.code ?? "en";
}

/** 안내·오류 문구 상자. 오른쪽 X로 닫는다 */
function MessageBox({ message, on_close }: { message: NonNullable<Message>; on_close: () => void }) {
  return (
    <div className={`${message.kind === "error" ? styles.alert : styles.alert_info} ${styles.message_box}`} role={message.kind === "error" ? "alert" : "status"}>
      <span>{message.text}</span>
      <button type="button" className={styles.message_close} onClick={on_close} aria-label="안내 닫기" title="닫기">
        ×
      </button>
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
  const [busy, set_busy] = useState("");
  const [message, set_message] = useState<Message>(null);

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
        form.append("file", new File([target.file], target.file_name, { type: target.mime }));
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
      set_work(record ? { blocks: with_saved_baseline(without_signature_kind(record.status === "approved" ? record.blocks : strip_approved_baseline(record.blocks), chosen)), country: record.country, label: record.label, ai_model: record.ai_model } : { blocks: [], country: suggested_country(chosen, country), label: "", ai_model: null });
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

  async function leave_ok() {
    if (!dirty) return true;
    return ask({ title: "저장하지 않은 수정", message: "저장하지 않은 번역 수정이 있습니다. 저장하지 않고 이동하면 수정 내용이 사라집니다.", confirm: "저장하지 않고 이동", danger: true });
  }

  async function open(original_id: string, lang?: string) {
    if (!(await leave_ok())) return;
    const lists = await refresh();
    const item = lists?.next_originals.find((entry) => entry.id === original_id);
    if (item && lists) load(item, lang, lists.next_translations);
    set_show_archive(false);
  }

  // 진행 중인 AI 요청 (오른쪽 [취소]로 끊는다)
  const ai_abort = useRef<AbortController | null>(null);
  const [cancelable, set_cancelable] = useState(false);
  // 번역 중인 성적서·언어: 그 번역본을 보고 있으면 번역본 칸 가운데에, 다른 것을 보고 있으면 위 진행 줄에 보인다
  const [ai_job, set_ai_job] = useState<{ id: string; lang: string; title: string } | null>(null);
  const job_here = Boolean(ai_job && original && ai_job.id === original.id && ai_job.lang === target_lang);

  async function post_ai(form: FormData) {
    const controller = new AbortController();
    ai_abort.current = controller;
    const response = await fetch("/certificates/api/ai", { method: "POST", body: form, signal: controller.signal });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error((body as { error?: string }).error ?? `AI 처리 실패 (${response.status})`);
    return body;
  }

  /** 화면이 바뀐 뒤 끝난 AI 번역 (지금 화면은 건드리지 않음): 저장된 번역본이 있으면 덮어쓰지 않고 '끝난 AI 번역'으로 적어 두고, 처음 번역이면 '임시 저장'으로 넣는다 */
  async function store_finished_translation(job: { original: CoaOriginal; lang: string }, body: { blocks: DocBlock[]; model: string }) {
    if (!(await get_original(job.original.id))) {
      set_message({ kind: "error", text: `"${job.original.title}" 원본이 번역 중에 삭제되어, 끝난 번역 결과는 저장하지 않았습니다.` });
      return;
    }
    const all = await list_translations();
    const existing = all.find((translation) => translation.original_id === job.original.id && translation.target_lang === job.lang) ?? null;
    const now = new Date().toISOString();
    // 저장된 번역본이 있으면 덮어쓰지 않는다 (2026-12-09 담당자 요청 — 아무것도 누르지 않았는데 이전 번역본이 새 번역으로 바뀌고 검수 완료가 풀렸음).
    // 끝난 번역은 pending_ai에만 적어 두고, 그 번역본을 다시 열면 [적용]·[버리기]를 고른다. 번역문·상태·수정 시각은 그대로
    if (existing) {
      await update_translation(existing.id, () => ({ pending_ai: { blocks: body.blocks, model: body.model, at: now } }));
      set_message({ kind: "ok", text: `"${job.original.title}" ${language_label(job.lang)} 번역이 끝났습니다. 저장된 번역본은 그대로 두었습니다. 그 번역본을 열면 새 번역을 적용하거나 버릴 수 있습니다.` });
      await refresh();
      return;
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
    await save_translation(record);
    set_message({ kind: "ok", text: `"${job.original.title}" ${language_label(job.lang)} 번역이 끝나 그 번역본에 임시 저장했습니다. 지금 화면에는 넣지 않았습니다. 보관함에서 열어 확인해 주세요.` });
  }

  /**
   * AI가 번역하며 알려 준 원문 언어로 '미확인' 원본 언어를 채운다 (사진 PDF처럼 등록 때 글자가 없어 못 정한 경우).
   * 담당자가 고른 언어나 이미 정해진 언어는 바꾸지 않는다 (최신 기록 기준으로 확인). 화면 안내에 붙일 문구를 돌려준다.
   */
  async function fill_source_lang(job: { original: CoaOriginal; lang: string }, code: string | undefined) {
    if (!code || code === "unknown" || !source_languages.some((language) => language.code === code)) return "";
    let filled = false;
    const next = await update_original(job.original.id, (current) => {
      if (current.source_lang !== "unknown" || current.lang_by === "person") return {};
      filled = true;
      return { source_lang: code, lang_by: "ai", updated_at: new Date().toISOString() };
    });
    if (!next || !filled) return "";
    const same = code === job.lang ? ` 원문이 번역 언어와 같은 ${language_label(code)}입니다. 번역 언어를 확인해 주세요.` : "";
    return ` 원본 언어는 AI가 '${language_label(code)}'로 판단해 채웠습니다. 틀리면 원본 언어 칸에서 바꾸세요.${same}`;
  }

  /** 끝난 AI 번역 적용: 화면에 넣기만 한다 (그 화면에서 번역이 끝났을 때와 같이 '아직 저장 전') */
  async function apply_pending() {
    const pending = saved?.pending_ai;
    if (!saved || !pending || busy) return;
    if (dirty) {
      const ok = await ask({ title: "끝난 AI 번역 적용", message: "저장하지 않은 수정이 있습니다. 적용하면 지금 화면의 번역문이 새 AI 번역으로 모두 바뀝니다.", confirm: "적용", danger: true });
      if (!ok) return;
    }
    const next = await update_translation(saved.id, () => ({ pending_ai: undefined }));
    if (next) set_saved(next);
    set_work((current) => ({ ...current, blocks: pending.blocks, ai_model: pending.model }));
    set_doc_gen((n) => n + 1);
    set_dirty(true);
    set_message({ kind: "ok", text: "끝난 AI 번역을 화면에 넣었습니다. 원본과 대조해 확인한 뒤 저장해 주세요. (아직 저장 전)" });
  }

  async function drop_pending() {
    if (!saved?.pending_ai || busy) return;
    const ok = await ask({ title: "끝난 AI 번역 버리기", message: "적용하지 않은 새 AI 번역을 지웁니다. 지금 번역본은 그대로입니다.", confirm: "버리기", danger: true });
    if (!ok) return;
    const next = await update_translation(saved.id, () => ({ pending_ai: undefined }));
    if (next) set_saved(next);
    set_message({ kind: "ok", text: "끝난 AI 번역을 버렸습니다. 번역본은 그대로입니다." });
  }

  async function run_ai_translate() {
    if (!original || busy) return;
    if (!ai?.enabled) return set_message({ kind: "error", text: ai?.reason ?? "AI를 사용할 수 없습니다." });
    // 글자를 못 읽었거나 일부 쪽(그림 결과표 등)이 확인 필요면, 또는 담당자가 원하면 원본 파일을 AI가 직접 읽는다
    const use_file = !original.source_text || Boolean(original.missing_pages?.length);
    if (use_file && !ai_readable_mimes.includes(original.mime)) return set_message({ kind: "error", text: "이 문서는 글자를 읽지 못해 번역할 수 없습니다. 원문을 직접 입력해 주세요." });
    if (has_any_target(work.blocks)) {
      const ok = await ask({
        title: "AI 다시 번역",
        message: `지금 번역문이 새 AI 번역 결과로 모두 바뀝니다. 직접 수정한 글과 넣은 이미지·펜으로 그린 것도 모두 사라집니다.${saved?.status === "approved" ? " 검수 완료된 번역본이므로, 저장하면 '임시 저장' 상태가 되어 다시 검수 완료해야 합니다." : ""}`,
        confirm: "다시 번역",
        danger: true,
      });
      if (!ok) return;
    }
    // 번역을 요청한 성적서·언어 (도중에 다른 성적서를 열거나 언어를 바꿔도 결과는 여기에만 저장한다)
    const job = { original, lang: target_lang };
    // 적용하지 않은 앞선 번역이 있으면 버린다 (새 번역이 그것을 대신함)
    if (saved?.pending_ai) {
      const cleared = await update_translation(saved.id, () => ({ pending_ai: undefined }));
      if (cleared) set_saved(cleared);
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
      if (use_file) form.append("file", new File([original.file], original.file_name, { type: original.mime }));
      else form.append("text", original.source_text ?? "");
      const reply = (await post_ai(form)) as { blocks: DocBlock[]; model: string; source_language?: string };
      const lang_note = await fill_source_lang(job, reply.source_language);
      // 빈칸이 빠져 값이 옆 칸으로 밀린 표는 원문 줄을 보고 빈칸을 제자리에 다시 넣는다 (서버에서도 한 번 맞추고, 여기서 한 번 더)
      // 칸마다 AI가 처음 번역한 글을 적어 두어, 담당자가 낱말을 바꾸면 '처음 번역과 다름'으로 보이게 한다
      const body = { blocks: with_ai_baseline(without_signature_kind(align_tables_to_source(reply.blocks, job.original.source_text), job.lang)), model: reply.model };
      if (view_ref.current.id === job.original.id && view_ref.current.lang === job.lang) {
        // 다시 번역하면 처음부터: 고친 글·넣은 이미지·펜 그림을 모두 새 AI 번역으로 바꾼다 (2026-12-08 담당자 요청 — 넣은 그림이 남아 리셋이 안 된 것처럼 보임)
        set_work((current) => ({ ...current, blocks: body.blocks, ai_model: body.model }));
        set_doc_gen((n) => n + 1);
        set_dirty(true);
        set_message({ kind: "ok", text: `AI 번역 초안을 만들었습니다. 원본과 대조해 확인한 뒤 저장해 주세요. (아직 저장 전)${lang_note}` });
      } else {
        await store_finished_translation(job, body);
      }
    } catch (failure) {
      if (failure instanceof DOMException && failure.name === "AbortError") set_message({ kind: "ok", text: "AI 번역을 취소했습니다. 기존 번역문은 그대로입니다." });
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
    if (source_lang === target_lang && !dirty) load(next, default_target(source_lang, top_country), translations);
  }

  async function change_source_lang(code: string) {
    if (!original) return;
    try {
      await update_original(original.id, () => ({ source_lang: code, lang_by: "person", updated_at: new Date().toISOString() }));
      if (code === target_lang) {
        const next_target = default_target(code, top_country);
        if (!(await leave_ok())) return;
        load({ ...original, source_lang: code }, next_target, translations);
      }
    } catch (failure) {
      set_message({ kind: "error", text: failure instanceof Error ? failure.message : "원본 언어를 저장하지 못했습니다." });
    }
  }

  async function change_target(lang: string) {
    if (!original || lang === target_lang) return;
    if (!(await leave_ok())) return;
    load(original, lang, translations);
  }

  /** 번역본 저장. status를 주지 않으면 지금 상태 유지 (처음이면 '임시 저장', 검수 완료본을 고쳐 저장하면 '재검수 필요' — PR #44 리뷰) */
  async function save(status?: CoaStatus, action = "임시 저장", extra: Partial<CoaTranslation> = {}) {
    if (!original || !work.blocks.length) return null;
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
    const blocks = strip_saved_baseline(next_status === "approved" ? with_approved_baseline(work.blocks) : strip_approved_baseline(work.blocks));
    // 이미 저장된 번역본의 내용을 바꿔 저장할 때만 '수정' 시각을 남긴다 (처음 저장·상태만 바꾼 저장은 그대로). 검수 완료 글 기록은 내용 수정으로 치지 않는다
    const edited_at = stored && targets_of(stored.blocks) !== targets_of(blocks) ? now : stored?.edited_at;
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
      await save_translation(record);
      await update_original(original.id, () => ({ updated_at: now }));
      set_saved(record);
      set_dirty(false);
      // 화면에도 바로 반영해 검수 완료 직후 경고가 사라지게 한다
      if (next_status === "approved") set_work((current) => ({ ...current, blocks: with_approved_baseline(current.blocks) }));
      else set_work((current) => ({ ...current, blocks: strip_approved_baseline(current.blocks) }));
      try {
        window.localStorage.setItem(last_key, JSON.stringify({ id: original.id, lang: target_lang }));
      } catch {
        // 무시
      }
      return record;
    } catch (failure) {
      set_message({ kind: "error", text: `${failure instanceof CoaStoreError ? failure.message : "저장하지 못했습니다."} 수정 내용은 화면에 그대로 있습니다. 다시 저장해 주세요.` });
      return null;
    }
  }

  async function save_draft() {
    const record = await save(undefined, "임시 저장");
    if (record) set_message({ kind: "ok", text: `임시 저장했습니다 — 보관함에 들어갔습니다. (${status_labels[record.status]})` });
  }

  async function approve() {
    // 판정 낱말을 읽지 못하는 언어면 화면과 같게 판정 낱말은 대조하지 않는다
    const no_judge = unjudged_languages([original?.source_lang, target_lang]).length > 0;
    const summary = summarize_checks(without_judgement_words(no_judge, () => verify_blocks(work.blocks, target_lang)));
    const source = original ? without_judgement_words(no_judge, () => check_against_source(original.source_text, work.blocks, Boolean(original.missing_pages?.length), strict_columns_of(original))) : null;
    // AI가 못 읽은 칸의 빠진 값은 아래 '원문 확인 필요'로 세므로 '업로드한 원문과 다른 곳'에서는 뺀다
    const source_left = source ? split_unread(source, work.blocks).count : 0;
    // 빨강(고칠 곳): 원본 파일과 다른 값(값이 있는 줄이 통째로 빠진 것 포함), 번역본에 빠진 줄, 저장한 뒤 바뀐 숫자. 주황(직접 확인): 짝 확인·빈 칸·AI가 못 읽은 칸
    const to_fix = source_left > 0 || summary.mismatch > 0 || Boolean(source?.missing_lines.length) || absent_pages(work.blocks, original?.pages).length > 0;
    // 낱말 목록으로 읽은 것이 다름(판정·낱말 비교 표현·시험명과 결과의 짝)은 주황: 칸 검사의 summary.manual(칸에서 [이 경고 무시]한 것은 빠진다)과 원본 대조의 pair_mismatch
    const to_check = Boolean(source && (source.pair_unverified.length || source.pair_mismatch.length)) || summary.empty > 0 || summary.unclear > 0 || summary.manual > 0;
    const ok = await ask({
      title: "검수 완료 저장",
      message: (
        <>
          <p>현재 번역본을 &lsquo;검수 완료&rsquo; 상태로 저장합니다.</p>
          {/* 남은 표시는 숫자·종류를 늘어놓지 않고 번역본 칸 위 표시 이름(고칠 곳·직접 확인)으로 한 줄씩만 알린다 (2026-12-05 담당자 요청).
              자세한 내용은 번역본 칸 위 [자세히]에서 본다 */}
          {to_fix && (
            <p className={styles.alert} style={{ marginTop: ".5rem" }}>
              원본과 다른 곳이 남아 있습니다. 번역본 위 &lsquo;고칠 곳&rsquo;과 &lsquo;직접 확인&rsquo;을 먼저 확인해 주세요.
            </p>
          )}
          {to_check && (
            <p className={styles.alert} style={{ marginTop: ".5rem", background: "#fff7ed", color: "#b45309" }}>
              직접 확인할 곳이 남아 있습니다. 번역본 위 &lsquo;직접 확인&rsquo;을 봐 주세요.
            </p>
          )}
          {/* 검수 완료 = 검수가 끝남: 남은 표시는 확인한 것으로 기록되어 다시 열 때 숨는다 (그 뒤 고친 칸은 다시 표시) */}
          {(to_fix || to_check) && <p className={styles.hint} style={{ marginTop: ".5rem" }}>저장하면 이 표시는 확인한 것으로 보고, 다시 열 때 보이지 않습니다. 저장 뒤 고친 칸은 다시 표시됩니다.</p>}
        </>
      ),
      // 창 제목·안내 문장이 이미 '검수 완료'를 말하므로 버튼은 짧게 (2026-12-05 담당자 요청)
      confirm: "저장",
      check: "시험 결과, 기준값, 단위, LOT 번호, 날짜를 원본과 대조했습니다.",
      // 원본에 '확인 필요' 쪽(그림 결과표)이 있으면 그 쪽을 원본 PDF와 직접 대조했다는 확인을 따로 받는다
      checks: original?.missing_pages?.length ? [`원본 ${original.missing_pages.join(", ")}쪽(그림으로 된 결과표)을 원본 PDF와 직접 대조했습니다.`] : undefined,
      note: "내부 확인용 상태이며, 공식 인증이나 해외 기관의 승인이 아닙니다.",
    });
    if (!ok) return;
    const record = await save("approved", "검수 완료", { pages_confirmed: original?.missing_pages ?? [] });
    if (record) set_message({ kind: "ok", text: "검수 완료로 저장했습니다. 보관함에서 다시 열고 내보낼 수 있습니다." });
  }

  async function do_export(kind: "docx" | "pdf") {
    set_show_export(false);
    if (!original) return;
    let record = saved;
    if (dirty || !record) {
      const ok = await ask({ title: "저장 후 내보내기", message: "화면의 번역본을 먼저 저장해야 내보낼 수 있습니다. 임시 저장하고 내보낼까요?", confirm: "저장하고 내보내기" });
      if (!ok) return;
      record = await save(undefined, "내보내기 전 저장");
      if (!record) return;
      // 저장했으므로 앞의 '(아직 저장 전)' 안내를 그대로 두지 않는다
      set_message({ kind: "ok", text: `임시 저장했습니다 — 보관함에 들어갔습니다. (${status_labels[record.status]})` });
    }
    export_as(kind, export_data(original, record));
  }

  /** 지금 작업 중인 CoA를 닫고 초기 화면으로 (원본·번역본은 보관함에 그대로 남는다) */
  async function close_work() {
    if (!(await leave_ok())) return;
    set_current_id(null);
    set_saved(null);
    set_work({ blocks: [], country: null, label: "", ai_model: null });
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
    const ok = await ask({ title: "원본 삭제", message: `"${item.title}" 원본${count ? `과 번역본 ${count}건` : ""}을 이 브라우저 보관함에서 삭제합니다. 되돌릴 수 없습니다.`, confirm: "삭제", danger: true });
    if (!ok) return;
    await delete_original(item.id);
    if (item.id === current_id) {
      set_current_id(null);
      set_saved(null);
      set_work({ blocks: [], country: null, label: "", ai_model: null });
      set_doc_gen((n) => n + 1);
      set_dirty(false);
    }
  }

  async function remove_translation(item: CoaTranslation) {
    const ok = await ask({ title: "번역본 삭제", message: `${language_label(item.target_lang)} 번역본을 삭제합니다. 원본은 그대로 남습니다. 되돌릴 수 없습니다.`, confirm: "삭제", danger: true });
    if (!ok) return;
    await delete_translation(item.id);
    if (saved?.id === item.id) {
      set_saved(null);
      set_work((current) => ({ ...current, blocks: [] }));
      set_doc_gen((n) => n + 1);
      set_dirty(false);
    }
  }

  const has_blocks = work.blocks.length > 0;
  // 원본의 '확인 필요' 쪽 중 지금 번역본에서 아직 대조 확인하지 않은 쪽 (검수 완료본이어도 다시 확인해 저장할 수 있게)
  const unconfirmed_pages = original ? (original.missing_pages ?? []).filter((page) => !confirmed_pages_of(saved).includes(page)) : [];

  return (
    <div className={styles.page}>
      <div className={styles.top_bar}>
        <h1>CoA 등록 및 번역</h1>
        <div className={styles.top_actions}>
          <button type="button" className={styles.button} onClick={() => set_show_archive(true)}>CoA 보관함{originals.length ? ` (${originals.length})` : ""}</button>
          <button
            type="button"
            className={styles.button_primary}
            onClick={async () => {
              if (await leave_ok()) set_show_new(true);
            }}
          >
            + 신규 CoA 등록
          </button>
        </div>
      </div>

      {!loaded ? (
        <p className={styles.hint}>보관함 불러오는 중…</p>
      ) : !original ? (
        <>
          {/* 초기 화면: 파일을 끌어다 놓거나 고르면 그 파일이 들어간 등록 창이 열린다 (제품만 고르면 등록) */}
          <section className={styles.card} style={{ padding: ".375rem" }} aria-label="원본 올리기">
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
                <strong>{originals.length ? "보관함에서 열거나 새 CoA를 올려 주세요" : "아직 등록된 CoA가 없습니다"}</strong>
                <span>파일을 이 칸에 끌어다 놓거나, 칸을 눌러 고르세요 · PDF · Word · Excel · 이미지 · TXT/CSV · 최대 20MB</span>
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
          {message && <MessageBox message={message} on_close={() => set_message(null)} />}
          <div className={styles.compare}>
            {[
              { title: "원본", note: "올린 시험성적서가 여기에 그대로 표시됩니다" },
              { title: "번역본", note: "번역된 성적서가 원본과 같은 양식으로 표시됩니다" },
            ].map((pane) => (
              <section key={pane.title} className={styles.pane} aria-label={`${pane.title} (비어 있음)`}>
                <div className={styles.pane_head}>
                  <div className={styles.pane_title}>{pane.title}</div>
                </div>
                <div className={styles.pane_body} style={{ background: "var(--color_surface)", padding: ".75rem" }}>
                  <div className={styles.placeholder}>
                    <span className={styles.placeholder_lines} aria-hidden="true">
                      <i style={{ width: "40%" }} />
                      <i />
                      <i style={{ width: "85%" }} />
                      <i />
                      <i style={{ width: "70%" }} />
                    </span>
                    <span>{pane.note}</span>
                  </div>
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
                  <span className={styles.file_name} title={`${original.title} (${original.file_name}) · ${original.product_name}`}>{original.file_name}</span>
                  <button type="button" className={styles.change_link} onClick={() => set_show_archive(true)} title="보관함에서 다른 CoA 열기">변경</button>
                </span>
                <span className={styles.field_note} title={`${original.product_name} · ${original.read_note}`}>
                  {type_label(original.mime)}{original.pages ? ` · ${original.pages}쪽` : ""} · {format_day(original.created_at)} 업로드
                  {/* 이미지 쪽 표시는 뺐다 (2026-12-08 담당자 요청): 번역본 대조 줄의 회색 안내·쪽 구분선과 겹침 */}
                </span>
              </div>
            </div>

            <span className={styles.top_sep} aria-hidden="true" />

            <div className={styles.top_langs}>
              <label className={styles.lang_field} title={`원본 언어 — ${original.lang_by === "person" ? "담당자가 지정한 언어입니다." : original.lang_by === "ai" ? "AI 번역 때 AI가 판단한 언어입니다. 틀리면 바꾸세요." : "등록할 때 자동으로 판단한 언어입니다. 틀리면 바꾸세요."}`}>
                <span className={styles.select_with_badge}>
                  {/* 번역 언어 칸과 같은 목록·[+ 언어 추가]·[✎ 목록 편집]. 자동 판단으로 목록 밖 언어가 정해졌으면 그 언어도 함께 둔다 */}
                  <LanguageSelect className={styles.select} aria_label="원본 언어" value={original.source_lang} on_change={(code) => change_source_lang(code)} unknown_label="미확인 — 골라 주세요" />
                  {original.source_lang !== "unknown" && original.lang_by !== "person" && <span className={styles.auto_badge}>{original.lang_by === "ai" ? "AI 판단" : "자동 감지"}</span>}
                </span>
              </label>
              <span className={styles.lang_arrow} aria-hidden="true">→</span>
              <label className={styles.lang_field} title="번역 언어 — 언어마다 번역본이 따로 저장됩니다">
                <LanguageSelect
                  className={styles.select}
                  aria_label="번역 언어"
                  value={target_lang}
                  exclude={original.source_lang}
                  keep={translations.filter((translation) => translation.original_id === original.id).map((translation) => translation.target_lang)}
                  on_change={(code) => change_target(code)}
                />
              </label>
              <button type="button" className={`${styles.button_ai} ${styles.top_ai}`} onClick={() => run_ai_translate()} disabled={Boolean(busy) || !ai?.enabled || (!original.source_text && !ai_readable_mimes.includes(original.mime))} title={ai?.enabled ? `${language_label(original.source_lang)} → ${language_label(target_lang)}${original.source_text ? "" : " · 스캔본이라 AI가 원본 파일을 직접 읽어 번역합니다"} · AI 모델: ${ai.model}` : ai?.reason ?? "AI 상태 확인 중"}>
                <span aria-hidden="true">✦</span> {has_any_target(work.blocks) ? "AI 다시 번역" : "AI 번역"}
              </button>
            </div>

            <span className={styles.top_sep} aria-hidden="true" />

            <div className={styles.top_actions_line}>
              <button type="button" className={styles.button_clear} onClick={close_work} disabled={Boolean(busy)} aria-label="작업 화면 비우기" title="작업 화면 비우기 — 처음 화면으로 돌아갑니다 (보관함의 원본·번역본은 그대로 남습니다)">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
                </svg>
              </button>
              <span ref={export_ref} className={styles.menu_wrap}>
                <button type="button" className={styles.button} aria-expanded={show_export} onClick={() => set_show_export((value) => !value)} disabled={Boolean(busy)}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
                  </svg>
                  다운로드
                </button>
                {show_export && (
                  <span className={`${styles.menu} ${styles.menu_down}`} role="menu">
                    {/* 번역본 내보내기 (원본 파일 내려받기는 보관함에서) */}
                    <button type="button" role="menuitem" disabled={!has_blocks} onClick={() => do_export("pdf")} title="인쇄 창에서 'PDF로 저장'을 고르세요">PDF 내보내기</button>
                    <button type="button" role="menuitem" disabled={!has_blocks} onClick={() => do_export("docx")}>Word(.docx) 내보내기</button>
                  </span>
                )}
              </span>
              <span className={styles.top_sep} aria-hidden="true" />
              <button type="button" className={styles.button} onClick={save_draft} disabled={Boolean(busy) || !has_blocks || (!dirty && Boolean(saved))}>임시저장</button>
              <button type="button" className={styles.button_primary} onClick={approve} disabled={Boolean(busy) || !has_any_target(work.blocks) || (saved?.status === "approved" && !dirty && !unconfirmed_pages.length)} title="원본과 대조해 확인한 뒤 검수 완료로 저장합니다">
                저장
              </button>
            </div>
          </section>

          {((busy && !job_here) || message) && (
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
              ) : message ? (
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
          <div className={`${styles.compare} ${styles.compare_tall}`}>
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
            <TranslationPane
              key={`${original.id}:${target_lang}`}
              target_lang={target_lang}
              source_lang={original.source_lang}
              blocks={work.blocks}
              doc_gen={doc_gen}
              source_text={original.source_text}
              missing_pages={original.missing_pages}
              unconfirmed_pages={unconfirmed_pages}
              total_pages={original.pages}
              strict_columns={strict_columns_of(original)}
              unjudged_langs={unjudged_languages([original.source_lang, target_lang])}
              on_change={(blocks) => {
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
                      <strong>아직 번역본이 없습니다.</strong>
                      <span>상단의 &lsquo;AI 번역&rsquo;을 눌러 번역을 시작해 주세요.</span>
                    </div>
                    {/* 번역본은 AI 번역으로만 만든다 (AI 처음 번역 기록이 없는 번역본이 보관함에 들어가지 않게 — 담당자 요청으로 [직접 번역 시작] 삭제) */}
                    {!ai?.enabled && ai && <p className={styles.hint}>{ai.reason}</p>}
                  </>
                ) : (
                  <>
                    {ai_readable_mimes.includes(original.mime) && ai?.enabled ? (
                      <div className={styles.no_text} title={original.read_note}>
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
            set_show_new(false);
            set_new_file(null);
            const lists = await refresh();
            load(item, undefined, lists?.next_translations ?? []);
          }}
        />
      )}

      {show_archive && (
        <CoaArchive
          originals={originals}
          translations={translations}
          current_id={current_id}
          current_langs={original ? [original.source_lang, target_lang] : []}
          filter={filter}
          on_filter={set_filter}
          on_close={() => set_show_archive(false)}
          on_open={(id, lang) => open(id, lang)}
          on_pin={(item) => update_original(item.id, (current) => ({ pinned: !current.pinned }))}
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
