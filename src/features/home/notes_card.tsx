"use client";

// ⑥ 특이사항 메모. cursor_test NotesCard 흐름(작성·수정·삭제, 해결 처리, 국가·업무 필터, 미해결 우선)을 옮겼다.
// 앞으로 각 탭에서 쓴 메모도 여기 모아 보여 준다 (저장소: notes_store.ts).
import { useState, type FormEvent } from "react";
import styles from "../../app/home.module.css";
import { CountrySelect } from "./country_select";
import { country_name, hq_timezone, note_categories, note_category_keys, type NoteCategory } from "./home_constants";
import { HomeDialog } from "./home_dialog";
import { create_note, delete_note, set_note_resolved, update_note, useHomeNotes, type NoteInput, type StoredNote } from "./notes_store";
import { date_key_in_zone, format_date_time_ko } from "./home_time";

const common = "__common__";
const mmdd = (iso: string) => (iso ? date_key_in_zone(new Date(iso), hq_timezone).slice(5).replace("-", "/") : "");

function NoteFormDialog({
  note,
  default_country,
  author,
  on_close,
}: {
  note: StoredNote | null;
  default_country: string | null;
  author: string;
  on_close: () => void;
}) {
  const [form, set_form] = useState<NoteInput>({
    content: note?.content ?? "",
    country_code: note ? note.country_code : default_country,
    work_category: note?.work_category ?? "other",
  });
  const [error, set_error] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!form.content.trim()) return set_error("메모 내용을 입력해 주세요.");
    if (form.content.trim().length > 2000) return set_error("메모는 2000자 이내로 입력해 주세요.");
    try {
      if (note) update_note(note.id, form);
      else create_note(form, author);
      on_close();
    } catch (failure) {
      set_error(failure instanceof Error ? failure.message : "저장하지 못했습니다. 다시 시도해 주세요.");
    }
  }

  return (
    <HomeDialog
      title={note ? "메모 수정" : "메모 작성"}
      on_close={on_close}
      footer={
        <>
          <button type="button" className={styles.button_secondary} onClick={on_close}>취소</button>
          <button type="submit" form="home_note_form" className={styles.button_primary}>{note ? "저장" : "메모 남기기"}</button>
        </>
      }
    >
      <form id="home_note_form" className={styles.form_grid} onSubmit={submit} noValidate>
        <div className={styles.field}>
          <label htmlFor="note_content">메모 내용<span className={styles.required}> *</span></label>
          <textarea
            id="note_content"
            rows={4}
            maxLength={2000}
            className={styles.input}
            placeholder="예: 싱가포르 바이어가 라벨에 할랄 인증번호 추가 요청"
            value={form.content}
            autoFocus
            onChange={(e) => set_form((current) => ({ ...current, content: e.target.value }))}
          />
        </div>
        <div className={styles.form_row}>
          <div className={styles.field}>
            <label htmlFor="note_country">관련 국가</label>
            <CountrySelect id="note_country" className={styles.input} value={form.country_code ?? ""} on_change={(code) => set_form((current) => ({ ...current, country_code: code || null }))} empty_label="공통" />
          </div>
          <div className={styles.field}>
            <label htmlFor="note_category">관련 업무</label>
            <select id="note_category" className={styles.input} value={form.work_category} onChange={(e) => set_form((current) => ({ ...current, work_category: e.target.value as NoteCategory }))}>
              {note_category_keys.map((key) => (
                <option key={key} value={key}>{note_categories[key]}</option>
              ))}
            </select>
          </div>
        </div>
        <p className={styles.field_hint}>작성자와 작성 시각은 저장할 때 자동으로 기록됩니다.</p>
        {error && <p className={styles.alert_error} role="alert">{error}</p>}
      </form>
    </HomeDialog>
  );
}

export function NotesCard({ default_country, author }: { default_country: string | null; author: string }) {
  const notes = useHomeNotes();
  const [filter_country, set_filter_country] = useState("");
  const [filter_category, set_filter_category] = useState<NoteCategory | "">("");
  const [show_resolved, set_show_resolved] = useState(false);
  const [form, set_form] = useState<{ note: StoredNote | null } | null>(null);
  const [confirm_id, set_confirm_id] = useState<string | null>(null);
  const [expanded, set_expanded] = useState<string | null>(null);
  const [action_error, set_action_error] = useState("");
  const [show_all, set_show_all] = useState(false);

  const by_order = (a: StoredNote, b: StoredNote) => (a.status !== b.status ? (a.status === "open" ? -1 : 1) : a.created_at < b.created_at ? 1 : -1);
  // 카드: 필터 없이 미해결 메모만 최신순. 전체 보기 창: 국가·업무 필터와 해결된 메모 보기 적용
  const card_list = notes.value.filter((note) => note.status === "open").sort(by_order);
  const full_list = notes.value
    .filter((note) => !filter_country || (filter_country === common ? !note.country_code : note.country_code === filter_country))
    .filter((note) => !filter_category || note.work_category === filter_category)
    .filter((note) => show_resolved || note.status === "open")
    .sort(by_order);
  const open_count = notes.value.filter((note) => note.status === "open").length;
  const resolved_count = notes.value.length - open_count;

  function run(action: () => void) {
    set_action_error("");
    try {
      action();
    } catch (failure) {
      set_action_error(failure instanceof Error ? failure.message : "처리하지 못했습니다.");
    }
    set_confirm_id(null);
  }

  const filters = (
    <div className={styles.filter_row}>
      <CountrySelect aria_label="메모 국가 필터" className={styles.select_small} value={filter_country} on_change={set_filter_country} empty_label="모든 국가" extra_options={[{ value: common, label: "공통" }]} />
      <select aria-label="메모 업무 필터" className={styles.select_small} value={filter_category} onChange={(e) => set_filter_category(e.target.value as NoteCategory | "")}>
        <option value="">모든 업무</option>
        {note_category_keys.map((key) => (
          <option key={key} value={key}>{note_categories[key]}</option>
        ))}
      </select>
      <label className={styles.check_label}>
        <input type="checkbox" checked={show_resolved} onChange={(e) => set_show_resolved(e.target.checked)} />
        해결된 메모 보기{resolved_count > 0 && ` (${resolved_count})`}
      </label>
    </div>
  );

  /** 메모 목록. full이면 전체 보기 팝업용(내용을 모두 펼치고 안쪽 스크롤 없음) */
  const render_body = (full: boolean) => (
    <>
      {action_error && <p className={styles.alert_error} role="alert">{action_error}</p>}
      {notes.status === "loading" ? (
        <p className={styles.card_status}>메모 불러오는 중…</p>
      ) : notes.status === "unavailable" ? (
        <p className={styles.alert_error}>이 브라우저의 저장소를 쓸 수 없어 메모를 불러오지 못했습니다.</p>
      ) : (full ? full_list : card_list).length === 0 ? (
        <p className={styles.empty_text}>
          {notes.value.length === 0 ? "등록된 특이사항이 없습니다." : full ? "조건에 맞는 메모가 없습니다." : "미해결 메모가 없습니다. 해결된 메모는 '전체 보기'에서 볼 수 있습니다."}
        </p>
      ) : (
        <ul className={full ? styles.plain_list : `${styles.plain_list} ${styles.scroll_list}`}>
          {(full ? full_list : card_list).map((note) => {
            const resolved = note.status === "resolved";
            return (
              <li key={note.id} className={styles.note_item} data-resolved={resolved || undefined}>
                <div className={styles.note_meta}>
                  <span className={styles.source_chip}>{note.country_code ? country_name(note.country_code) : "공통"}</span>
                  <span className={styles.category_chip}>{note_categories[note.work_category]}</span>
                  <span className={styles.row_time} title={note.created_at ? format_date_time_ko(note.created_at) : undefined}>
                    {mmdd(note.created_at)}
                    {note.created_by && ` · ${note.created_by}`}
                  </span>
                  {resolved && (
                    <span className={styles.resolved_chip} title={note.resolved_at ? format_date_time_ko(note.resolved_at) : undefined}>
                      해결{note.resolved_by && ` · ${note.resolved_by}`}
                    </span>
                  )}
                  <span className={styles.note_actions}>
                    {confirm_id === note.id ? (
                      <>
                        <span>삭제할까요?</span>
                        <button type="button" className={styles.link_danger} onClick={() => run(() => delete_note(note.id))}>삭제</button>
                        <button type="button" className={styles.link_button} onClick={() => set_confirm_id(null)}>취소</button>
                      </>
                    ) : (
                      <>
                        <button type="button" className={styles.link_button} onClick={() => run(() => set_note_resolved(note.id, !resolved, author))}>
                          {resolved ? "미해결로 되돌리기" : "해결 완료"}
                        </button>
                        <button type="button" className={styles.link_button} onClick={() => set_form({ note })}>수정</button>
                        <button type="button" className={styles.link_button} onClick={() => set_confirm_id(note.id)}>삭제</button>
                      </>
                    )}
                  </span>
                </div>
                <p
                  className={styles.note_content}
                  data-expanded={full || expanded === note.id || undefined}
                  onClick={full ? undefined : () => set_expanded((current) => (current === note.id ? null : note.id))}
                  title={full || expanded === note.id ? undefined : "눌러서 전체 보기"}
                >
                  {note.content}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );

  return (
    <section className={`${styles.card} ${styles.notes_card}`} aria-labelledby="home_notes_heading">
      <div className={styles.card_head}>
        <h2 id="home_notes_heading">
          특이사항 메모
        </h2>
        <div className={styles.card_actions}>
          {notes.value.length > 0 && (
            <button type="button" className={styles.button_small} onClick={() => set_show_all(true)}>
              전체 보기
            </button>
          )}
          <button type="button" className={styles.button_primary_small} onClick={() => set_form({ note: null })}>+ 메모 작성</button>
        </div>
      </div>
      {/* 카드에는 필터 없이 미해결 메모만. 국가·업무 필터와 해결된 메모 보기는 '전체 보기' 창에 있다 */}
      {render_body(false)}
      {show_all && (
        <HomeDialog title="특이사항 메모 전체" on_close={() => set_show_all(false)} wide>
          <div className={styles.dialog_stack}>
            {filters}
            {render_body(true)}
          </div>
        </HomeDialog>
      )}
      {form && <NoteFormDialog note={form.note} default_country={default_country} author={author} on_close={() => set_form(null)} />}
    </section>
  );
}
