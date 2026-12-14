import type { HsReviewNote } from "./hs_review_notes";
import { format_sg_code } from "./sg_hs_view";
import styles from "./regulations.module.css";

export type CandidateSelection = {
  notes: HsReviewNote[];
  change: (code: string, checked: boolean, name?: string) => void;
};

export type HsView = "all" | "ai";
export type HsListIds = { toggle: string; ai: string; panel: string; title: string };
export type HsToggleProps = {
  ids: HsListIds;
  active_view: HsView | null;
  toggle: (view: HsView) => void;
  ai_status: "disabled" | "idle" | "loading" | "ready";
  selected?: number;
};

export function HsPanelToggle({ ids, active_view, toggle, selected, ai_status }: HsToggleProps) {
  return <div className={styles.hs_trigger}>
    <div className={styles.hs_buttons} role="group" aria-label="HS 후보 보기">
      <button type="button" id={ids.toggle} aria-expanded={active_view === "all"} aria-controls={ids.panel}
        onClick={() => toggle("all")} data-hs-view="all" data-sg-hs-toggle>
        전체 후보 보기<span aria-hidden="true">{active_view === "all" ? "▲" : "▼"}</span>
      </button>
      <button type="button" id={ids.ai} aria-expanded={active_view === "ai"} aria-controls={ids.panel}
        disabled={ai_status === "disabled"} onClick={() => toggle("ai")} data-hs-view="ai"
        className={ai_status === "loading" ? "ai_busy" : undefined}>
        <span aria-hidden="true">✨</span> {ai_status === "loading" ? "AI 분석 중…" : ai_status === "ready" ? "AI 추천 결과" : "AI 후보 추천"}
      </button>
    </div>
    {!!selected && <span>검토 중 {selected}개</span>}
    {ai_status === "disabled" && <p className={styles.note}>로그인하면 AI 후보 추천을 이용할 수 있어요.</p>}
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

// 예전 초안에는 지금의 품목표에서 빠진 코드도 있을 수 있다.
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
