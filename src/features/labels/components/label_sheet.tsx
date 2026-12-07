'use client';
// 12/3 화면 개편: 오른쪽 라벨 미리보기 시트. 점선 밑줄 문구에 마우스를 올리면(약 400ms 뒤) 또는 키보드 초점을 주면 한국어 뜻이 보인다.
// 한국어 뜻은 초안 줄 단위 값(row.meaning)이다.
// 12/3 박진혁: 미리보기 직접 수정. 수정 가능한 문구를 누르면 툴팁을 바로 닫고 작은 편집 팝업을 띄운다.
// 팝업은 시트 위에 겹쳐 띄워(absolute) 라벨 배치·크기를 바꾸지 않는다. 적용·복원은 workspace의 기존 편집 처리(edit_draft·restore_row)로 넘긴다.
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import type { DraftRow } from '../services/label_generator';
import type { review_nutrition_label } from '../services/nutrition_label';
import type { SourceReference } from '../services/source_reference';
import { optional_row_keys } from '../services/review_display';
import { text_segments } from '../services/text_segments';
import { clauses_for_rows, type RowClause } from '../services/label_clauses';
import { note_untranslated } from '../services/precaution_note';
import styles from '../../../app/labels/labels.module.css';

type Nutrition = ReturnType<typeof review_nutrition_label>;
// editable: 미리보기에서 고칠 수 있는 줄 키. originals: 자동 생성 원본 줄(복원·참고 한국어용).
// references: 줄별 비교 근거(제품 관리 등록 원문·확인값). 12/3 필수 문구 카드 제거 후 카드 i 설명의 내용(검토 사유·비교 근거·모의 번역 원문)을 팝업에서 보여 준다.
export type SheetEdit = { editable: Set<string>; originals?: Record<string, DraftRow>; references?: Record<string, SourceReference[]>; on_apply: (key: string, text: string) => void; on_restore: (key: string) => void };
type Open = { key: string; top: number; left: number; text: string };
// 12/4: 굵은 항목명 클릭 → 관련 법령 조항 팝업(조항 번호·한국어 요약만). 라벨 문구(값) 클릭의 원문·수정 팝업과 따로 동작한다.
type Law = { id: string; title: string; top: number; left: number; clauses: RowClause[] };

function tip_text(row: DraftRow): string {
  if (row.status === 'edited') return '직접 수정한 문구 · 한국어 뜻 확인 필요';
  // AI 번역 줄: 한국어 원문과 AI 역번역을 구분해서 보여 준다.
  if (row.ai) return [row.ai.source_lang === 'ko' ? `한국어 원문: ${row.ai.source_text}` : `영문 원문: ${row.ai.source_text}`, `AI 역번역: ${row.ai.back_ko || '없음'}`, row.ai.uncertain ? 'AI 번역 확인 필요' : 'AI 번역 · 법령 적합성 미확인'].join('\n');
  return row.meaning ?? '한국어 뜻 확인 필요';
}
function Term({ row, editing, on_open }: { row: DraftRow; editing: boolean; on_open?: (event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => void }) {
  const tip_id = `label_tip_${row.key}`;
  const key_down = (event: KeyboardEvent<HTMLElement>) => { if (on_open && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); on_open(event); } };
  return <span className={`${styles.term} ${on_open ? styles.term_editable : ''}`} tabIndex={0} aria-describedby={editing ? undefined : tip_id}
    data-editing={editing || undefined} role={on_open ? 'button' : undefined} aria-haspopup={on_open ? 'dialog' : undefined} aria-expanded={on_open ? editing : undefined}
    onClick={on_open} onKeyDown={on_open ? key_down : undefined}>
    {text_segments(row.text, row.emphasis).map((seg, i) => seg.bold ? <strong key={i}>{seg.text}</strong> : <span key={i}>{seg.text}</span>)}
    {!editing && <span id={tip_id} role="tooltip" lang="ko" className={styles.tip}>{tip_text(row)}</span>}
  </span>;
}
// untranslated: 번역되지 않은 주의 문구 원문. 인쇄·PDF 복사본에서 "[번역 필요 · 미번역 원문]" 표시를 붙이는 데 쓰는 표식이다(label_export.print_label).
function Pending({ text, editing, on_open, untranslated = false }: { text: string; editing: boolean; on_open?: (event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => void; untranslated?: boolean }) {
  const mark = untranslated ? { 'data-label-untranslated': '' } : {};
  if (!on_open) return <span className={styles.sheet_pending} {...mark}>{text}</span>;
  return <span className={`${styles.sheet_pending} ${styles.term_editable}`} {...mark} role="button" tabIndex={0} aria-haspopup="dialog" aria-expanded={editing}
    onClick={on_open} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); on_open(event); } }}>{text}</span>;
}

// 편집 팝업: 참고 한국어(자동 생성 기준) · 현지어 문구 · 적용/취소 · 자동 생성 문구로 복원. Esc는 취소.
function EditPopup({ row, original, references, open, lang, on_text, on_apply, on_restore, on_close }: {
  row: DraftRow; original?: DraftRow; references: SourceReference[]; open: Open; lang: string; on_text: (text: string) => void; on_apply: () => void; on_restore: () => void; on_close: () => void;
}) {
  // 12/4: AI 번역 줄이면 한국어(또는 영문) 원문과 AI 역번역을 따로 보여 준다.
  const ai = (row.ai ?? original?.ai) || null;
  const ref_label = ai ? (row.key === 'precaution' && row.status === 'edited' ? (ai.source_lang === 'ko' ? '한국어 원문 (직접 입력)' : '원문 (직접 입력)') : ai.source_lang === 'ko' ? '한국어 원문 (제품 관리)' : '영문 원문 (제품 관리)') : original?.source_fill?.language === 'ko' ? '한국어 원문 (제품 관리)' : '자동 생성 문구의 한국어 뜻';
  const ref_text = ai ? ai.source_text : original?.meaning ?? null;
  const can_restore = Boolean(original && original.text.trim() && original.text !== row.text);
  return <div role="dialog" aria-label={`${row.label_ko} 문구 수정`} className={styles.edit_popup} style={{ top: open.top, left: open.left }}
    lang="ko" onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); on_close(); } }}>
    <p className={styles.edit_popup_title}><strong>{row.label_ko}</strong> <span className={styles.muted}>{row.title}</span></p>
    <p className={styles.edit_popup_ref}><span className={styles.muted}>{ref_label}</span><br />{ref_text ?? <span className={styles.muted}>확인 필요</span>}</p>
    {ai && <p className={styles.edit_popup_ref}><span className={styles.muted}>AI 역번역 ({ai.uncertain ? '확인 필요' : '법령 적합성 미확인'})</span><br />{ai.back_ko || <span className={styles.muted}>없음</span>}</p>}
    {row.status === 'edited' && original && <p className={styles.edit_popup_ref}><span className={styles.muted}>자동 생성 문구</span><br />{original.text || <span className={styles.muted}>미입력</span>}</p>}
    {/* 카드 i 설명에서 옮김: 비교 근거(등록 원문·확인값), 모의 번역 원문, 검토 사유 */}
    {references.length > 0 && <details className={styles.edit_popup_more}><summary>비교 근거 {references.length}건</summary>
      <ul>{references.map((ref, i) => <li key={i}><span className={styles.muted}>{ref.label}</span> {ref.text} <span className={styles.muted}>({ref.note})</span></li>)}</ul>
    </details>}
    {row.mock_translation && <p className={styles.warn}>모의 번역 · 등록 원문: {row.mock_translation.source_text} · {row.mock_translation.source_field}</p>}
    {row.key === 'manufacturer' && <p className={styles.muted}>제품 관리의 제조원 원본은 바뀌지 않아요. 라벨에 쓸 외국어 명칭은 공식 명칭을 확인해 직접 입력하세요(AI가 만들지 않음 · 입력해도 공식 명칭 확인·법령 검증 완료가 아님).</p>}
    <p className={styles.muted}>{row.reason}</p>
    <label className={styles.edit_popup_label}>라벨 문구 ({row.title})
      <textarea autoFocus className={styles.edit_popup_input} rows={3} value={open.text} lang={lang} onChange={event => on_text(event.target.value)} />
    </label>
    <div className={styles.edit_popup_actions}>
      {can_restore && <button type="button" className={styles.btn_small} onClick={on_restore}>자동 생성 문구로 복원</button>}
      <button type="button" className={styles.btn_small} onClick={on_close}>취소</button>
      <button type="button" className={styles.btn_fill} onClick={on_apply}>적용</button>
    </div>
  </div>;
}

// 항목명(굵은 글씨). 연결된 법령 조항이 있을 때만 눌러서 열 수 있고, 없으면 지금처럼 글자만 보인다(근거 없는 팝업·조항 생성 금지).
// 인쇄용 복사본에서는 label_export의 print_label이 data-law-trigger의 버튼 속성을 지운다.
function Heading({ id, title, colon = true, clauses, active, on_open }: { id: string; title: string; colon?: boolean; clauses: RowClause[]; active: boolean; on_open: (event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>, law: Omit<Law, 'top' | 'left'>) => void }) {
  const text = colon ? `${title}:` : title;
  if (!clauses.length) return <strong>{text}</strong>;
  const law = { id, title, clauses };
  return <strong className={styles.law_term} data-law-trigger="" role="button" tabIndex={0} aria-haspopup="dialog" aria-expanded={active}
    onClick={event => on_open(event, law)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); on_open(event, law); } }}>{text}</strong>;
}
function LawPopup({ law, on_close }: { law: Law; on_close: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  // 바깥을 누르면 닫는다(항목명을 다시 누르는 경우는 그 항목의 토글이 처리).
  useEffect(() => {
    const down = (event: globalThis.MouseEvent) => { const t = event.target as Element | null; if (!ref.current?.contains(t) && !t?.closest('[data-law-trigger]')) on_close(); };
    document.addEventListener('mousedown', down);
    return () => document.removeEventListener('mousedown', down);
  }, [on_close]);
  return <div ref={ref} role="dialog" aria-label={`${law.title} 관련 법령`} tabIndex={-1} className={styles.law_popup} style={{ top: law.top, left: law.left }} lang="ko"
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); on_close(); } }}>
    {law.clauses.map(c => <p key={c.ref}><strong>{c.ref}</strong> — {c.summary}</p>)}
  </div>;
}

// 12/3 PM 결정: 영양성분 줄은 제품 관리 영양값으로 만든 영양표를 시트 안에 그린다(국가별 기준 검증 전 · 검토용). 문구(row.text)는 바꾸지 않는다.
export function LabelSheet({ rows, country_code, nutrition, edit }: { rows: DraftRow[]; country_code?: 'fr' | 'sg'; nutrition?: Nutrition | null; edit?: SheetEdit }) {
  const placeholder = country_code === 'fr' ? '[À vérifier]' : '[Confirmation required]';
  const wrap = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [open, set_open] = useState<Open | null>(null);
  const [law, set_law] = useState<Law | null>(null);
  const law_opener = useRef<HTMLElement | null>(null);
  const name = rows.find(row => row.key === 'product_name');
  // 12/3 PM: 수입자와 책임사업자가 같은 사업자면 라벨에 한 줄로 합쳐 보여 준다(화면 표시만, 초안·출력 데이터는 두 줄 그대로).
  const importer = rows.find(row => row.key === 'importer');
  const operator = rows.find(row => row.key === 'operator');
  const merged = Boolean(importer && operator && importer.text.trim() && importer.text === operator.text);
  // 팝업 위치: 누른 문구 바로 아래, 시트 안쪽 기준. 시트 너비를 넘지 않게 왼쪽 위치를 맞춘다.
  const opener_for = (row: DraftRow) => edit?.editable.has(row.key) ? (event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => {
    const target = event.currentTarget, box = wrap.current;
    if (!box) return;
    const r = target.getBoundingClientRect(), w = box.getBoundingClientRect();
    const width = Math.min(360, w.width);
    opener.current = target;
    set_law(null);
    set_open({ key: row.key, text: row.text, top: r.bottom - w.top + 6, left: Math.max(0, Math.min(r.left - w.left, w.width - width)) });
  } : undefined;
  const close = () => { set_open(null); opener.current?.focus({ preventScroll: true }); };
  const close_law = () => { set_law(null); law_opener.current?.focus({ preventScroll: true }); };
  // 항목명 팝업: 누른 항목명 바로 아래. 같은 항목명을 다시 누르면 닫고, 라벨 문구 수정 팝업이 열려 있으면 먼저 닫는다.
  const open_law = (event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>, next: Omit<Law, 'top' | 'left'>) => {
    const target = event.currentTarget, box = wrap.current;
    if (!box) return;
    if (law?.id === next.id) { close_law(); return; }
    const r = target.getBoundingClientRect(), w = box.getBoundingClientRect();
    const width = Math.min(340, w.width);
    law_opener.current = target;
    set_open(null);
    set_law({ ...next, top: r.bottom - w.top + 6, left: Math.max(0, Math.min(r.left - w.left, w.width - width)) });
  };
  const heading = (id: string, title: string, keys: string[], colon = true) => <Heading id={id} title={title} colon={colon} clauses={country_code ? clauses_for_rows(country_code, keys) : []} active={law?.id === id} on_open={open_law} />;
  const open_row = open ? rows.find(row => row.key === open.key) : undefined;
  // 12/7: 번역 전 주의 문구(사용자가 쓴 원문)는 정상 번역문처럼 보이지 않게 보류 색으로 보인다(원문은 그대로 유지).
  const view = (row: DraftRow) => row.text
    ? (note_untranslated(row) ? <Pending text={row.text} editing={open?.key === row.key} on_open={opener_for(row)} untranslated /> : <Term row={row} editing={open?.key === row.key} on_open={opener_for(row)} />)
    : <Pending text={placeholder} editing={open?.key === row.key} on_open={opener_for(row)} />;
  return <div ref={wrap} className={styles.sheet_wrap}>
    <div className={styles.sheet} data-label-sheet="" lang={country_code === 'fr' ? 'fr' : 'en'}>
      {name && <p className={styles.sheet_name}>{view(name)}</p>}
      {/* 12/3 박진혁: 표시 의무가 확인되지 않은 선택 문구(주의 문구)는 비어 있으면 미리보기에서 줄을 숨긴다. 입력은 왼쪽 "주의 문구 (선택)".
        초안 줄(보류 상태)과 출력 보류 조건은 그대로이고, 엑셀에는 지금처럼 줄이 남는다. */}
    {rows.filter(row => row.key !== 'product_name' && !(merged && row.key === 'operator') && !(optional_row_keys.includes(row.key) && !row.text.trim())).map(row => row.key === 'nutrition' && nutrition && !row.text ? <div key={row.key} className={styles.sheet_nutrition} data-label-part="nutrition">
        <p>{heading('nutrition',nutrition.title,['nutrition'],false)} <span className={styles.sheet_basis}>{nutrition.basis}</span> <span className={styles.sheet_review_tag} lang="ko">검토용</span></p>
        <table><tbody>{nutrition.rows.map(n => <tr key={n.key}><th scope="row">{n.name}</th><td>{n.value ?? placeholder}</td></tr>)}</tbody></table>
      </div> : <p key={row.key} className={styles.sheet_line}>
        {merged && row.key === 'importer' && operator ? heading('importer+operator', `${row.title} / ${operator.title}`, ['importer', 'operator']) : heading(row.key, row.title, [row.key])} {view(row)}
      </p>)}
    </div>
    {law && <LawPopup law={law} on_close={close_law} />}
    {open && open_row && edit && <EditPopup row={open_row} original={edit.originals?.[open_row.key]} references={edit.references?.[open_row.key] ?? []} open={open} lang={country_code === 'fr' ? 'fr' : 'en'}
      on_text={text => set_open({ ...open, text })}
      on_apply={() => { if (open.text !== open_row.text) edit.on_apply(open_row.key, open.text); close(); }}
      on_restore={() => { edit.on_restore(open_row.key); close(); }}
      on_close={close} />}
  </div>;
}
