'use client';
// 12/3 화면 개편: 필수 문구 목록. 기존 "초안 직접 편집"과 "외국어 문구별 한국어 뜻 · 등록 원문 비교"를 한 목록으로 합쳤다.
// 수정 처리(edit_draft)는 label_workspace가 그대로 맡는다.
import { useState } from 'react';
import type { DraftRow } from '../services/label_generator';
import type { SourceReference } from '../services/source_reference';
import { status_name } from '../services/label_export';
import styles from '../../../app/labels/labels.module.css';

// 상태 이름은 엑셀 내보내기와 같게 status_name 하나로 정한다.
const badge_classes: Record<string, string> = { '직접 수정': styles.badge_edited, '번역 필요': styles.badge_translate, '확인 필요': styles.badge_pending, '모의 번역': styles.badge_mock, '자동 생성': styles.badge_auto, 'AI 번역': styles.badge_auto };
function row_badge(row: DraftRow): [string, string] {
  const name = status_name(row);
  return [name, badge_classes[name]];
}

// originals: 줄별 자동 생성 원본 문구. 직접 고친 줄의 i 설명에 원본을 보여 준다(12/3 PM, 별도 비교 카드 대신).
export function PhraseList({ rows, originals, references, on_edit }: { rows: DraftRow[]; originals?: Record<string, string>; references: Record<string, SourceReference[]>; on_edit: (key: string, text: string) => void }) {
  const [open, set_open] = useState<string | null>(null);
  return <ol className={styles.phrase_list}>
    {rows.map((row, index) => {
      const [badge, badge_class] = row_badge(row);
      const info_id = `phrase_info_${row.key}`;
      const input_id = `phrase_input_${row.key}`;
      const is_open = open === row.key;
      return <li key={row.key}>
        <div className={styles.phrase_head}>
          <button type="button" className={styles.info_btn} aria-expanded={is_open} aria-controls={is_open ? info_id : undefined} aria-label={`${row.label_ko} 설명 보기`} onClick={() => set_open(is_open ? null : row.key)}>i</button>
          <label htmlFor={input_id} className={styles.phrase_title}>{index + 1}. {row.title}<span className={styles.phrase_ko}>{row.label_ko}</span></label>
          <span className={`${styles.badge} ${badge_class}`}>{badge}</span>
        </div>
        {is_open && <div id={info_id} className={styles.phrase_info}>
          <p>{row.reason}</p>
          {originals && Object.hasOwn(originals, row.key) && originals[row.key] !== row.text && <p className={styles.warn}>자동 생성 원본: {originals[row.key] || '미입력'}</p>}
          <p>한국어 뜻: {row.meaning ?? (row.text ? '확인 필요' : '미입력')}</p>
          {row.mock_translation && <p className={styles.warn}>모의 번역 · 등록 원문: {row.mock_translation.source_text} · {row.mock_translation.source_field}</p>}
          {(references[row.key] ?? []).map((ref, i) => <p key={i} className={styles.muted}>비교 근거 · {ref.label}: {ref.text} ({ref.note})</p>)}
        </div>}
        <textarea id={input_id} className={styles.phrase_input} value={row.text} placeholder="미입력" onChange={event => on_edit(row.key, event.target.value)} />
      </li>;
    })}
  </ol>;
}
