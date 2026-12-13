"use client";
// 2026-12-13 최유진(담당자 결정, feature_spec §124): 라벨 근거 자료 변경 알림의 상세. HOME 알림은 짧은 한 줄이고, 자세한 내용은 여기서 본다.
// 처리 안 된 알림이 있을 때만 수출국 화면 위에 한 줄로 보이고, 펼치면 알림마다 다음을 보인다:
//  AI 정리(바뀐 내용·혜윰 제품 해당 여부와 이유·시행일·영향 받는 [확인] 줄과 고치는 안) — AI가 정리한 것이라 원문 발췌와 대조해 확인하라고 표시한다.
//  원문 발췌(자동 확인이 공식 원문에서 직접 뽑은 이전·이후 본문)와 출처 링크(자동 확인 기록의 주소).
//  [확인 완료] — 알림을 읽고 확인했다는 기록만 남긴다(처리한 사람·시각). 라벨 규칙은 바꾸지 않는다(규칙 반영은 사람이 하고, [반영] 버튼은 다음 단계).
// 로그인 전·팀원 아님·DB 연결 전(표 없음)·읽기 실패면 아무것도 보이지 않는다(라벨 작업을 막지 않음).
import { useEffect, useState } from 'react';
import type { LawNoticeDetail, LawNoticeDetailList } from '../server/law_watch_store';
import type { ChangeExcerpt } from '../services/law_change_review';
import styles from '../../../app/labels/labels.module.css';

const applies_label = { yes: '혜윰 제품 해당', no: '혜윰 제품 해당 없음', unclear: '해당 여부 확인 필요' } as const;
const day = (iso: string) => iso.slice(0, 10);

function Excerpt({ e }: { e: ChangeExcerpt }) {
  const side = (text: string, tag: string) => <div className={styles.law_side}><span className={styles.law_side_tag}>{tag}</span>{text ? <q>{e.cut_start ? '… ' : ''}{text}{e.cut_end ? ' …' : ''}</q> : <span className={styles.muted}>(없음)</span>}</div>;
  return <li><strong>{e.name}</strong>{side(e.before, '이전')}{side(e.after, '이후')}</li>;
}

function NoticeItem({ n, on_resolved }: { n: LawNoticeDetail; on_resolved: (id: string) => void }) {
  const [busy, set_busy] = useState(false), [err, set_err] = useState('');
  const ai = n.review?.ai ?? null, excerpts = n.review?.excerpts ?? [];
  const resolve = async () => {
    set_busy(true); set_err('');
    try {
      const res = await fetch('/api/labels/law_notices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: n.id }) });
      if (res.ok || res.status === 409) on_resolved(n.id);
      else set_err(res.status === 401 ? '로그인 후 다시 시도' : res.status === 403 ? '혜윰 팀원 계정만 처리 가능' : '저장 실패 · 잠시 뒤 다시 시도');
    } catch { set_err('저장 실패 · 잠시 뒤 다시 시도'); } finally { set_busy(false); }
  };
  return <details className={styles.law_item}>
    <summary><strong>{n.title}</strong> · {day(n.detected_at)}{ai && <> · <span className={`${styles.badge} ${ai.applies === 'no' ? styles.badge_muted : styles.badge_pending}`}>{applies_label[ai.applies]}</span></>}</summary>
    <p className={styles.muted}>자동 확인: {n.message}</p>
    {ai ? <section className={styles.law_ai} aria-label="AI 정리">
      <p className={styles.law_ai_note}>AI 정리 · 아래 원문 발췌와 출처 원문으로 대조해 확인</p>
      <p>{ai.summary_ko}</p>
      <p><strong>{applies_label[ai.applies]}</strong> · {ai.applies_reason_ko}</p>
      <p>시행일: {ai.effective_date ? <>{ai.effective_date} (<q>{ai.effective_quote}</q>)</> : '원문 발췌에 적힌 날짜 없음'}</p>
      {ai.changes.length > 0 && <ul className={styles.law_list}>{ai.changes.map((c, i) => <li key={i}>
        <strong>{c.name}</strong>{!c.quote_ok && <span className={styles.warn}> · 인용 확인 실패(원문 발췌로 직접 확인)</span>} — {c.meaning_ko}
        {c.quote_ok && <><div className={styles.law_side}><span className={styles.law_side_tag}>이전</span>{c.before_quote ? <q>{c.before_quote}</q> : <span className={styles.muted}>(없음)</span>}</div>
          <div className={styles.law_side}><span className={styles.law_side_tag}>이후</span>{c.after_quote ? <q>{c.after_quote}</q> : <span className={styles.muted}>(없음)</span>}</div></>}
      </li>)}</ul>}
      <p><strong>영향 받는 [확인] 줄</strong>{ai.affected.length ? '' : ': 없음'}</p>
      {ai.affected.length > 0 && <ul className={styles.law_list}>{ai.affected.map(a => <li key={a.id}><strong>{a.title}</strong> — {a.reason_ko}<br />고치는 안: {a.proposal_ko}</li>)}</ul>}
      {ai.other_impact_ko && <p>그 밖의 영향: {ai.other_impact_ko}</p>}
      {ai.problems.length > 0 && <ul className={styles.law_list}>{ai.problems.map((p, i) => <li key={i} className={styles.warn}>{p}</li>)}</ul>}
    </section> : n.review?.ai_error ? <p className={styles.warn}>{n.review.ai_error}</p> : null}
    {excerpts.length > 0 ? <details className={styles.law_raw}>
      <summary>원문 발췌 {excerpts.length}곳 (공식 원문에서 자동으로 뽑은 이전·이후 본문)</summary>
      <ul className={styles.law_list}>{excerpts.map(e => <Excerpt key={e.part} e={e} />)}</ul>
    </details> : <p className={styles.muted}>원문 발췌 없음 · 출처 원문을 직접 확인</p>}
    <div className={styles.law_actions}>
      {n.url && <a href={n.url} target="_blank" rel="noreferrer noopener">출처 원문 열기</a>}
      <button type="button" className={styles.btn_small} disabled={busy} onClick={() => void resolve()}>확인 완료</button>
      {err && <span role="alert" className={styles.warn}>{err}</span>}
    </div>
  </details>;
}

export function LawNoticePanel({ country }: { country: 'fr' | 'sg' }) {
  const [list, set_list] = useState<LawNoticeDetail[] | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/labels/law_notices?country=${country.toUpperCase()}`, { cache: 'no-store', signal: controller.signal })
      .then(r => r.ok ? r.json() as Promise<LawNoticeDetailList> : null)
      .then(d => set_list(d?.available ? d.notices : []))
      .catch(() => { if (!controller.signal.aborted) set_list([]); });
    return () => controller.abort();
  }, [country]);
  const open = (list ?? []).filter(n => !n.resolved_at);
  if (!open.length) return null;
  return <details className={styles.law_panel}>
    <summary><strong>근거 자료 변경 알림 {open.length}건</strong> · 바뀐 내용·영향 받는 [확인] 줄 보기 · 라벨 규칙은 자동으로 바뀌지 않음</summary>
    {open.map(n => <NoticeItem key={n.id} n={n} on_resolved={id => set_list(old => (old ?? []).map(x => x.id === id ? { ...x, resolved_at: new Date().toISOString() } : x))} />)}
  </details>;
}
