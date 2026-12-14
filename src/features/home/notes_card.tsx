"use client";

// ⑥ 특이사항 메모. cursor_test NotesCard 흐름(작성·수정·삭제, 해결 처리, 국가·업무 필터, 미해결 우선)을 옮겼다.
// 각 탭의 메모 아이콘(tab_note_button.tsx)으로 쓴 메모도 여기 모아 보여 준다 (저장소: notes_store.ts).
// 탭에서 쓴 메모는 초록 칩(관련 업무 자리)에 탭 이름이 보이고, 누르면 그 탭으로 이동한다.
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import styles from "../../app/home.module.css";
import { EmptyState } from "./empty_state";
import { CountrySelect } from "./country_select";
import { NoteCategorySelect } from "./event_type_select";
import { country_name, hq_timezone, note_category_label } from "./home_constants";
import { store_notice, useHomePrefs } from "./home_store";
import { HomeDialog } from "./home_dialog";
import { DeleteConfirmDialog } from "./delete_confirm";
import { NoteIcon } from "./note_icons";
import { note_tab_href, note_tab_of_note, note_tabs } from "./note_tabs";
import { NoteScopeFilter, note_in_scope, type NoteScope } from "./note_scope_filter";
import { create_note, delete_note, set_note_resolved, update_note, useHomeNotes, type NoteInput, type StoredNote } from "./notes_store";
import { demo_notes } from "./home_demo";
import { date_key_in_zone, format_date_time_ko } from "./home_time";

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
  // 수정 창을 연 때의 값: 저장할 때 이 창에서 실제로 바꾼 항목만 저장하는 데 쓴다 (탭에서 같은 메모를 따로 고쳤을 때 되돌리지 않게)
  const [before] = useState<NoteInput>(form);
  const [error, set_error] = useState("");
  // 팀 DB에 저장하는 동안 (두 번 눌러 두 건이 생기지 않게 [저장]을 잠근다)
  const [saving, set_saving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.content.trim()) return set_error("메모 내용을 입력해 주세요.");
    if (form.content.trim().length > 2000) return set_error("메모는 2000자 이내로 입력해 주세요.");
    set_saving(true);
    try {
      if (note) await update_note(note.id, before, form);
      else await create_note(form, author);
      on_close();
    } catch (failure) {
      set_error(failure instanceof Error ? failure.message : "저장하지 못했습니다. 다시 시도해 주세요.");
    } finally {
      set_saving(false);
    }
  }

  return (
    <HomeDialog
      title={note ? "메모 수정" : "메모 작성"}
      on_close={on_close}
      footer={
        <>
          <button type="button" className={styles.button_secondary} onClick={on_close}>취소</button>
          <button type="submit" form="home_note_form" className={styles.button_primary} disabled={saving}>{saving ? "저장 중…" : "저장"}</button>
        </>
      }
    >
      <form id="home_note_form" className={styles.form_grid} onSubmit={submit} noValidate>
        <div className={styles.field}>
          <label htmlFor="note_content">메모 내용<span className={styles.required}> *</span></label>
          <textarea
            id="note_content"
            // 기본 높이 70px(CSS .note_textarea, 약 2줄 반). 더 쓰려면 오른쪽 아래를 끌어 늘린다 (2026-12-10 담당자: 전에는 4줄 114px)
            rows={2}
            maxLength={2000}
            className={`${styles.input} ${styles.note_textarea}`}
            placeholder="예: 싱가포르 바이어가 라벨에 할랄 인증번호 추가 요청"
            value={form.content}
            data-autofocus /* 창이 열리면 여기에 커서 (React autoFocus는 창이 열리기 전에 실행돼 닫기 버튼에 커서가 갔음, home_dialog.tsx) */
            onChange={(e) => set_form((current) => ({ ...current, content: e.target.value }))}
          />
        </div>
        <div className={styles.form_row}>
          <div className={styles.field}>
            <label htmlFor="note_country">관련 국가</label>
            <CountrySelect id="note_country" className={styles.input} value={form.country_code ?? ""} on_change={(code) => set_form((current) => ({ ...current, country_code: code || null }))} empty_label="공통" from="notes" removable />
          </div>
          <div className={styles.field}>
            <label htmlFor="note_category">관련 업무</label>
            {note?.source_tab ? (
              // 탭에서 쓴 메모는 관련 업무가 그 탭 이름으로 고정
              // 옆의 관련 국가 칸과 같은 높이·모서리의 상자에 넣되, 바꿀 수 없는 값이라 옅은 바탕 (2026-12-10 담당자: 칩만 떠 있어 균형이 안 맞음)
              <p id="note_category" className={`${styles.input} ${styles.fixed_value}`}>
                <span className={styles.fixed_value_name}>{note_tabs[note.source_tab]}</span>
                <span className={styles.fixed_value_hint}>탭에서 작성</span>
              </p>
            ) : (
              <NoteCategorySelect id="note_category" className={styles.input} value={form.work_category} on_change={(next) => set_form((current) => ({ ...current, work_category: next }))} />
            )}
          </div>
        </div>
        {error && <p className={styles.alert_error} role="alert">{error}</p>}
      </form>
    </HomeDialog>
  );
}

// 메모 내용 한 줄. 잘려서 '…'가 붙은 메모만 눌러서 펼친다.
// 한 줄에 다 보이는 메모는 눌러도 그대로 둔다 (펼치면 내용이 아래 줄로 내려가기만 해서, 2026-12-09 담당자 요청).
function NoteContent({ content, expanded, on_toggle }: { content: string; expanded: boolean; on_toggle?: () => void }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [clipped, set_clipped] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element || expanded) return;
    const measure = () => set_clipped(element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [content, expanded]);

  const can_toggle = Boolean(on_toggle) && (clipped || expanded);
  return (
    <p
      ref={ref}
      className={styles.note_content}
      data-expanded={expanded || undefined}
      data-clipped={clipped || undefined}
      onClick={can_toggle ? on_toggle : undefined}
      title={can_toggle && !expanded ? "눌러서 전체 보기" : undefined}
    >
      {content}
    </p>
  );
}

export function NotesCard({ default_country, author }: { default_country: string | null; author: string }) {
  const notes = useHomeNotes();
  const [filter_country, set_filter_country] = useState("");
  const [filter_scope, set_filter_scope] = useState<NoteScope>("");
  const prefs = useHomePrefs().value;
  const custom_categories = prefs.custom_note_categories;
  const [show_resolved, set_show_resolved] = useState(false);
  const [form, set_form] = useState<{ note: StoredNote | null } | null>(null);
  const [confirm_id, set_confirm_id] = useState<string | null>(null);
  const [expanded, set_expanded] = useState<string | null>(null);
  const [action_error, set_action_error] = useState("");
  const [show_all, set_show_all] = useState(false);

  // 등록된 메모가 하나도 없으면 예시 메모를 보인다 (home_demo.ts, 2026-12-14). 예시는 체크·수정·삭제를 막는다
  const notice = store_notice(notes, "메모");
  const [demo_list] = useState<StoredNote[]>(() => demo_notes());
  const demo = !notice && notes.value.length === 0;
  const all_notes = demo ? demo_list : notes.value;

  const by_order = (a: StoredNote, b: StoredNote) => (a.status !== b.status ? (a.status === "open" ? -1 : 1) : a.created_at < b.created_at ? 1 : -1);
  // 카드: 필터 없이 미해결 메모만 최신순. 전체 보기 창: 국가·업무 필터와 해결된 메모 보기 적용
  const card_list = all_notes.filter((note) => note.status === "open").sort(by_order);
  const full_list = all_notes
    .filter((note) => !filter_country || note.country_code === filter_country)
    // 관련 업무 필터 하나: HOME에서 쓴 메모의 업무 또는 메모를 쓴 탭 (칩에 보이는 이름과 같음)
    .filter((note) => note_in_scope(note, filter_scope))
    .filter((note) => show_resolved || note.status === "open")
    .sort(by_order);
  const open_count = all_notes.filter((note) => note.status === "open").length;
  const resolved_count = all_notes.length - open_count;

  // 해결·삭제는 팀 DB에 저장이 끝난 뒤 목록에 반영된다. 실패하면 목록은 그대로 두고 안내만 띄운다
  async function run(action: () => Promise<void>) {
    set_action_error("");
    set_confirm_id(null);
    try {
      await action();
    } catch (failure) {
      set_action_error(failure instanceof Error ? failure.message : "처리하지 못했습니다.");
    }
  }

  const filters = (
    <div className={styles.filter_row}>
      <CountrySelect aria_label="메모 국가 필터" only="notes" className={styles.select_small} value={filter_country} on_change={set_filter_country} empty_label="전체" />
      <NoteScopeFilter value={filter_scope} on_change={set_filter_scope} />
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
      {notice ? (
        // 불러오는 중 · 로그인 전(로그인하면 팀 메모 표시) · 불러오지 못함
        <EmptyState alert={notice.alert} title={notice.title} sub={notice.sub} />
      ) : (full ? full_list : card_list).length === 0 ? (
        // 비어 있을 때: 짧은 한 줄 + 작은 안내 한 줄 (카드에서는 남는 자리 가운데, 2026-12-09)
        <EmptyState
          title={all_notes.length === 0 ? "등록된 메모 없음" : full ? "조건에 맞는 메모 없음" : "미해결 메모 없음"}
          sub={all_notes.length === 0 ? "[+ 메모 작성]으로 추가" : full ? undefined : "해결된 메모는 [전체 보기]에서 확인"}
        />
      ) : (
        <ul className={full ? styles.plain_list : `${styles.plain_list} ${styles.scroll_list}`}>
          {(full ? full_list : card_list).map((note) => {
            const resolved = note.status === "resolved";
            return (
              // 2026-12-12 채채 시안(HomeV2): 줄 앞 체크 상자 = 해결(지금의 해결 단추와 같은 동작), 국가 코드 칩, 내용 아래 작은 줄(업무 · 날짜 · 쓴 사람)
              <li key={note.id} className={styles.note_v2} data-resolved={resolved || undefined} data-confirming={confirm_id === note.id || undefined}>
                <input
                  type="checkbox"
                  className={styles.note_check}
                  checked={resolved}
                  disabled={demo}
                  onChange={() => run(() => set_note_resolved(note.id, !resolved, author))}
                  aria-label={resolved ? "미해결로 되돌리기" : "해결 완료"}
                  title={resolved ? "미해결로 되돌리기" : "해결 완료"}
                />
                <span className={styles.note_code} title={note.country_code ? country_name(note.country_code) : undefined}>{note.country_code ?? "공통"}</span>
                <div className={styles.note_body}>
                  <NoteContent
                    content={note.content}
                    expanded={full || expanded === note.id}
                    on_toggle={full ? undefined : () => set_expanded((current) => (current === note.id ? null : note.id))}
                  />
                  <p className={styles.note_sub}>
                    {/* 탭 메모(그 탭에서 쓴 메모, 또는 HOME에서 관련 업무로 탭을 고른 메모)는 탭 이름을 누르면 그 탭으로 */}
                    {note_tab_of_note(note) ? (
                      <Link href={note_tab_href(note_tab_of_note(note)!, note.source_country, note.country_code)} prefetch={false} className={styles.note_sub_link} title={`${note_tabs[note_tab_of_note(note)!]} ${note.source_tab ? "탭에서 작성" : "관련 탭"} — 눌러서 이동`}>
                        {note_tabs[note_tab_of_note(note)!]}
                      </Link>
                    ) : (
                      <span>{note_category_label(note.work_category, custom_categories)}</span>
                    )}
                    <span title={[note.created_at ? format_date_time_ko(note.created_at) : "", note.created_by].filter(Boolean).join(" · ") || undefined}>
                      {" · "}
                      {mmdd(note.created_at)}
                      {note.created_by && ` · ${note.created_by}`}
                    </span>
                    {resolved && (
                      <span className={styles.note_resolved} title={note.resolved_at ? format_date_time_ko(note.resolved_at) : undefined}>
                        {" · "}해결{note.resolved_by && ` ${note.resolved_by}`}
                      </span>
                    )}
                  </p>
                </div>
                {!demo && <span className={styles.note_actions}>
                  <button type="button" className={styles.note_icon} onClick={() => set_form({ note })} aria-label="수정" title="수정">
                    <NoteIcon name="edit" />
                  </button>
                  <button type="button" className={styles.note_icon} data-tone="danger" onClick={() => set_confirm_id(note.id)} aria-label="삭제" title="삭제">
                    <NoteIcon name="remove" />
                  </button>
                </span>}
              </li>
            );
          })}
        </ul>
      )}
      {confirm_id && (
        <DeleteConfirmDialog title="메모 삭제" on_cancel={() => set_confirm_id(null)} on_confirm={() => { const id = confirm_id; void run(() => delete_note(id)); }} />
      )}
    </>
  );

  return (
    <section className={`${styles.card} ${styles.notes_card}`} aria-labelledby="home_notes_heading">
      <div className={styles.card_head}>
        <h2 id="home_notes_heading">
          메모{demo && <span className={styles.count}> 예시</span>}
        </h2>
        <div className={styles.card_actions}>
          {all_notes.length > 0 && (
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
        <HomeDialog title="메모 전체" on_close={() => set_show_all(false)} wide class_name={`${styles.notes_full_dialog} ${styles.full_list_dialog}`}>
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
