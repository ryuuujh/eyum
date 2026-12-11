"use client";

// CoA 보관함: 원본 아래에 언어별 번역본을 묶어 보여 준다.
// 제품·국가 선택과 검색어(성적서 이름·파일 이름·LOT, 제품은 선택 칸으로)로 찾고 등록일로 정렬. 원본·번역본 열기, 내려받기, 고정, 삭제 (다른 언어 번역은 원본을 열고 번역 언어를 바꿔서 한다).
// 원본은 국가와 무관하게 한 번만 등록하고, 국가는 번역본을 어디에 쓰는지 기록하는 값이다 (그 나라 기준에 맞는다는 뜻이 아님).
import { useEffect, useState, type ReactNode } from "react";
import { CoaDialog } from "./coa_dialog";
import { download_original, export_data, format_time } from "./coa_export";
import { useExportName } from "./coa_export_dialog";
import { format_bytes } from "./coa_files";
import { language_label } from "./coa_languages";
import { useLanguageList } from "./coa_target_select";
import { status_labels, type CoaOriginal, type CoaTranslation } from "./coa_storage";
import styles from "./coa.module.css";

/** lang: 원본 언어가 이 언어이거나 이 언어의 번역본이 있는 원본만 ('' 모든 언어) */
export type ArchiveFilter = { query: string; product: string; lang: string; sort: "new" | "old" };
export const empty_filter: ArchiveFilter = { query: "", product: "", lang: "", sort: "new" };

const read_labels: Record<string, string> = { pdf_text: "PDF 글자", office_text: "문서 글자", plain_text: "글자 파일", ai_ocr: "AI 글자 인식", manual: "직접 입력" };
export const read_label = (original: CoaOriginal) => (original.read_method ? read_labels[original.read_method] : original.read_status === "ocr_required" ? "글자 인식 필요" : "읽지 못함");

// 표의 날짜: 2026.12.02 11:31 (한국 시간, 짧게)
function short_time(iso: string | null) {
  if (!iso) return "-";
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(iso))
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}.${parts.month}.${parts.day} ${parts.hour}:${parts.minute}`;
}

function NoteIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 20h4L19 9l-4-4L4 16z" />
      <path d="m13.5 6.5 4 4" />
    </svg>
  );
}

// 아이콘 버튼 (마우스를 올리면 이름이 보인다)
function IconAction({ label, danger = false, onClick, children }: { label: string; danger?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={styles.icon_action} data-danger={danger || undefined} title={label} aria-label={label} onClick={onClick}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {children}
      </svg>
    </button>
  );
}

export function CoaArchive({
  originals,
  translations,
  current_id,
  filter,
  on_filter,
  on_close,
  on_open,
  on_pin,
  on_edit_original,
  on_edit_translation,
  on_delete_original,
  on_delete_translation,
}: {
  originals: CoaOriginal[];
  translations: CoaTranslation[];
  current_id: string | null;
  filter: ArchiveFilter;
  on_filter: (filter: ArchiveFilter) => void;
  on_close: () => void;
  /** target_lang이 null이면 원본만 연다(번역본 칸은 빈 채로) */
  on_open: (original_id: string, target_lang?: string | null) => void;
  on_pin: (original: CoaOriginal) => void;
  /** 원본 편집 저장: 성적서 이름·비고만 바뀐다 (제품·원본 파일은 그대로) */
  on_edit_original: (original: CoaOriginal, changes: { title: string; note: string }) => Promise<void>;
  /** 번역본 편집 저장: 번역본 이름·비고만 바뀐다 (번역 내용·검수 상태는 그대로) */
  on_edit_translation: (translation: CoaTranslation, changes: { label: string; note: string }) => Promise<void>;
  on_delete_original: (original: CoaOriginal) => void;
  on_delete_translation: (translation: CoaTranslation) => void;
}) {
  const [editing, set_editing] = useState<CoaOriginal | null>(null);
  // 번역본 목록을 펼친 원본 (처음에는 모두 접힘)
  const [expanded, set_expanded] = useState<Set<string>>(() => new Set());
  const toggle = (id: string) =>
    set_expanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  // 번역본 다운로드 메뉴가 열린 번역본 (바깥을 누르면 닫힌다)
  const [download_menu, set_download_menu] = useState<string | null>(null);
  const { export_as, node: export_node } = useExportName();
  useEffect(() => {
    if (!download_menu) return;
    const close = (event: MouseEvent) => {
      if (!(event.target instanceof Element && event.target.closest("[data-download-menu]"))) set_download_menu(null);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [download_menu]);
  const [editing_translation, set_editing_translation] = useState<{ original: CoaOriginal; translation: CoaTranslation } | null>(null);
  const shown_langs = useLanguageList();
  const products = [...new Map(originals.map((original) => [original.product_code, original.product_name])).entries()];
  const query = filter.query.trim().toLowerCase();
  const by_original = (id: string) => translations.filter((translation) => translation.original_id === id).sort((a, b) => a.target_lang.localeCompare(b.target_lang));

  const list = originals
    .filter((original) => !filter.product || original.product_code === filter.product)
    .filter((original) => !filter.lang || original.source_lang === filter.lang || by_original(original.id).some((translation) => translation.target_lang === filter.lang))
    .filter((original) => !query || [original.title, original.file_name, original.lot ?? ""].some((value) => value.toLowerCase().includes(query)))
    .sort((a, b) => (a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : filter.sort === "new" ? b.created_at.localeCompare(a.created_at) : a.created_at.localeCompare(b.created_at)));

  const filtered = Boolean(filter.query || filter.product || filter.lang);
  // 언어 필터 목록: 보관함에 있는 원본의 언어와 번역본의 언어만 (2026-12-10 담당자 요청 — 자료가 없는 언어를 골라 빈 목록이 나오지 않게).
  // 순서는 언어 칸 목록 순서, 목록에 없는 언어는 뒤에 이름순. 지금 고른 언어는 번역본이 지워져도 남겨 '모든 언어'로 되돌릴 수 있게 한다
  const live_ids = new Set(originals.map((original) => original.id));
  const used = new Set([
    ...originals.map((original) => original.source_lang),
    ...translations.filter((translation) => live_ids.has(translation.original_id)).map((translation) => translation.target_lang),
  ]);
  if (filter.lang) used.add(filter.lang);
  used.delete("");
  used.delete("unknown");
  const order = shown_langs.map((language) => language.code);
  const lang_options = [
    ...order.filter((code) => used.has(code)),
    ...[...used].filter((code) => !order.includes(code)).sort((a, b) => language_label(a).localeCompare(language_label(b), "ko")),
  ];

  return (
    <CoaDialog title="CoA 보관함" on_close={on_close} wide fixed_height>
      {/* 필터·건수·표 머리줄은 제자리에 두고 목록만 스크롤한다 (2026-12-09 담당자 요청: 보관함을 더 깔끔하게) */}
      <div className={styles.archive}>
      <div className={styles.filters}>
        <label className={styles.search_box}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input className={styles.input} type="search" data-autofocus="" value={filter.query} placeholder="검색" title="성적서 이름·파일 이름·LOT로 찾습니다" aria-label="보관함 검색" onChange={(event) => on_filter({ ...filter, query: event.target.value })} />
        </label>
        <select className={styles.select} value={filter.product} aria-label="제품으로 찾기" onChange={(event) => on_filter({ ...filter, product: event.target.value })}>
          <option value="">모든 제품</option>
          {products.map(([code, name]) => (
            <option key={code} value={code}>{name}</option>
          ))}
        </select>
        <select className={styles.select} value={filter.lang} aria-label="언어로 찾기" title="원본 언어 또는 번역 언어로 찾습니다" onChange={(event) => on_filter({ ...filter, lang: event.target.value })}>
          <option value="">모든 언어</option>
          {lang_options.map((code) => (
            <option key={code} value={code}>{language_label(code)}</option>
          ))}
        </select>
        <select className={styles.select} value={filter.sort} aria-label="정렬" onChange={(event) => on_filter({ ...filter, sort: event.target.value as ArchiveFilter["sort"] })}>
          <option value="new">등록일 최신순</option>
          <option value="old">등록일 오래된순</option>
        </select>
      </div>
      <div className={styles.archive_meta}>
        <span>
          성적서 <b>{list.length}</b>건{filtered && ` (전체 ${originals.length}건 중)`}
        </span>
        {filtered && <button type="button" className={styles.archive_reset} onClick={() => on_filter(empty_filter)}>필터 초기화</button>}
      </div>

      {list.length === 0 ? (
        <div className={styles.empty_pane} style={{ minHeight: "8rem" }}>
          <p>{originals.length === 0 ? "보관함에 저장된 CoA가 없습니다." : "조건에 맞는 CoA가 없습니다."}</p>
        </div>
      ) : (
        // 업무용 표: 열 제목 한 줄 + 원본 한 줄씩. 번역본은 원본 아래로 펼친다
        <div className={styles.tb} role="table" aria-label="CoA 보관함 목록">
          <div className={`${styles.tb_row} ${styles.tb_head}`} role="row">
            <span role="columnheader" aria-label="고정" />
            <span role="columnheader">성적서</span>
            <span role="columnheader">제품</span>
            <span role="columnheader">원본 언어</span>
            <span role="columnheader">등록일</span>
            <span role="columnheader">번역본</span>
            {/* 작업 열은 업무용 표 관례대로 제목을 비워 둔다 (화면 낭독기에는 "작업"으로 읽힘) */}
            <span role="columnheader" aria-label="작업" />
          </div>
          {list.map((original) => {
            const items = by_original(original.id);
            const open = expanded.has(original.id);
            return (
              <div key={original.id} className={styles.tb_group} data-current={original.id === current_id || undefined} data-open={open || undefined}>
                <div className={styles.tb_row} role="row">
                  <span role="cell">
                    <button type="button" className={styles.tb_pin} aria-pressed={original.pinned} title={original.pinned ? "고정 해제" : "맨 위에 고정"} aria-label={original.pinned ? "고정 해제" : "맨 위에 고정"} onClick={() => on_pin(original)}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill={original.pinned ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
                        <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />
                      </svg>
                    </button>
                  </span>
                  <span role="cell" className={styles.tb_name} title={`${original.file_name} (${format_bytes(original.size)})${original.lot ? ` · LOT ${original.lot}` : ""}`}>
                    {/* 이름이 길면 이름만 … 로 줄이고 '작업 중'은 늘 보이게 */}
                    <strong>
                      <span className={styles.tb_title_text}>{original.title}</span>
                      {original.id === current_id && <em className={styles.tb_current}>작업 중</em>}
                    </strong>
                    {original.note && (
                      <small className={styles.tb_note} title={original.note}>
                        <NoteIcon />
                        {original.note}
                      </small>
                    )}
                  </span>
                  <span role="cell" className={styles.tb_text} title={original.product_name}>{original.product_name}</span>
                  <span role="cell">
                    <span className={styles.tb_lang}>{language_label(original.source_lang)}</span>
                  </span>
                  <span role="cell" className={styles.tb_date} title={format_time(original.created_at)}>{short_time(original.created_at)}</span>
                  <span role="cell">
                    {items.length > 0 ? (
                      <button type="button" className={styles.tb_count} aria-expanded={open} onClick={() => toggle(original.id)} title={open ? "번역본 접기" : "번역본 펼치기"}>
                        {items.length}건
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="m6 9 6 6 6-6" />
                        </svg>
                      </button>
                    ) : (
                      <span className={styles.tb_none}>없음</span>
                    )}
                  </span>
                  <span role="cell" className={styles.tb_actions}>
                    <button type="button" className={styles.tb_open} onClick={() => on_open(original.id, null)} title="원본만 열기 (번역본은 아래 번역본 줄의 [열기])">열기</button>
                    <IconAction label="원본 다운로드" onClick={() => void download_original(original).catch((failure) => window.alert(failure instanceof Error ? failure.message : "원본 파일을 받지 못했습니다."))}>
                      <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
                    </IconAction>
                    <IconAction label="편집 (성적서 이름·비고)" onClick={() => set_editing(original)}>
                      <path d="M4 20h4L19 9l-4-4L4 16z" />
                      <path d="m13.5 6.5 4 4" />
                    </IconAction>
                    <IconAction label="원본 삭제 (번역본 포함)" danger onClick={() => on_delete_original(original)}>
                      <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
                    </IconAction>
                  </span>
                </div>

                {open &&
                  items.map((translation) => (
                    <div key={translation.id} className={`${styles.tb_row} ${styles.tb_sub}`} role="row">
                      <span role="cell" />
                      {/* 번역본 정보는 원본 열(제품·원본 언어·등록일)에 맞추지 않고 한 덩어리로: 언어 · 이름 → 상태 → 사용 국가 · 수정일 */}
                      <span role="cell" className={styles.tb_sub_panel}>
                        <span className={styles.tb_lang_code}>{translation.target_lang.toUpperCase()}</span>
                        {/* 담당자가 정한 번역본 이름이 있으면 그 이름을 제목으로(원본 줄의 성적서 이름과 같은 규칙), 언어 이름은 뒤에 흐리게 (2026-12-05 담당자 요청) */}
                        <strong className={styles.tb_sub_name} title={`${language_label(translation.target_lang)} 번역본${translation.label ? ` · ${translation.label}` : ""}`}>
                          {translation.label ? (
                            <>
                              {translation.label}
                              <span className={styles.tb_label}> · {language_label(translation.target_lang)}</span>
                            </>
                          ) : (
                            `${language_label(translation.target_lang)} 번역본`
                          )}
                        </strong>
                        <span className={styles.badge} data-status={translation.status}>{status_labels[translation.status]}</span>
                        {/* 처음 저장한 그대로면 '수정'을 보이지 않고, 저장 뒤 내용을 고쳐 저장했을 때만 마지막 수정 시각 */}
                        {translation.edited_at && (
                          <span className={styles.tb_sub_meta} title={`수정 ${format_time(translation.edited_at)}`}>
                            수정 {short_time(translation.edited_at)}
                          </span>
                        )}
                        {translation.note && (
                          <small className={styles.tb_note} title={translation.note}>
                            <NoteIcon />
                            {translation.note}
                          </small>
                        )}
                      </span>
                      <span role="cell" className={styles.tb_actions}>
                        <button type="button" className={styles.tb_open} onClick={() => on_open(original.id, translation.target_lang)}>열기</button>
                        <span className={styles.menu_wrap} data-download-menu="">
                          <button
                            type="button"
                            className={styles.icon_action}
                            title="다운로드 (Word·PDF)"
                            aria-label="번역본 다운로드"
                            aria-expanded={download_menu === translation.id}
                            onClick={() => set_download_menu((current) => (current === translation.id ? null : translation.id))}
                          >
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
                            </svg>
                          </button>
                          {download_menu === translation.id && (
                            <span className={`${styles.menu} ${styles.menu_down}`} role="menu">
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  set_download_menu(null);
                                  export_as("pdf", export_data(original, translation));
                                }}
                              >
                                PDF 내보내기
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  set_download_menu(null);
                                  export_as("docx", export_data(original, translation));
                                }}
                              >
                                Word(.docx) 내보내기
                              </button>
                            </span>
                          )}
                        </span>
                        <IconAction label="편집 (번역본 이름·비고)" onClick={() => set_editing_translation({ original, translation })}>
                          <path d="M4 20h4L19 9l-4-4L4 16z" />
                          <path d="m13.5 6.5 4 4" />
                        </IconAction>
                        <IconAction label="번역본 삭제" danger onClick={() => on_delete_translation(translation)}>
                          <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
                        </IconAction>
                      </span>
                    </div>
                  ))}
              </div>
            );
          })}
        </div>
      )}
      </div>
      {editing && <EditOriginal original={editing} on_close={() => set_editing(null)} on_save={on_edit_original} />}
      {editing_translation && <EditTranslation {...editing_translation} on_close={() => set_editing_translation(null)} on_save={on_edit_translation} />}
      {export_node}
    </CoaDialog>
  );
}

// 원본 편집: 성적서 이름(필수)·비고만 고친다. 제품과 원본 파일은 바꾸지 않는다 (원본은 수정하지 않는 원칙)
function EditOriginal({ original, on_close, on_save }: { original: CoaOriginal; on_close: () => void; on_save: (original: CoaOriginal, changes: { title: string; note: string }) => Promise<void> }) {
  const [title, set_title] = useState(original.title);
  const [note, set_note] = useState(original.note ?? "");
  const [saving, set_saving] = useState(false);
  const [error, set_error] = useState("");
  const save = async () => {
    if (!title.trim()) return set_error("성적서 이름을 입력해 주세요.");
    set_saving(true);
    try {
      await on_save(original, { title: title.trim(), note: note.trim() });
      on_close();
    } catch (failure) {
      set_error(failure instanceof Error ? failure.message : "저장하지 못했습니다. 다시 시도해 주세요.");
      set_saving(false);
    }
  };
  return (
    <CoaDialog
      title="원본 편집"
      on_close={on_close}
      footer={
        <>
          <button type="button" className={styles.button} onClick={on_close}>취소</button>
          <button type="button" className={styles.button_primary} onClick={save} disabled={saving || !title.trim()}>저장</button>
        </>
      }
    >
      <dl className={`${styles.info_box} ${styles.info_pairs}`}>
        <dt>제품</dt>
        <dd>{original.product_name}</dd>
        <dt>원본 파일</dt>
        <dd>{original.file_name}</dd>
      </dl>
      <div className={styles.form_field}>
        <label htmlFor="edit_title">
          성적서 이름 <span className={styles.required}>*</span>
        </label>
        <input id="edit_title" className={styles.input} maxLength={200} value={title} onChange={(event) => set_title(event.target.value)} />
      </div>
      <div className={styles.form_field}>
        <label htmlFor="edit_note">비고</label>
        <textarea id="edit_note" className={`${styles.textarea} ${styles.note_textarea}`} rows={2} maxLength={1000} value={note} onChange={(event) => set_note(event.target.value)} />
      </div>
      {error && <p className={styles.alert}>{error}</p>}
    </CoaDialog>
  );
}

// 번역본 편집: 번역본 이름(선택)·비고만 고친다. 이름은 Word·PDF 제목과 파일 이름에도 들어간다
function EditTranslation({
  original,
  translation,
  on_close,
  on_save,
}: {
  original: CoaOriginal;
  translation: CoaTranslation;
  on_close: () => void;
  on_save: (translation: CoaTranslation, changes: { label: string; note: string }) => Promise<void>;
}) {
  const [label, set_label] = useState(translation.label);
  const [note, set_note] = useState(translation.note ?? "");
  const [saving, set_saving] = useState(false);
  const [error, set_error] = useState("");
  const save = async () => {
    set_saving(true);
    try {
      await on_save(translation, { label: label.trim(), note: note.trim() });
      on_close();
    } catch (failure) {
      set_error(failure instanceof Error ? failure.message : "저장하지 못했습니다. 다시 시도해 주세요.");
      set_saving(false);
    }
  };
  return (
    <CoaDialog
      title="번역본 편집"
      on_close={on_close}
      footer={
        <>
          <button type="button" className={styles.button} onClick={on_close}>취소</button>
          <button type="button" className={styles.button_primary} onClick={save} disabled={saving}>저장</button>
        </>
      }
    >
      <dl className={`${styles.info_box} ${styles.info_pairs}`}>
        <dt>원본</dt>
        <dd>{original.title}</dd>
        <dt>번역본</dt>
        <dd>{language_label(translation.target_lang)}</dd>
      </dl>
      <div className={styles.form_field}>
        <label htmlFor="edit_label">
          번역본 이름 <span className={styles.optional}>(선택)</span>
        </label>
        <input id="edit_label" className={styles.input} maxLength={100} value={label} placeholder="예: 싱가포르 거래처 제출용" onChange={(event) => set_label(event.target.value)} />
        <p className={styles.hint}>Word·PDF 제목과 파일 이름에도 들어갑니다.</p>
      </div>
      <div className={styles.form_field}>
        <label htmlFor="edit_translation_note">비고</label>
        <textarea id="edit_translation_note" className={`${styles.textarea} ${styles.note_textarea}`} rows={2} maxLength={1000} value={note} onChange={(event) => set_note(event.target.value)} />
      </div>
      {error && <p className={styles.alert}>{error}</p>}
    </CoaDialog>
  );
}
