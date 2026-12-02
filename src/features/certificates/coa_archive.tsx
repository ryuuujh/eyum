"use client";

// CoA 보관함: 원본 아래에 언어별 번역본을 묶어 보여 준다.
// 제품·국가 선택과 검색어(성적서 이름·파일 이름·LOT, 제품은 선택 칸으로)로 찾고 등록일로 정렬. 원본·번역본 열기, 내려받기, 고정, 삭제 (다른 언어 번역은 원본을 열고 번역 언어를 바꿔서 한다).
// 원본은 국가와 무관하게 한 번만 등록하고, 국가는 번역본을 어디에 쓰는지 기록하는 값이다 (그 나라 기준에 맞는다는 뜻이 아님).
import { useEffect, useState } from "react";
import { CoaDialog } from "./coa_dialog";
import { download_docx, download_original, export_data, format_time, open_print } from "./coa_export";
import { format_bytes } from "./coa_files";
import { country_label, language_label, use_countries } from "./coa_languages";
import { status_labels, type CoaOriginal, type CoaTranslation } from "./coa_storage";
import styles from "./coa.module.css";

export type ArchiveFilter = { query: string; product: string; country: string; sort: "new" | "old" };
export const empty_filter: ArchiveFilter = { query: "", product: "", country: "", sort: "new" };

const read_labels: Record<string, string> = { pdf_text: "PDF 글자", office_text: "문서 글자", plain_text: "글자 파일", ai_ocr: "AI 글자 인식", manual: "직접 입력" };
export const read_label = (original: CoaOriginal) => (original.read_method ? read_labels[original.read_method] : original.read_status === "ocr_required" ? "글자 인식 필요" : "읽지 못함");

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
  on_open: (original_id: string, target_lang?: string) => void;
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
  useEffect(() => {
    if (!download_menu) return;
    const close = (event: MouseEvent) => {
      if (!(event.target instanceof Element && event.target.closest("[data-download-menu]"))) set_download_menu(null);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [download_menu]);
  const [editing_translation, set_editing_translation] = useState<{ original: CoaOriginal; translation: CoaTranslation } | null>(null);
  const products = [...new Map(originals.map((original) => [original.product_code, original.product_name])).entries()];
  const query = filter.query.trim().toLowerCase();
  const by_original = (id: string) => translations.filter((translation) => translation.original_id === id).sort((a, b) => a.target_lang.localeCompare(b.target_lang));

  const list = originals
    .filter((original) => !filter.product || original.product_code === filter.product)
    .filter((original) => !filter.country || by_original(original.id).some((translation) => translation.country === filter.country))
    .filter((original) => !query || [original.title, original.file_name, original.lot ?? ""].some((value) => value.toLowerCase().includes(query)))
    .sort((a, b) => (a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : filter.sort === "new" ? b.created_at.localeCompare(a.created_at) : a.created_at.localeCompare(b.created_at)));

  const filtered = Boolean(filter.query || filter.product || filter.country);

  return (
    <CoaDialog title="CoA 보관함" on_close={on_close} wide fixed_height>
      <div className={styles.filters}>
        <input className={styles.input} type="search" value={filter.query} placeholder="파일명 검색" aria-label="보관함 검색" onChange={(event) => on_filter({ ...filter, query: event.target.value })} />
        <select className={styles.select} value={filter.product} aria-label="제품으로 찾기" onChange={(event) => on_filter({ ...filter, product: event.target.value })}>
          <option value="">모든 제품</option>
          {products.map(([code, name]) => (
            <option key={code} value={code}>{name}</option>
          ))}
        </select>
        <select className={styles.select} value={filter.country} aria-label="사용 국가로 찾기" onChange={(event) => on_filter({ ...filter, country: event.target.value })}>
          <option value="">모든 국가</option>
          {use_countries.map((country) => (
            <option key={country.code} value={country.code}>{country.name}</option>
          ))}
        </select>
        <select className={styles.select} value={filter.sort} aria-label="정렬" onChange={(event) => on_filter({ ...filter, sort: event.target.value as ArchiveFilter["sort"] })}>
          <option value="new">등록일 최신순</option>
          <option value="old">등록일 오래된순</option>
        </select>
      </div>

      {list.length === 0 ? (
        <div className={styles.empty_pane} style={{ minHeight: "8rem" }}>
          <p>{originals.length === 0 ? "보관함에 저장된 CoA가 없습니다." : "조건에 맞는 CoA가 없습니다."}</p>
          {filtered && <button type="button" className={styles.button} onClick={() => on_filter(empty_filter)}>필터 초기화</button>}
        </div>
      ) : (
        <ul className={styles.archive_list}>
          {list.map((original) => {
            const items = by_original(original.id);
            return (
              <li key={original.id} className={styles.archive_item} data-current={original.id === current_id || undefined}>
                <div className={styles.archive_main}>
                  <div style={{ minWidth: 0 }}>
                    <div className={styles.archive_title}>
                      <button type="button" className={styles.pin} aria-pressed={original.pinned} title={original.pinned ? "고정 해제" : "맨 위에 고정"} aria-label={original.pinned ? "고정 해제" : "맨 위에 고정"} onClick={() => on_pin(original)}>
                        ★
                      </button>{" "}
                      {original.title}
                    </div>
                    {/* 제품·원본 언어는 눈에 띄게, 등록 시각은 작게. 파일 이름·크기·LOT는 마우스를 올리면 보인다 (검색은 그대로 됨) */}
                    <div className={styles.archive_meta} title={`${original.file_name} (${format_bytes(original.size)})${original.lot ? ` · LOT ${original.lot}` : ""}`}>
                      <span className={styles.meta_tag}>{original.product_name}</span>
                      <span className={styles.meta_tag} data-tone="lang">원본 {language_label(original.source_lang)}</span>
                      <span className={styles.meta_time}>
                        등록 {format_time(original.created_at)}
                        {original.created_by && ` · ${original.created_by}`}
                      </span>
                      {/* 비고: 같은 줄 오른쪽 빈 공간에 작게 (길면 … , 마우스를 올리면 전체) */}
                      {original.note && (
                        <span className={styles.archive_note} title={original.note}>
                          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M4 20h4L19 9l-4-4L4 16z" />
                            <path d="m13.5 6.5 4 4" />
                          </svg>
                          <span>{original.note}</span>
                        </span>
                      )}
                    </div>
                  </div>
                  <div className={styles.archive_side}>
                    {/* [원본 열기]만 글자 버튼, 나머지는 아이콘 (마우스를 올리면 이름이 보인다) */}
                    <div className={styles.archive_actions} style={{ gap: ".125rem" }}>
                      <button type="button" className={styles.open_pill} onClick={() => on_open(original.id)}>원본 열기</button>
                      <button type="button" className={styles.icon_action} title="원본 다운로드" aria-label="원본 다운로드" onClick={() => download_original(original)}>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
                        </svg>
                      </button>
                      <button type="button" className={styles.icon_action} title="편집 (성적서 이름·비고)" aria-label="편집" onClick={() => set_editing(original)}>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M4 20h4L19 9l-4-4L4 16z" />
                          <path d="m13.5 6.5 4 4" />
                        </svg>
                      </button>
                      <button type="button" className={styles.icon_action} data-danger="" title="원본 삭제 (번역본 포함)" aria-label="원본 삭제" onClick={() => on_delete_original(original)}>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
                        </svg>
                      </button>
                    </div>
                    {/* 번역본 개수: 누르면 아래에 번역본 목록이 펼쳐진다 (처음에는 접혀 있음) */}
                    {items.length > 0 ? (
                      <button
                        type="button"
                        className={styles.count_badge}
                        aria-expanded={expanded.has(original.id)}
                        onClick={() => toggle(original.id)}
                        title={expanded.has(original.id) ? "번역본 접기" : "번역본 펼치기"}
                      >
                        번역본 {items.length}
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="m6 9 6 6 6-6" />
                        </svg>
                      </button>
                    ) : (
                      <span className={styles.count_badge} data-empty="">번역본 없음</span>
                    )}
                  </div>
                </div>
                {items.length > 0 && expanded.has(original.id) ? (
                  <ul className={styles.translation_list}>
                    {items.map((translation) => (
                      <li key={translation.id} className={styles.translation_row}>
                        <span className={styles.translation_name}>
                          {language_label(translation.target_lang)} 번역본
                          {translation.label && ` · ${translation.label}`}
                          <span className={styles.badge} data-status={translation.status}>{status_labels[translation.status]}</span>
                          <span className={styles.field_note}>사용 국가 {country_label(translation.country)} · 수정 {format_time(translation.updated_at)}</span>
                          {translation.note && (
                            <span className={styles.archive_note} title={translation.note}>
                              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M4 20h4L19 9l-4-4L4 16z" />
                                <path d="m13.5 6.5 4 4" />
                              </svg>
                              <span>{translation.note}</span>
                            </span>
                          )}
                        </span>
                        {/* 원본 줄과 같은 모양: [열기] 알약 + 다운로드(Word·PDF 고르기)·편집·삭제 아이콘 */}
                        <span className={styles.archive_actions} style={{ gap: ".125rem" }}>
                          <button type="button" className={styles.open_pill} onClick={() => on_open(original.id, translation.target_lang)}>열기</button>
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
                                    open_print(export_data(original, translation));
                                  }}
                                >
                                  PDF 내보내기
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    set_download_menu(null);
                                    download_docx(export_data(original, translation));
                                  }}
                                >
                                  Word(.docx) 내보내기
                                </button>
                              </span>
                            )}
                          </span>
                          <button type="button" className={styles.icon_action} title="편집 (번역본 이름·비고)" aria-label="번역본 편집" onClick={() => set_editing_translation({ original, translation })}>
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M4 20h4L19 9l-4-4L4 16z" />
                              <path d="m13.5 6.5 4 4" />
                            </svg>
                          </button>
                          <button type="button" className={styles.icon_action} data-danger="" title="번역본 삭제" aria-label="번역본 삭제" onClick={() => on_delete_translation(translation)}>
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
                            </svg>
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {editing && <EditOriginal original={editing} on_close={() => set_editing(null)} on_save={on_edit_original} />}
      {editing_translation && <EditTranslation {...editing_translation} on_close={() => set_editing_translation(null)} on_save={on_edit_translation} />}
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
      <p className={styles.info_box}>
        제품: <strong>{original.product_name}</strong> · 원본 파일 <strong>{original.file_name}</strong>은(는) 바뀌지 않습니다.
      </p>
      <div className={styles.form_field}>
        <label htmlFor="edit_title">
          성적서 이름 <span className={styles.required}>*</span>
        </label>
        <input id="edit_title" className={styles.input} maxLength={200} value={title} onChange={(event) => set_title(event.target.value)} />
      </div>
      <div className={styles.form_field}>
        <label htmlFor="edit_note">비고</label>
        <textarea id="edit_note" className={styles.textarea} maxLength={1000} value={note} onChange={(event) => set_note(event.target.value)} />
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
      <p className={styles.info_box}>
        원본: <strong>{original.title}</strong> · <strong>{language_label(translation.target_lang)} 번역본</strong>의 번역 내용과 검수 상태는 바뀌지 않습니다.
      </p>
      <div className={styles.form_field}>
        <label htmlFor="edit_label">
          번역본 이름 <span className={styles.optional}>(선택)</span>
        </label>
        <input id="edit_label" className={styles.input} maxLength={100} value={label} placeholder="예: 싱가포르 거래처 제출용" onChange={(event) => set_label(event.target.value)} />
        <p className={styles.hint}>Word·PDF 제목과 파일 이름에도 들어갑니다.</p>
      </div>
      <div className={styles.form_field}>
        <label htmlFor="edit_translation_note">비고</label>
        <textarea id="edit_translation_note" className={styles.textarea} maxLength={1000} value={note} onChange={(event) => set_note(event.target.value)} />
      </div>
      {error && <p className={styles.alert}>{error}</p>}
    </CoaDialog>
  );
}
