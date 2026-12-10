'use client';
// 12/3 박진혁: "검토 사항"(왼쪽 카드)과 "식품 규제 점검 결과"(아래 노란 상자)를 하나의 "라벨 검토 결과"로 합쳤다.
// 최유진 PM의 아래 노란 상자 자리·모양을 그대로 쓴다. 2차 의견 반영 후: ① 조치 필요(빨간 느낌표) ② "상세 검토 및 법령 근거" 접힘 하나.
// 분류는 services/review_display.ts의 label_review_result가 정한다. 화면 표시만 맡고 검토 로직·법령 근거는 바꾸지 않는다.
import { useEffect, useState } from 'react';
import type { MappedProduct } from '../adapters/product_api';
import { allergen_ko, duplicate_cross_groups, type AllergenSummary } from '../services/ai_translation';
import type { label_review_result } from '../services/review_display';
import { source_line, summary_text, law_check_enabled, type LawSourceRow } from '../services/law_view';
import { law_sources } from '../services/law_monitor';
import styles from '../../../app/labels/labels.module.css';

type Result = ReturnType<typeof label_review_result>;

// 12/10: 법령 최신성·변경 후보·공식 원문 링크(GET /api/labels/law_check, 로그인한 팀원만). 실제 공식 출처 읽기 전용 조회 결과이며 서버 메모리 저장소 기준이다(팀 DB·일 1회 스케줄러 미연결).
// 조회 성공·"변경 없음"은 승인이 아니다: 담당자 승인 기록이 저장되지 않아 이 화면은 "미승인"으로만 표시한다. 조회 실패는 "변경 없음"과 구분해 표시한다. 법령 개정 확정·적합성 판정이 아니다.
type LawView = { sources: LawSourceRow[]; candidates: { source_id: string; label: string; stage: string; links: { title: string; url: string }[] }[] };
function LawCheck({ country }: { country: 'fr' | 'sg' }) {
  const [view, set_view] = useState<{ country: string; data: LawView | null; problem: string | null } | null>(null);
  useEffect(() => {
    if (!law_check_enabled()) return;   // 12/10: 팀 협의 전에는 조회 호출을 하지 않는다
    let alive = true;
    fetch(`/api/labels/law_check?country=${country}`, { cache: 'no-store' })
      .then(async r => r.ok ? { data: await r.json() as LawView, problem: null } : { data: null, problem: r.status === 401 ? '로그인 필요' : r.status === 403 ? '팀원 권한 필요' : '조회 불가' })
      .catch(() => ({ data: null, problem: '조회 불가' }))
      .then(v => { if (alive) set_view({ country, ...v }); });
    return () => { alive = false; };
  }, [country]);
  if (!law_check_enabled()) return <details className={styles.checked_fold}>
    <summary>법령 최신성 <span className={styles.muted}>· 미확인 · 자동 조회 보류</span></summary>
    <div className={styles.detail_body}>
      <ul className={styles.check_sources}>{law_sources.filter(s => s.countries.includes(country)).map(s => <li key={s.id}>{s.label} · <a href={s.url} target="_blank" rel="noreferrer">공식 원문</a></li>)}</ul>
      <p className={styles.muted}>최신성은 공식 원문에서 직접 확인 · 승인 전 실제 부착용 출력 불가</p>
    </div>
  </details>;
  const current = view?.country === country ? view : null;
  const data = current?.data ?? null;
  return <details className={styles.checked_fold}>
    <summary>법령 최신성 <span className={styles.muted}>· {summary_text(data, !current, current?.problem ?? null)}</span></summary>
    <div className={styles.detail_body}>
      {current && !data && <p className={styles.warn}>{current.problem} · 공식 원문에서 직접 확인</p>}
      {data && <ul className={styles.check_sources}>{data.sources.map(s => { const line = source_line(s); return <li key={s.id}>
        <strong>{s.label}</strong> · <span className={line.level === 'warn' ? styles.warn : undefined}>{line.text}</span> · <a href={s.url} target="_blank" rel="noreferrer">공식 원문</a>
      </li>; })}</ul>}
      {data?.candidates.map(c => <p key={c.source_id} className={styles.warn}>변경 후보({c.stage}): {c.label}{c.links.map(l => <span key={l.url}> · <a href={l.url} target="_blank" rel="noreferrer">{l.title}</a></span>)}</p>)}
      <p className={styles.muted}>법령 개정 확정·적합성 판정 아님 · 승인 전 실제 부착용 출력 불가</p>
    </div>
  </details>;
}

// 12/4 박진혁: 알레르기·교차접촉 상세. 제품 관리 등록값 + AI 후보를 원재료 경로·근거·확인 상태와 함께 보여 준다(allergen_summary).
// 직접 함유와 교차접촉을 나누고, 원재료 미확인·AI 불확실·미등록은 '확인 필요'로 둔다. AI 미발견은 없음이 아니다. 국가 목록은 잠정 분류.
function AllergenReview({ summary, country }: { summary: AllergenSummary; country: 'fr' | 'sg' }) {
  const via = { registered: '제품 관리 등록', ai: 'AI 후보' } as const;
  const kind = { none: '해당 없음', facility: '같은 시설 사용', may_contain: '혼입 가능', unclear: '판단 불확실', registered: '등록 원문(분류 전)' } as const;
  return <div className={styles.detail}>
    <p><strong>직접 함유 후보</strong> ({country === 'fr' ? '프랑스' : '싱가포르'} 목록 잠정 분류)</p>
    {summary.direct.length ? <ul className={styles.check_sources}>{summary.direct.map(g => <li key={g.group}>
      <strong>{allergen_ko[g.group] ?? g.group}</strong>{!g.listed && <span className={styles.muted}> · 이 국가 지정 목록 밖</span>}
      {' — '}{g.sources.map(s => `${s.component} ${s.path} ${s.ingredient} (${via[s.via]}${s.confirmed ? '' : ' · 원재료 미확인'}${s.uncertain ? ' · 불확실' : ''})`).join(', ')}
    </li>)}</ul> : <p className={styles.warn}>후보 없음 · 없음 확정 불가</p>}
    <p><strong>교차접촉</strong></p>
    {summary.cross.length ? <ul className={styles.check_sources}>{summary.cross.map(c => <li key={c.ref}>{c.component}: {kind[c.kind]}{c.groups.length ? ` (${c.groups.map(g => allergen_ko[g] ?? g).join(', ')})` : ''} — 원문 &ldquo;{c.source}&rdquo;</li>)}</ul> : <p className={styles.muted}>등록 원문 없음</p>}
    {duplicate_cross_groups(summary).length>0&&<p className={styles.muted}><strong>참고</strong> · 직접 함유와 교차접촉에 같은 알레르기 중복: {duplicate_cross_groups(summary).map(g => allergen_ko[g] ?? g).join(', ')} · 제품 관리 원문 확인(자동 변경 없음)</p>}
    {summary.non_mandatory.length>0&&<><p><strong>참고</strong> (이 나라 의무 표시 대상 아님)</p><ul className={styles.check_sources}>{summary.non_mandatory.map(x=><li key={x} className={styles.muted}>{x}</li>)}</ul></>}
    <p className={styles.warn}>완전성 미확정 · 예외·농도·교차접촉 위험 및 현지 표시 조건 확인 필요 · 법령 적합성 미확인</p>
  </div>;
}

// 12/4 박진혁(최유진 PM 요청): 일반 규제 점검 항목(14개)·법령 조항 요약·포괄적 확인 권고·영역별 검토 사유를 기본 화면에서 뺐다.
// 내부 검토 로직·법령 데이터(result.checks·clauses·groups)는 그대로 있고 화면에만 안 보인다. 법령 요약은 라벨 항목명 팝업(label_clauses.ts)에서 본다.
// 기본 화면: ① 조치 필요(실제 조치 항목 수) ② 참고(일반 확인 권고·조건부 항목, 조치 아님) ③ 제품 관리 연동 대기(사용자 조치 아님) ④ 알레르기·교차접촉 상세(접힘, 간결).
// 경고가 보이지 않는 것은 문제 해결이나 법령 적합성 확인이 아니다: 조치 필요가 0이어도 법령 적합성 미확인·실제 부착용 출력 보류를 함께 적는다.
export function ReviewResult({ result, product, allergen, country }: { result: Result; product: MappedProduct; country: 'fr' | 'sg'; allergen: AllergenSummary }) {
  return <section className={styles.reg_box} aria-labelledby="label_review_title">
    <div className={styles.section_head}>
      <h2 id="label_review_title" className={styles.reg_title}>라벨 검토 결과</h2>
      <span className={styles.reg_meta}>법령 적합성 미확인 · 법령 최신성 미확인 · 실제 부착용 출력 보류</span>
    </div>

    <div className={styles.result_group}>
      <h3 className={styles.action_head}><span className={styles.alert_icon} aria-hidden="true">!</span>조치 필요 {result.action_count}건</h3>
      {result.action.length ? <ul className={styles.action_list}>{result.action.map(item => <li key={item.id}>
        <strong>{item.title}</strong>{item.lines.length > 0 && <span className={styles.action_lines}>: {item.lines.join(', ')}</span>}
        {item.link === 'products' && <> · <a href={`/products/${encodeURIComponent(product.source.code)}`}>제품 관리에서 수정</a></>}
      </li>)}</ul> : <p className={styles.muted}>확인된 필수 입력·자료 문제 없음 · 법령 적합성 미확인(법령 최신성 미확인 · 자동 검증 미완성)</p>}
      {result.notes.length > 0 && <ul className={styles.note_list}>{result.notes.map(item => <li key={item.id} className={styles.muted}><strong>참고</strong> · {item.title}{item.lines.length > 0 && <>: {item.lines.join(', ')}</>}</li>)}</ul>}
      {result.linkage.length > 0 && <ul className={styles.note_list}>{result.linkage.map(item => <li key={item.id} className={styles.muted}><strong>연동 대기</strong> · {item.title}{item.lines.length > 0 && <>: {item.lines.join(', ')}</>}</li>)}</ul>}
    </div>

    <LawCheck country={country} />

    <details className={styles.checked_fold}>
      <summary>알레르기·교차접촉 상세 <span className={styles.muted}>· AI 후보는 법적 확정 정보 아님</span></summary>
      <div className={styles.detail_body}>
        <AllergenReview summary={allergen} country={country} />
      </div>
    </details>
  </section>;
}
