'use client';
// 12/3 박진혁: "검토 사항"(왼쪽 카드)과 "식품 규제 점검 결과"(아래 노란 상자)를 하나의 "라벨 검토 결과"로 합쳤다.
// 최유진 PM의 아래 노란 상자 자리·모양을 그대로 쓴다. 2차 의견 반영 후: ① 조치 필요(빨간 느낌표) ② "상세 검토 및 법령 근거" 접힘 하나.
// 분류는 services/review_display.ts의 label_review_result가 정한다. 화면 표시만 맡고 검토 로직·법령 근거는 바꾸지 않는다.
import { useState } from 'react';
import type { MappedProduct } from '../adapters/product_api';
import { allergen_ko, duplicate_cross_groups, type AllergenSummary } from '../services/ai_translation';
import type { label_review_result } from '../services/review_display';
import { law_confirm_sources, law_confirm_valid_days, rules_baseline, local_date, type LawConfirm, type LawConfirmStatus } from '../services/law_confirm';
import styles from '../../../app/labels/labels.module.css';

type Result = ReturnType<typeof label_review_result>;

// 2026-12-10 최유진(3단계): 자동 법령 조회 화면을 "담당자 공식 원문 확인 기록"으로 바꿨다(law_confirm.ts).
// 담당자가 공식 원문을 열어 라벨 규칙 기준일 이후 개정·시행 예정 공지가 없음을 확인하고 이름을 남기면 30일 유효하다. 실제 부착용 PDF는 유효한 기록이 있어야 나온다.
// 기록은 법령 적합성 판정이 아니다. 자동 조회 코드(서비스·서버 라우트)는 4단계에서 삭제했다(feature_spec §77).
// 2026-12-10: where = 기록 위치(팀 공유 / 이 브라우저), note = DB 미적용·오류 안내, can_record = 로그인·기록 불러오기 완료 후에만 기록 가능.
export type LawConfirmView = { record: LawConfirm | null; status: LawConfirmStatus; on_confirm: (by: string) => void; can_record: boolean; where: string | null; note: string | null };
function LawConfirmPanel({ country, law }: { country: 'fr' | 'sg'; law: LawConfirmView }) {
  const [by, set_by] = useState('');
  const [checked, set_checked] = useState(false);
  const { record, status } = law;
  const state = status.fresh && record ? `${record.by} · ${local_date(record.at)} 확인 · ${status.expires}까지 유효` : status.blockers.join(' · ');
  return <details className={styles.checked_fold}>
    <summary>법령 확인 기록 <span className={status.fresh ? styles.muted : styles.warn}>· {state}</span></summary>
    <div className={styles.detail_body}>
      <p className={styles.muted}>라벨 규칙 기준일 {rules_baseline.date} · 아래 공식 원문에서 기준일 이후 개정·시행 예정 공지가 없는지 확인</p>
      <ul className={styles.check_sources}>{law_confirm_sources[country].map(s => <li key={s.label}>
        <a href={s.url} target="_blank" rel="noreferrer">{s.label}</a> · 기준 {s.baseline} · {s.how}
      </li>)}</ul>
      {law.note && <p className={styles.warn}>{law.note}</p>}
      <form className={styles.law_confirm_form} onSubmit={e => { e.preventDefault(); if (!by.trim() || !checked || !law.can_record) return; law.on_confirm(by); set_checked(false); }}>
        <label>확인 담당자<input className={styles.reviewer_input} value={by} placeholder="이름" onChange={e => set_by(e.target.value)} /></label>
        <label className={styles.check_line}><input type="checkbox" checked={checked} onChange={e => set_checked(e.target.checked)} />위 공식 원문에서 기준일 이후 개정·시행 예정 공지 없음 확인</label>
        <button type="submit" className={styles.btn_outline} disabled={!by.trim() || !checked || !law.can_record}>확인 기록</button>
      </form>
      <p className={styles.muted}>개정이 있으면 기록하지 말고 개발 담당에게 알림 · {law_confirm_valid_days}일마다 재확인 · {law.where ?? '로그인 후 기록'} · 법령 적합성 판정 아님</p>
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
// 2026-12-10(3단계): 머리 줄은 법령 확인 기록과 실제 부착용 출력 가능 여부를 그대로 보여 준다(actual_blockers: 측정·담당자 확인 전 단계에서 이미 막는 사유).
export function ReviewResult({ result, product, allergen, country, law, actual_blockers }: { result: Result; product: MappedProduct; country: 'fr' | 'sg'; allergen: AllergenSummary; law: LawConfirmView; actual_blockers: string[] }) {
  return <section className={styles.reg_box} aria-labelledby="label_review_title">
    <div className={styles.section_head}>
      <h2 id="label_review_title" className={styles.reg_title}>라벨 검토 결과</h2>
      <span className={styles.reg_meta}>법령 확인 기록 {law.status.fresh ? `유효(${law.status.expires}까지)` : '필요'} · PDF 출력 {actual_blockers.length ? `보류(${actual_blockers.length}건)` : '가능(출력 직전 실측·담당자 확인)'} · 법령 적합성 판정 아님</span>
    </div>

    <div className={styles.result_group}>
      <h3 className={styles.action_head}><span className={styles.alert_icon} aria-hidden="true">!</span>조치 필요 {result.action_count}건</h3>
      {result.action.length ? <ul className={styles.action_list}>{result.action.map(item => <li key={item.id}>
        <strong>{item.title}</strong>{(item.display ?? item.lines).length > 0 && <span className={styles.action_lines}>: {(item.display ?? item.lines).join(', ')}</span>}
        {item.link === 'products' && <> · <a href={`/products/${encodeURIComponent(product.source.code)}`}>제품 관리에서 수정</a></>}
      </li>)}</ul> : <p className={styles.muted}>확인된 필수 입력·자료 문제 없음 · 법령 적합성 판정 아님</p>}
      {result.notes.length > 0 && <ul className={styles.note_list}>{result.notes.map(item => <li key={item.id} className={styles.muted}><strong>참고</strong> · {item.title}{item.lines.length > 0 && <>: {item.lines.join(', ')}</>}</li>)}</ul>}
      {result.linkage.length > 0 && <ul className={styles.note_list}>{result.linkage.map(item => <li key={item.id} className={styles.muted}><strong>연동 대기</strong> · {item.title}{item.lines.length > 0 && <>: {item.lines.join(', ')}</>}</li>)}</ul>}
    </div>

    <LawConfirmPanel country={country} law={law} />

    <details className={styles.checked_fold}>
      <summary>알레르기·교차접촉 상세 <span className={styles.muted}>· AI 후보는 법적 확정 정보 아님</span></summary>
      <div className={styles.detail_body}>
        <AllergenReview summary={allergen} country={country} />
      </div>
    </details>
  </section>;
}
