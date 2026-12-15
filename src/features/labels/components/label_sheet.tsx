'use client';
// 12/3 화면 개편: 오른쪽 라벨 미리보기 시트. 점선 밑줄 문구에 마우스를 올리면(약 400ms 뒤) 또는 키보드 초점을 주면 한국어 뜻이 보인다.
// 한국어 뜻은 초안 줄 단위 값(row.meaning)이다.
// 12/3 박진혁: 미리보기 직접 수정. 수정 가능한 문구를 누르면 툴팁을 바로 닫고 작은 편집 팝업을 띄운다.
// 팝업은 시트 위에 겹쳐 띄워(absolute) 라벨 배치·크기를 바꾸지 않는다. 적용·복원은 workspace의 기존 편집 처리(edit_draft·restore_row)로 넘긴다.
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import type { DraftRow } from '../services/label_generator';
import { output_checks_left, type OutputCheck, type OutputCheckId } from '../services/output_checks';
import type { review_nutrition_label } from '../services/nutrition_label';
import type { SourceReference } from '../services/source_reference';
import { optional_row_keys, local_rows_merged } from '../services/review_display';
import { storage_after_date } from '../services/label_output';
import { text_segments } from '../services/text_segments';
import { sheet_clauses, sheet_clause_basis, type RowClause } from '../services/label_clauses';
import { row_untranslated, row_tip, row_parts, heading_tip, nutrition_title_tip, nutrition_name_tip, back_ok } from '../services/meaning_display';
import { fit_tip_at } from './fit_tip';
import { basis_links } from '../services/basis_links';
import { popup_reason } from '../services/popup_reason';
import styles from '../../../app/labels/labels.module.css';

type Nutrition = ReturnType<typeof review_nutrition_label>;
// editable: 미리보기에서 고칠 수 있는 줄 키. originals: 자동 생성 원본 줄(복원·참고 한국어용).
// references: 줄별 비교 근거(제품 관리 등록 원문·확인값). 12/3 필수 문구 카드 제거 후 카드 i 설명의 내용(검토 사유·비교 근거·모의 번역 원문)을 팝업에서 보여 준다.
export type SheetEdit = { editable: Set<string>; originals?: Record<string, DraftRow>; references?: Record<string, SourceReference[]>; on_apply: (key: string, text: string) => void; on_restore: (key: string) => void };
type Open = { key: string; top: number; left: number; text: string };
// 2026-12-11(최유진): 출력 전 확인 중 특정 줄을 보고 판단하는 항목(output_checks.split_output_checks). 줄 옆 [확인 n]/[확인됨] 표시를 누르면 확인 팝업이 뜬다.
// 표시는 <button lang="ko">라 인쇄·PDF 복사본(clean_exact_copy)에서 지워진다. 팝업은 시트 밖(sheet_wrap)에 띄워 복사 대상이 아니다.
export type SheetChecks = { rows: Record<string, OutputCheck[]>; state: Partial<Record<OutputCheckId, boolean>> | undefined; on_pick: (id: OutputCheckId, on: boolean) => void };
type CheckOpen = { key: string; top: number; left: number };

// 12/8: 한국어 뜻 문구 결정은 services/meaning_display.ts(row_tip, 순수 함수·테스트 있음)로 옮겼다.
function Term({ row, editing, on_open, untranslated = false, tip_id = `label_tip_${row.key}` }: { row: DraftRow; editing: boolean; on_open?: (event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => void; untranslated?: boolean; tip_id?: string }) {
  const key_down = (event: KeyboardEvent<HTMLElement>) => { if (on_open && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); on_open(event); } };
  // untranslated: 번역되지 않은 원문이 라벨 문구 자리에 있음 → 보류 색으로 표시하고 인쇄·PDF 복사본에 "[번역 필요 · 미번역 원문]" 표식을 붙이는 표지(label_export.mark_untranslated). 한국어 뜻 툴팁은 그대로 보인다.
  return <span className={`${styles.term} ${on_open ? styles.term_editable : ''} ${untranslated ? styles.sheet_pending : ''}`} {...(untranslated ? { 'data-label-untranslated': '' } : {})} tabIndex={0} aria-describedby={editing ? undefined : tip_id}
    data-editing={editing || undefined} role={on_open ? 'button' : undefined} aria-haspopup={on_open ? 'dialog' : undefined} aria-expanded={on_open ? editing : undefined}
    onClick={on_open} onKeyDown={on_open ? key_down : undefined}>
    {text_segments(row.text, row.emphasis).map((seg, i) => seg.bold ? <strong key={i} className={styles.allergen_em}>{seg.text}</strong> : <span key={i}>{seg.text}</span>)}
    {!editing && <span id={tip_id} role="tooltip" lang="ko" className={styles.tip}>{row_tip(row)}</span>}
  </span>;
}
// 12/8(번역 2차): 원재료 줄은 구성품명·원재료·원산지 조각마다 따로 한국어 뜻 툴팁을 보인다(줄 문구와 정확히 대응하는 조각 정보가 있을 때만, 문구가 바뀌면 자동 무효).
// 문구·순서·굵게 표시(알레르기 강조)는 그대로이고, 툴팁(role=tooltip)은 인쇄·PDF 복사본에서 제거된다. 바깥 줄에는 .term 대신 클릭 편집만 둬 조각 툴팁끼리 겹쳐 열리지 않는다.
function PartsText({ row, editing, on_open, untranslated }: { row: DraftRow; editing: boolean; on_open?: (event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => void; untranslated: boolean }) {
  const parts = row_parts(row)!;
  const emph = (a: number, b: number) => (row.emphasis ?? []).filter(e => e.end > a && e.start < b).map(e => ({ start: Math.max(e.start, a) - a, end: Math.min(e.end, b) - a }));
  const piece = (a: number, b: number, k: string) => text_segments(row.text.slice(a, b), emph(a, b)).map((seg, i) => seg.bold ? <strong key={`${k}${i}`} className={styles.allergen_em}>{seg.text}</strong> : <span key={`${k}${i}`}>{seg.text}</span>);
  const nodes: React.ReactNode[] = [];
  let at = 0;
  parts.forEach((p, i) => {
    if (p.start > at) nodes.push(...piece(at, p.start, `g${i}`));
    nodes.push(<span key={`p${i}`} className={styles.part} tabIndex={0}>{piece(p.start, p.end, `t${i}`)}<span role="tooltip" lang="ko" className={styles.tip}>{p.ko}</span></span>);
    at = p.end;
  });
  if (at < row.text.length) nodes.push(...piece(at, row.text.length, 'tail'));
  return <span className={`${on_open ? styles.term_editable : ''} ${untranslated ? styles.sheet_pending : ''}`} {...(untranslated ? { 'data-label-untranslated': '' } : {})} role={on_open ? 'button' : undefined} aria-haspopup={on_open ? 'dialog' : undefined} aria-expanded={on_open ? editing : undefined}
    data-editing={editing || undefined} onClick={on_open} onKeyDown={on_open ? (event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); on_open(event); } }) : undefined}>{nodes}</span>;
}
// untranslated: 번역되지 않은 주의 문구 원문. 인쇄·PDF 복사본에서 "[번역 필요 · 미번역 원문]" 표시를 붙이는 데 쓰는 표식이다(label_export.print_label).
function Pending({ text, editing, on_open, untranslated = false }: { text: string; editing: boolean; on_open?: (event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => void; untranslated?: boolean }) {
  // 2026-12-10(3단계): data-label-pending — 실제 부착용 PDF는 이 표식(확인 필요 자리표시)이 하나라도 남으면 출력하지 않는다(label_exact_pdf.pending_places).
  const mark = { 'data-label-pending': '', ...(untranslated ? { 'data-label-untranslated': '' } : {}) };
  if (!on_open) return <span className={styles.sheet_pending} {...mark}>{text}</span>;
  return <span className={`${styles.sheet_pending} ${styles.term_editable}`} {...mark} role="button" tabIndex={0} aria-haspopup="dialog" aria-expanded={editing}
    onClick={on_open} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); on_open(event); } }}>{text}</span>;
}

// 편집 팝업: 참고 한국어(자동 생성 기준) · 현지어 문구 · 적용/취소 · 자동 생성 문구로 복원. Esc는 취소.
// 2026-12-14(채주현, 전체 UI 25차): docked = 왼쪽 칸 맨 위 자리(#label_edit_slot)에 붙어 열림(누른 문구 아래 떠 있지 않음).
function EditPopup({ row, original, references, open, lang, on_text, on_apply, on_restore, on_close, docked = false }: {
  row: DraftRow; original?: DraftRow; references: SourceReference[]; open: Open; lang: string; on_text: (text: string) => void; on_apply: () => void; on_restore: () => void; on_close: () => void; docked?: boolean;
}) {
  // 12/4: AI 번역 줄이면 한국어(또는 영문) 원문과 AI 역번역을 따로 보여 준다.
  const ai = (row.ai ?? original?.ai) || null;
  const ref_label = ai ? (row.key === 'precaution' && row.status === 'edited' ? (ai.source_lang === 'ko' ? '한국어 원문 (직접 입력)' : '원문 (직접 입력)') : ai.source_lang === 'ko' ? '한국어 원문 (제품 관리)' : '영문 원문 (제품 관리)') : original?.source_fill?.language === 'ko' ? '한국어 원문 (제품 관리)' : '자동 생성 문구의 한국어 뜻';
  const ref_text = ai ? ai.source_text : original?.meaning ?? null;
  const can_restore = Boolean(original && original.text.trim() && original.text !== row.text);
  return <div role="dialog" aria-label={`${row.label_ko} 문구 수정`} className={`${styles.edit_popup} ${docked ? styles.edit_docked : ''}`} style={docked ? undefined : { top: open.top, left: open.left }}
    lang="ko" onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); on_close(); } }}>
    <p className={styles.edit_popup_title}><strong>{row.label_ko}</strong> <span className={styles.muted}>{shown_title(row)}</span></p>
    {/* 2026-12-14(채주현, 31차 · 채채 "해석값이 위로 가는 건 이상함"): 고칠 문구 칸을 맨 위에, 원문·AI 재번역은 그 아래 나란히(참고) */}
    <label className={styles.edit_popup_label}>라벨 문구 ({shown_title(row)})
      <textarea autoFocus className={styles.edit_popup_input} rows={3} value={open.text} lang={lang} onChange={event => on_text(event.target.value)} />
    </label>
    <div className={styles.edit_popup_refs}>
    <p className={styles.edit_popup_ref}><span className={styles.muted}>{ref_label}</span><br />{ref_text ?? <span className={styles.muted}>확인 필요</span>}</p>
    {/* 2026-12-13: 번역과 같은 호출의 back_ko는 원문을 베끼는 경우가 많아, 번역문만 보낸 별도 호출의 직역(back)을 보여 준다. */}
    {ai && <p className={styles.edit_popup_ref}><span className={styles.muted}>AI 재번역 (번역문만 보고 직역 · 검토용)</span><br />{back_ok(row)
      ? <>{row.back!.ko}{row.back!.uncertain && <><br /><span className={styles.muted}>확인 필요{row.back!.note ? ` · ${row.back!.note}` : ''}</span></>}</>
      : <span className={styles.muted}>아직 없음 · 받는 중이거나 받지 못함</span>}</p>}
    </div>
    {row.status === 'edited' && original && <p className={styles.edit_popup_ref}><span className={styles.muted}>자동 생성 문구</span><br />{original.text || <span className={styles.muted}>미입력</span>}</p>}
    {/* 카드 i 설명에서 옮김: 비교 근거(등록 원문·확인값), 모의 번역 원문, 검토 사유 */}
    {references.length > 0 && <details className={styles.edit_popup_more}><summary>비교 근거 {references.length}건</summary>
      <ul>{references.map((ref, i) => <li key={i}><span className={styles.muted}>{ref.label}</span> {ref.text} <span className={styles.muted}>({ref.note})</span></li>)}</ul>
    </details>}
    {row.mock_translation && <p className={styles.warn}>모의 번역 · 등록 원문: {row.mock_translation.source_text} · {row.mock_translation.source_field}</p>}
    {popup_reason(row.reason) && <p className={styles.muted}>{popup_reason(row.reason)}</p>}
    <div className={styles.edit_popup_actions}>
      {can_restore && <button type="button" className={styles.btn_small} onClick={on_restore}>자동 생성 문구로 복원</button>}
      <button type="button" className={styles.btn_small} onClick={on_close}>취소</button>
      <button type="button" className={styles.btn_fill} onClick={on_apply}>적용</button>
    </div>
  </div>;
}

// 항목명(굵은 글씨). 2026-12-13(담당자 결정): 항목명을 눌러 법령 조항 요약을 띄우던 팝업을 없앴다. 법령에 따라 확인할 일은 [확인] 표시로 이미 띄우므로,
// 항목명에는 마우스 오버·초점 때 한국어 뜻(번역)만 보인다. 툴팁(role=tooltip)은 인쇄·PDF 복사본에서 제거된다.
function Heading({ title, colon = true, hint }: { title: string; colon?: boolean; hint?: string }) {
  const text = colon ? `${title}:` : title;
  return hint ? <span className={styles.hint}><strong>{text}</strong><span role="tooltip" lang="ko" className={styles.tip}>{hint}</span></span> : <strong>{text}</strong>;
}

// 줄 옆 확인 표시: 남은 필수 확인 수(묶음은 하나로 셈). 모두 확인하면 [확인됨].
function CheckBadge({ checks, state, active, on_open }: { checks: OutputCheck[]; state: SheetChecks['state']; active: boolean; on_open: (event: MouseEvent<HTMLElement>) => void }) {
  // 2026-12-11: 왼쪽 "출력 전 확인" 상자를 없애 선택 확인("해당 없음" 등)도 여기 붙는다. 체크하지 않은 선택 확인만 남으면 "확인됨"이 아니라 "선택 n".
  // 2026-12-13(PR #59 리뷰 ③): 남은 필수 확인은 output_checks_left로 센다 — SG LOT 생략 확인처럼 차단 사유를 다른 곳에서 내는 확인도 체크 전에는 [확인 n].
  const left = output_checks_left(checks, state), optional = checks.filter(c => !c.required && !c.quiet && state?.[c.id] !== true).length;   // 2026-12-12: quiet(SG 패널 빼기)는 하지 않아도 끝난 상태라 세지 않는다
  return <button type="button" lang="ko" data-check-trigger="" className={`${styles.check_badge} ${left ? styles.check_badge_todo : optional ? styles.check_badge_optional : styles.check_badge_done}`}
    aria-haspopup="dialog" aria-expanded={active} title={checks.map(c => c.title).filter((t, i, a) => a.indexOf(t) === i).join(' · ')} onClick={on_open}>{left ? `확인 ${left}` : optional ? `선택 ${optional}` : '확인됨'}</button>;
}
// 2026-12-12(담당자 요청): 근거 조각마다 공식 원문(확인한 조항 위치) 링크, 새 탭으로 연다.
// 2026-12-12(담당자 요청): 근거를 처음부터 늘어놓지 않고
// 항목 제목 옆 [출처↗]를 누르면 출처 목록이 펼쳐지고, 목록의 링크는 공식 원문(확인한 조항 위치)을 새 탭으로 연다(basis_links.ts).
// 라벨(체크 상자) 안에 있어 버튼 기본 동작을 막아 체크가 바뀌지 않게 한다.
function Basis({ text }: { text: string }) {
  const [open, set_open] = useState(false);
  return <span className={styles.basis_wrap}>
    <button type="button" className={styles.basis_btn} aria-expanded={open} aria-label={`출처 ${open ? '닫기' : '보기'}`}
      onClick={event => { event.preventDefault(); event.stopPropagation(); set_open(v => !v); }}>출처↗</button>
    {open && <span className={styles.basis_menu} role="list">{basis_links(text).map((b, i) => b.href
      ? <a key={i} role="listitem" href={b.href} target="_blank" rel="noopener noreferrer" title="공식 원문 열기(새 탭)">{b.text}</a>
      : <span key={i} role="listitem">{b.text}</span>)}</span>}
  </span>;
}
// 2026-12-12(담당자 요청):
// 예시·추가 설명(note)은 접어 두고, 설명 마지막 줄 끝 [+]를 누르면 아래에 펼친다(다시 누르면 [−]로 접힘). 체크 상자 라벨 안이라 눌러도 체크는 바뀌지 않는다.
// 12/14 30차(채채: '검토용'에 마우스를 1초 올려야 이유가 보임 → 눌러서 바로 보기). 이유 목록을 작은 창으로, 바깥 클릭·Esc로 닫힘
// 12/14 37차(채채: 창이 다른 상자 뒤로 숨음): 미리보기 카드가 스크롤 상자라 창이 카드 밖으로 못 나가 잘렸음 → 단추 자리를 재서 화면 기준(fixed)으로 띄우고, 스크롤하면 닫는다.
function ReviewTag({ reasons }: { reasons: string[] }) {
  // 12/14 38차 (PR #76 검토): 240px 어림값 대신 열린 창의 실제 높이로 위·아래를 정하고, 양쪽 다 모자라면 넓은 쪽에 맞춰 창 안에서 스크롤.
  const [open, set_open] = useState<{ top: number; bottom: number; right: number } | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  const pop_ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const pop = pop_ref.current;
    if (!open || !pop) return;
    const gap = 6, edge = 8;
    const below = window.innerHeight - open.bottom - gap - edge;
    const above = open.top - gap - edge;
    const height = pop.scrollHeight;
    const up = height > below && (height <= above || above > below);
    pop.style.top = up ? 'auto' : `${open.bottom + gap}px`;
    pop.style.bottom = up ? `${window.innerHeight - open.top + gap}px` : 'auto';
    pop.style.maxHeight = `${Math.max(120, up ? above : below)}px`;
    pop.style.visibility = 'visible';
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const down = (event: globalThis.MouseEvent) => { if (!ref.current?.contains(event.target as Node)) set_open(null); };
    const key = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') set_open(null); };
    const scroll = (event: Event) => { const t = event.target; if (!(t instanceof Node) || !pop_ref.current?.contains(t)) set_open(null); };   // 창 안 스크롤은 닫지 않음
    const resize = () => set_open(null);   // 크기 변경 대상은 window(Node 아님) → 따로 닫기만
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', resize);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); window.removeEventListener('scroll', scroll, true); window.removeEventListener('resize', resize); };
  }, [open]);
  const toggle = (event: MouseEvent<HTMLButtonElement>) => {
    if (open) { set_open(null); return; }
    const r = event.currentTarget.getBoundingClientRect();
    set_open({ top: r.top, bottom: r.bottom, right: Math.min(Math.max(8, window.innerWidth - r.right), Math.max(8, window.innerWidth - 8 - Math.min(340, window.innerWidth - 16))) });   // 창(최대 340px)이 화면 왼쪽 밖으로 나가지 않게
  };
  return <span ref={ref} className={styles.review_tag_wrap}>
    <button type="button" className={styles.sheet_review_tag} lang="ko" aria-expanded={Boolean(open)} aria-label="검토용 표시 이유 보기" onClick={toggle}>검토용</button>
    {open && <span ref={pop_ref} role="dialog" aria-label="검토용 표시 이유" lang="ko" className={styles.review_tag_pop} style={{ position: 'fixed', top: open.bottom + 6, bottom: 'auto', right: open.right, left: 'auto', maxWidth: 'min(340px, calc(100vw - 16px))', overflowY: 'auto', overscrollBehavior: 'contain', visibility: 'hidden' }}>
      <strong>검토용으로 표시된 이유</strong>
      {reasons.length ? <span className={styles.review_tag_list}>{reasons.map(r => <span key={r}>{r}</span>)}</span> : <span>국가별 기준 검증 전</span>}
    </span>}
  </span>;
}
function CheckDesc({ label, note }: { label: string; note?: string }) {
  const [open, set_open] = useState(false);
  const lines = label.split(' · ');
  return <>
    <span className={styles.check_popup_desc}>{lines.map((line, i) => <span key={i} className={styles.check_line}>{line}{note && i === lines.length - 1 && <> <button type="button" className={styles.note_toggle} aria-expanded={open} aria-label={open ? '예시·추가 설명 접기' : '예시·추가 설명 보기'}
      onClick={event => { event.preventDefault(); event.stopPropagation(); set_open(v => !v); }}>{open ? '−' : '+'}</button></>}</span>)}</span>
    {note && open && <span className={styles.check_basis}>{note.split(' · ').map((line, i) => <span key={i} className={styles.check_line}>{line}</span>)}</span>}
  </>;
}
function CheckPopup({ open, checks, state, on_pick, on_close, law }: { open: CheckOpen; checks: OutputCheck[]; state: SheetChecks['state']; on_pick: SheetChecks['on_pick']; on_close: () => void; law?: { basis: string; clauses: RowClause[] } }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const down = (event: globalThis.MouseEvent) => { const t = event.target as Element | null; if (!ref.current?.contains(t) && !t?.closest('[data-check-trigger]')) on_close(); };
    document.addEventListener('mousedown', down);
    return () => document.removeEventListener('mousedown', down);
  }, [on_close]);
  // 묶음(예: FR 기한 종류 DDM·DLC)은 제목·근거를 한 번만 보이고 하나만 고르는 라디오로 둔다.
  return <div ref={ref} role="dialog" aria-label="라벨 확인" tabIndex={-1} className={styles.check_popup} style={{ top: open.top, left: open.left }} lang="ko"
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); on_close(); } }}>
    {/* 2026-12-12: 제품명(제목) 줄 [확인] 맨 위 — 라벨 전체 필수 표시 사항 포괄 조항(SG Regulation 5·FR Article 9). 체크 항목 아님. */}
    {law && law.clauses.length > 0 && <div className={styles.check_popup_law}><span className={styles.check_popup_head}><strong>라벨 전체 필수 표시 사항</strong> <Basis text={law.basis} /></span>
      {law.clauses.map(c => <span key={c.ref} className={styles.check_basis}>{c.summary}</span>)}</div>}
    {checks.map((c, i) => <Fragment key={c.id}>
      {c.group && checks.findIndex(o => o.group === c.group) === i && <p className={styles.check_popup_group}><span className={styles.check_popup_head}><strong>{c.title}</strong> <Basis text={c.basis} /></span></p>}
      <label className={styles.check_popup_item}>
        <input type={c.group && c.group !== 'sg_nutrients' ? 'radio' : 'checkbox'} name={c.group ? `sheet_${c.group}` : undefined} checked={state?.[c.id] === true} onChange={event => on_pick(c.id, event.target.checked)} />
        <span>{!c.group && <span className={styles.check_popup_head}><strong>{c.title}</strong> <Basis text={c.basis} /></span>}<CheckDesc label={c.label} note={c.note} /></span>
      </label>
    </Fragment>)}
    <div className={styles.edit_popup_actions}><button type="button" className={styles.btn_small} onClick={on_close}>닫기</button></div>
  </div>;
}

// 2026-12-12(담당자 요청): 알레르기 줄 문구가 이미 "Contains:"·"May contain:"·"Contient"·"Peut contenir"로
// 시작하면 항목명("Allergens:"·"Allergènes :")을 붙이지 않는다(미리보기·PDF 같음 — PDF는 이 화면을 복사). 시설 문구처럼 그 말로 시작하지 않으면 항목명을 그대로 둔다.
export const self_titled = (row: { key: string; text: string }): boolean => row.key === 'allergens' && /^(contains|may contain|contient|peut contenir)\b/i.test(row.text.trim());
// 같은 날 담당자 요청: 항목명을 뺀 알레르기 줄은 줄마다 머리말("Contains:"·"May contain:" 등)을
// 다른 항목명처럼 굵은 글자로만 두고(밑줄·클릭 편집·툴팁 없음), 뒤의 알레르기 이름만 문구(밑줄·클릭 편집·한국어 뜻)로 그린다.
export function allergen_line_heads(text: string): { head: string | null; rest: string }[] {
  return text.split('\n').map(line => { const m = line.match(/^((?:contains|may contain|contient|peut contenir)\s*:)\s*(.*)$/i); return m ? { head: m[1], rest: m[2] } : { head: null, rest: line }; });
}
// 같은 날 담당자 요청: 항목명을 뺀 줄은 편집 창 제목도 라벨에 보이는 머리말("Contains"·"Contains / May contain")로.
export const shown_title = (row: { key: string; text: string; title: string }): string => self_titled(row) ? [...new Set(allergen_line_heads(row.text).map(l => l.head?.replace(/\s*:$/, '')).filter((h): h is string => Boolean(h)))].join(' / ') : row.title;
function AllergenLines({ row, editing, on_open, untranslated }: { row: DraftRow; editing: boolean; on_open?: (event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => void; untranslated: boolean }) {
  return <>{allergen_line_heads(row.text).map((l, i) => <Fragment key={i}>{i > 0 && '\n'}{l.head && <><strong>{l.head}</strong> </>}<Term row={{ ...row, text: l.rest, emphasis: undefined }} tip_id={`label_tip_${row.key}_${i}`} editing={editing} on_open={on_open} untranslated={untranslated} /></Fragment>)}</>;
}
/** 외박스 수량 네 줄이 모두 있으면 합쳐 보일 줄(개별 내용량·순중량)을 돌려준다. 개별포장(줄 없음)이면 null. */
export function outer_quantity_rows(rows: DraftRow[]): { unit: DraftRow; net: DraftRow } | null {
  const by = (k: string) => rows.find(r => r.key === k);
  const count = by('count'), unit = by('unit_quantity'), net = by('net_weight'), gross = by('gross');
  return count && unit && net && gross ? { unit, net } : null;
}
// 12/3 PM 결정: 영양성분 줄은 제품 관리 영양값으로 만든 영양표를 시트 안에 그린다(국가별 기준 검증 전 · 검토용). 문구(row.text)는 바꾸지 않는다.
export function LabelSheet({ rows, country_code, nutrition, edit, checks }: { rows: DraftRow[]; country_code?: 'fr' | 'sg'; nutrition?: Nutrition | null; edit?: SheetEdit; checks?: SheetChecks }) {
  const placeholder = country_code === 'fr' ? '[À vérifier]' : '[Confirmation required]';
  const wrap = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [open, set_open] = useState<Open | null>(null);
  // 2026-12-14(채주현, 25차): 문구 수정 창은 라벨 화면 왼쪽 칸 맨 위 자리(#label_edit_slot)에 연다. 자리가 없으면(다른 화면) 예전처럼 문구 아래에 띄운다.
  const [edit_slot, set_edit_slot] = useState<HTMLElement | null>(null);
  useEffect(() => { queueMicrotask(() => set_edit_slot(document.getElementById('label_edit_slot'))); }, []);
  const edit_portal = (node: React.ReactNode) => edit_slot ? createPortal(node, edit_slot) : node;
  // 열 때 왼쪽 수정 창이 화면에 보이도록만 옮긴다(따라다니며 아래 입력칸을 가리지 않음).
  const open_key = open?.key;
  // 12/14 31차(채채): 수정 창으로 자동 스크롤했으면 창을 닫을 때(적용·취소) 원래 위치로 되돌린다. 처음 열 때 위치만 기억(다른 줄로 바꿔 열어도 유지).
  const scroll_back = useRef<{ el: HTMLElement | null; top: number }[] | null>(null);
  useEffect(() => {
    if (!open_key || !edit_slot) return;
    if (!scroll_back.current) {
      const box = edit_slot.getBoundingClientRect();
      const spots: { el: HTMLElement | null; top: number }[] = [];
      let hidden = box.top < 0 || box.bottom > window.innerHeight;
      for (let el = edit_slot.parentElement; el; el = el.parentElement) {
        const oy = getComputedStyle(el).overflowY;
        if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight) {
          const r = el.getBoundingClientRect();
          if (box.top < r.top || box.bottom > r.bottom) hidden = true;
          spots.push({ el, top: el.scrollTop });
        }
      }
      spots.push({ el: null, top: window.scrollY });
      if (hidden) scroll_back.current = spots;
    }
    edit_slot.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [open_key, edit_slot]);
  const [check, set_check] = useState<CheckOpen | null>(null);
  const check_opener = useRef<HTMLElement | null>(null);
  const name = rows.find(row => row.key === 'product_name');
  // 12/3 PM: 수입자와 책임사업자가 같은 사업자면 라벨에 한 줄로 합쳐 보여 준다(화면 표시만, 초안·출력 데이터는 두 줄 그대로).
  const importer = rows.find(row => row.key === 'importer');
  const operator = rows.find(row => row.key === 'operator');
  const merged = local_rows_merged(importer, operator);   // 2026-12-11: 둘 다 비어 있어도 한 줄(자리표시 하나)
  // 2026-12-13(담당자 결정): 외박스는 물류·수출용이라 수량 네 줄(입수량·개별 내용량·순중량·총중량)이 두 나라 모두 법정 항목이 아니다
  //  (EU 1169/2011 제8조 제7항 둘째 문단 — 외박스는 제품명·기한·보관 조건·책임 사업자 / 부속서 IX 제3항은 박스째 소비자 판매일 때만, SG 식품규정에 물류 박스 조항 없음).
  //  CI/PL과 같은 물류 표기로 두 줄에 합쳐 보인다: "Contents: 24 × 220 g", "G.W. 6.7 kg / N.W. 5.28 kg". "packs"는 컵 제품에 틀려서 쓰지 않는다.
  //  화면 표시만 합친다(초안·저장·엑셀 데이터는 네 줄 그대로, PDF는 이 화면을 복사).
  const outer_qty = outer_quantity_rows(rows);
  // 2026-12-13(담당자 결정): FR은 알레르기를 별도 줄 없이 원재료 칸 안에 쓴다. 직접 함유는 원재료 이름을 굵게·밑줄로 강조하고(emphasis),
  //  알레르기 줄에 남는 혼입 가능 문구(Peut contenir)는 원재료 문구 바로 뒤에 이어 붙인다(화면 표시만, 데이터는 두 줄 그대로). SG는 예전처럼 별도 알레르기 줄.
  const ingredients_row = country_code === 'fr' ? rows.find(row => row.key === 'ingredients') : undefined;
  const allergens_row = rows.find(row => row.key === 'allergens');
  // 2026-12-13(담당자 결정): 알레르기는 원재료 줄 안 굵게·밑줄로 밝히므로, 비어 있는 알레르기 줄은 원재료 문단 끝에 자리표시([À vérifier])로 붙이지 않는다.
  //  교차오염 문구가 있을 때만 붙인다. 교차오염 미확인 등은 라벨 검토 결과의 "알레르기 확인 필요"가 그대로 저장을 막는다.
  const allergen_tail = ingredients_row && allergens_row?.text.trim() ? allergens_row : null;
  // 팝업 위치: 누른 문구 바로 아래, 시트 안쪽 기준. 시트 너비를 넘지 않게 왼쪽 위치를 맞춘다.
  const opener_for = (row: DraftRow) => edit?.editable.has(row.key) ? (event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => {
    const target = event.currentTarget, box = wrap.current;
    if (!box) return;
    const r = target.getBoundingClientRect(), w = box.getBoundingClientRect();
    const width = Math.min(360, w.width);
    opener.current = target;
    set_check(null);
    set_open({ key: row.key, text: row.text, top: r.bottom - w.top + 6, left: Math.max(0, Math.min(r.left - w.left, w.width - width)) });
  } : undefined;
  const close = () => {
    set_open(null); opener.current?.focus({ preventScroll: true });
    const back = scroll_back.current; scroll_back.current = null;
    if (back) for (const spot of back) (spot.el ?? window).scrollTo({ top: spot.top, behavior: 'smooth' });
  };
  // 확인 팝업: 누른 [확인] 표시 바로 아래. 같은 표시를 다시 누르면 닫는다.
  const close_check = () => { set_check(null); check_opener.current?.focus({ preventScroll: true }); };
  const open_check = (key: string) => (event: MouseEvent<HTMLElement>) => {
    const target = event.currentTarget, box = wrap.current;
    if (!box) return;
    if (check?.key === key) { close_check(); return; }
    const r = target.getBoundingClientRect(), w = box.getBoundingClientRect();
    const width = Math.min(420, w.width);
    check_opener.current = target;
    set_open(null);
    set_check({ key, top: r.bottom - w.top + 6, left: Math.max(0, Math.min(r.left - w.left, w.width - width)) });
  };
  const badge = (key: string) => checks?.rows[key]?.length ? <CheckBadge key={key} checks={checks.rows[key]} state={checks.state} active={check?.key === key} on_open={open_check(key)} /> : null;
  // 12/14 35차(채채: 확인 표시가 글 끝마다 붙어 들쭉날쭉): 줄 글은 왼쪽, 확인 표시는 줄 오른쪽 끝에 모아 세운다. 인쇄·PDF 복사본은 lang=ko라 통째로 빠진다.
  const badges = (...keys: string[]) => keys.some(k => checks?.rows[k]?.length) ? <span className={styles.line_badges} lang="ko">{keys.map(badge)}</span> : null;
  const heading = (title: string, colon = true, hint?: string) => <Heading title={title} colon={colon} hint={hint} />;
  const open_row = open ? rows.find(row => row.key === open.key) : undefined;
  // 12/7: 번역 전 주의 문구(사용자가 쓴 원문)는 정상 번역문처럼 보이지 않게 보류 색으로 보인다(원문은 그대로 유지).
  const view = (row: DraftRow) => row.text
    ? self_titled(row) ? <AllergenLines row={row} editing={open?.key === row.key} on_open={opener_for(row)} untranslated={row_untranslated(row, country_code)} /> : (row_parts(row) ? <PartsText row={row} editing={open?.key === row.key} on_open={opener_for(row)} untranslated={row_untranslated(row, country_code)} /> : <Term row={row} editing={open?.key === row.key} on_open={opener_for(row)} untranslated={row_untranslated(row, country_code)} />)
    : <Pending text={placeholder} editing={open?.key === row.key} on_open={opener_for(row)} />;
  // 2026-12-11(최유진): 미리보기 오른쪽 끝 툴팁(원재료 "국산" 등)이 화면 밖으로 넘치지 않게, 마우스·초점이 들어온 곳의 툴팁을 왼쪽으로 당긴다(fit_tip.ts).
  const fit = (event: { target: EventTarget | null }) => { if (wrap.current) fit_tip_at(event.target, wrap.current); };
  return <div ref={wrap} className={styles.sheet_wrap} onMouseOver={fit} onFocus={fit}>
    <div className={styles.sheet} data-label-sheet="" lang={country_code === 'fr' ? 'fr' : 'en'}>
      {name && <p className={styles.sheet_name}><span className={styles.line_text}>{view(name)}</span>{badges('product_name')}</p>}
      {/* 12/3 박진혁: 표시 의무가 확인되지 않은 선택 문구(주의 문구)는 비어 있으면 미리보기에서 줄을 숨긴다. 입력은 왼쪽 "주의 문구 (선택)".
        초안 줄(보류 상태)과 출력 보류 조건은 그대로이고, 엑셀에는 지금처럼 줄이 남는다. */}
    {storage_after_date(rows, country_code).filter(row => row.key !== 'product_name' && !(merged && row.key === 'operator') && !(outer_qty && (row.key === 'unit_quantity' || row.key === 'net_weight')) && !(optional_row_keys.includes(row.key) && !row.text.trim()) && !(row.key === 'allergens' && (Boolean(ingredients_row) || (row.status === 'candidate' && !row.text.trim())))).map(row => row.key === 'nutrition' && nutrition && !row.text ? <div key={row.key} className={styles.sheet_nutrition} data-label-part="nutrition">
        <p><span className={styles.line_text}>{heading(nutrition.title, false, nutrition_title_tip)} {!nutrition.column && <span className={styles.sheet_basis}>{nutrition.basis}</span>}{!nutrition.display_ready && <> <ReviewTag reasons={nutrition.reasons} /></>}</span>{badges('nutrition')}</p>
        <table>{nutrition.column && <thead><tr><td /><th scope="col">{nutrition.column}</th></tr></thead>}<tbody>{nutrition.rows.map(n => <tr key={n.key}><th scope="row" className={n.sub ? styles.nut_sub : undefined}><span className={styles.hint}>{n.name}<span role="tooltip" lang="ko" className={styles.tip}>{nutrition_name_tip(n.ko)}</span></span></th><td>{n.value ?? <span data-label-pending="">{placeholder}</span>}</td></tr>)}</tbody></table>
      </div> : outer_qty && row.key === 'count' ? <p key="outer_contents" className={styles.sheet_line}>
        <span className={styles.line_text}>{heading(country_code === 'fr' ? 'Contenu' : 'Contents', true, heading_tip(row.label_ko, outer_qty.unit.label_ko))} {view(row)} × {view(outer_qty.unit)}</span>{badges('count', 'unit_quantity')}
      </p> : outer_qty && row.key === 'gross' ? <p key="outer_weights" className={styles.sheet_line}>
        <span className={styles.line_text}>{heading('G.W.', false, heading_tip(row.label_ko))} {view(row)} / {heading('N.W.', false, heading_tip(outer_qty.net.label_ko))} {view(outer_qty.net)}</span>{badges('gross', 'net_weight')}
      </p> : <p key={row.key} className={styles.sheet_line}>
        <span className={styles.line_text}>{self_titled(row) ? null : <>{merged && row.key === 'importer' && operator ? heading(`${row.title} / ${operator.title}`, true, heading_tip(row.label_ko, operator.label_ko)) : heading(row.title, true, heading_tip(row.label_ko))} </>}
        {row.key === 'net_weight' || row.key === 'expiry_date' ? <span data-label-value={row.key}>{view(row)}</span> : view(row)}
        {row.key === 'ingredients' && allergen_tail && <> {view(allergen_tail)}</>}</span>{badges(row.key, ...(row.key === 'ingredients' && allergen_tail ? ['allergens'] : []))}
      </p>)}
    </div>
    {check && checks?.rows[check.key] && <CheckPopup open={check} checks={checks.rows[check.key]} state={checks.state} on_pick={checks.on_pick} on_close={close_check}
      law={check.key === 'product_name' && country_code ? { basis: sheet_clause_basis[country_code], clauses: sheet_clauses(country_code) } : undefined} />}
    {open && open_row && edit && edit_portal(<EditPopup docked={Boolean(edit_slot)} row={open_row} original={edit.originals?.[open_row.key]} references={edit.references?.[open_row.key] ?? []} open={open} lang={country_code === 'fr' ? 'fr' : 'en'}
      on_text={text => set_open({ ...open, text })}
      on_apply={() => { if (open.text !== open_row.text) edit.on_apply(open_row.key, open.text); close(); }}
      on_restore={() => { edit.on_restore(open_row.key); close(); }}
      on_close={close} />)}
  </div>;
}
