import type { HsReviewNote } from "./hs_review_notes";
import { format_sg_code } from "./sg_hs_view";
import styles from "./regulations.module.css";

export type CandidateSelection = {
  notes: HsReviewNote[];
  change: (code: string, checked: boolean, name?: string) => void;
};

export type HsListIds = { toggle: string; panel: string; title: string };
export type HsToggleProps = { ids: HsListIds; open: boolean; toggle: () => void; selected?: number };

export function HsPanelToggle({ ids, open, toggle, selected }: HsToggleProps) {
  return <div className={styles.hs_trigger}>
    <button type="button" id={ids.toggle} className={styles.evidence_toggle} aria-expanded={open}
      aria-controls={ids.panel} onClick={toggle} data-sg-hs-toggle>
      후보 조회 · AI 비교 {open ? "접기" : "펼치기"}<span aria-hidden="true">{open ? "▲" : "▼"}</span>
    </button>
    {!!selected && <span>검토 중 {selected}개</span>}
  </div>;
}

export function CandidateChoice({ code, name, selection }: {
  code: string; name?: string; selection?: CandidateSelection;
}) {
  const formatted = format_sg_code(code);
  if (!selection) return formatted;
  return <label className={styles.hs_choice}>
    <input type="checkbox" checked={selection.notes.some(item => item.code === code)}
      aria-label={formatted + " 검토 후보로 선택"} onChange={event => selection.change(code, event.target.checked, name)} />
    <strong>{formatted}</strong>
  </label>;
}

// 예전 초안에는 지금의 품목표에서 빠진 코드도 있을 수 있다. 다른 쪽의 후보와 혼동하지 않게 전체 목록으로 검사한다.
export function MissingCandidates({ rows, selection }: { rows: { code: string }[]; selection?: CandidateSelection }) {
  if (!selection) return null;
  const missing = selection.notes.filter(note => !rows.some(row => row.code === note.code));
  if (!missing.length) return null;
  return <details className={styles.hs_source}>
    <summary>현재 품목표에 없는 이전 선택 {missing.length}개</summary>
    <ul className={styles.hs_saved}>{missing.map(note => <li key={note.code}>
      <CandidateChoice code={note.code} name={note.name} selection={selection} /> {note.name}
    </li>)}</ul>
  </details>;
}

const page_size = 5;

export function candidate_page<T>(rows: T[], page: number) {
  return rows.slice(page * page_size, (page + 1) * page_size);
}

export function CandidatePager({ total, page, change }: {
  total: number; page: number; change: (page: number) => void;
}) {
  const pages = Math.ceil(total / page_size);
  if (pages < 2) return null;
  return <nav className={styles.hs_pager} aria-label="HS 후보 페이지">
    <button type="button" data-hs-prev disabled={page === 0} onClick={() => change(page - 1)}>이전</button>
    <span aria-live="polite" aria-atomic="true">{page + 1} / {pages}</span>
    <button type="button" data-hs-next disabled={page + 1 >= pages} onClick={() => change(page + 1)}>다음</button>
  </nav>;
}
