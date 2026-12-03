'use client';
// 12/3 박진혁: "검토 사항"(왼쪽 카드)과 "식품 규제 점검 결과"(아래 노란 상자)를 하나의 "라벨 검토 결과"로 합쳤다.
// 최유진 PM의 아래 노란 상자 자리·모양을 그대로 쓴다. 2차 의견 반영 후: ① 조치 필요(빨간 느낌표) ② "상세 검토 및 법령 근거" 접힘 하나.
// 분류는 services/review_display.ts의 label_review_result가 정한다. 화면 표시만 맡고 검토 로직·법령 근거는 바꾸지 않는다.
import type { MappedProduct } from '../adapters/product_api';
import { review_allergens } from '../services/allergen_review';
import { base_url, type label_review_result } from '../services/review_display';
import styles from '../../../app/labels/labels.module.css';

type Result = ReturnType<typeof label_review_result>;
type Check = Result['checks'][number];

// 국가별 알레르기 상세(기존 검토 사항 카드에서 그대로 옮김).
function AllergenReview({ product, country }: { product: MappedProduct; country: 'fr' | 'sg' }) {
  const result = review_allergens(product, country);
  const category = {listed_candidate:'지정 성분 검토 후보',outside_list:'기존 지정 목록 외 · 별도 검토',unknown:'분류 미확인'};
  const cross_state = {reported:'등록 후보 확인됨 · 위험 평가 필요',reported_empty:'등록 목록 비어 있음 · 안전 확정 아님',not_applicable:'등록상 해당 없음 · 근거 확인 필요',pending_review:'교차접촉 확인 필요'};
  return <div className={styles.detail}>
    <strong>국가별 알레르기 추가 검토 ({country === 'fr' ? '프랑스' : '싱가포르'})</strong>
    <p>직접 함유 등록 후보 {result.direct_count}건 · 직접 함유 지정 후보 {result.listed_count}건 · 교차접촉 후보 {result.cross_count}건 (지정 후보 {result.cross_listed_count}건)</p>
    {result.components.map((component,index) => <div className={styles.detail} key={index}><strong>{component.name}</strong>
      <p>직접 함유: {component.direct.length ? '등록 후보 있음' : '등록 후보 없음 · 완전성 미확정'}</p>
      {component.direct.map((a,i) => <p key={i}>{a.path} {a.ingredient} · {a.raw} · {category[a.category]}</p>)}
      {!component.ingredients_confirmed && <p className={styles.warn}>원재료 등록값 확인 필요</p>}
      <p>교차접촉: {Object.hasOwn(cross_state, component.cross_state) ? cross_state[component.cross_state as keyof typeof cross_state] : "확인 필요"}</p>
      {component.source_text && <p>등록 원문: {component.source_text}</p>}
      {component.cross.map((a,i) => <p key={i}>{a.raw} · {category[a.category]}</p>)}
    </div>)}
    <p className={styles.warn}>완전성 미확정 · 예외·농도·교차접촉 위험 및 현지 표시 조건 확인 필요 · 최종 문구 자동 출력 보류</p>
  </div>;
}

const status_names: Record<string, string> = { input_needed: '입력 확인 필요', review: '조건 검토 필요', input_present: '등록 자료 있음' };

// 12/3 박진혁(최유진 PM 2차 의견): 기본 화면은 "조치 필요"만, 나머지(규제 점검 전 항목·영역별 사유·알레르기 상세·법령 근거)는
// "상세 검토 및 법령 근거" 접힘 하나에 모은다. 접힘 안에는 토글을 두지 않는다. 노란 상자·빨간 강조는 유지.
// 문제가 없다는 것과 법령 적합성 확인은 다르다: 조치 필요가 0이어도 법령 적합성 미확인·실제 부착용 출력 보류를 함께 적는다.
export function ReviewResult({ result, product, country, regulations_source }: { result: Result; product: MappedProduct; country: 'fr' | 'sg'; regulations_source?: string }) {
  const { header } = result;
  const guide = regulations_source && !header.sources.some(s => s.url === base_url(regulations_source)) ? regulations_source : null;
  const clause_names = (check: Check) => [...new Set(check.sources.map(s => s.ref))].join(', ');
  return <section className={styles.reg_box} aria-labelledby="label_review_title">
    <div className={styles.section_head}>
      <h2 id="label_review_title" className={styles.reg_title}>라벨 검토 결과</h2>
      <span className={styles.reg_meta}>법령 적합성 미확인 · 실제 부착용 출력 보류</span>
    </div>

    <div className={styles.result_group}>
      <h3 className={styles.action_head}><span className={styles.alert_icon} aria-hidden="true">!</span>조치 필요 {result.action.length}</h3>
      {result.action.length ? <ul className={styles.action_list}>{result.action.map(item => <li key={item.id}>
        <strong>{item.title}</strong>{item.lines.length > 0 && <span className={styles.action_lines}>: {item.lines.join(', ')}</span>}
        {item.link === 'products' && <> · <a href={`/products/${encodeURIComponent(product.source.code)}`}>제품 관리에서 수정</a></>}
      </li>)}</ul> : <p className={styles.muted}>지금 확인된 입력·자료 문제는 없습니다. 법령 적합성은 확인되지 않았습니다(최신 법령·자동 검증 미완성).</p>}
    </div>

    <details className={styles.checked_fold}>
      <summary>상세 검토 및 법령 근거 <span className={styles.muted}>· 규제 점검 {result.total_checks}개 · 영역별 검토 사유 · 법령 조항</span></summary>
      <div className={styles.detail_body}>
        {(header.sources.length > 0 || guide) && <div className={styles.law_head}>
          {header.sources.map(s => <p key={s.key}>법령 근거: <a href={s.url} target="_blank" rel="noreferrer">{s.law} ↗</a> · {s.institution} · 보유 판본 {s.version} · 최신성 확인 {s.checked_at ?? '미확인'}</p>)}
          {guide && <p>일반 표시 안내: <a href={guide} target="_blank" rel="noreferrer">{country === 'sg' ? 'SFA 식품 표시 요건' : '공식 일반 표시 근거'} ↗</a></p>}
          {header.shared_note && <p className={styles.warn}>{header.shared_note}</p>}
        </div>}

        <h4 className={styles.detail_head}>규제 점검 항목</h4>
        <ul className={styles.check_sources}>{result.checks.map(check => <li key={check.id}>
          <strong>{check.topic}</strong> <span className={styles.muted}>({status_names[check.status] ?? '조건 검토 필요'})</span> — {check.reason}
          <span className={styles.muted}> · 조항 {check.reference}{check.sources.length ? ` · 근거 ${clause_names(check)}` : ' · 요약 자료 미확보'}</span>
          {check.note !== header.shared_note && <span className={styles.warn}> · {check.note}</span>}
        </li>)}</ul>

        {result.clauses.length > 0 && <>
          <h4 className={styles.detail_head}>법령 조항 요약</h4>
          <ul className={styles.check_sources}>{result.clauses.map(c => {
            const other = header.sources.length > 1 ? header.sources.find(s => s.key === c.source) : null;
            return <li key={c.key}><strong>{c.ref}</strong> — {c.summary}{other && <span className={styles.muted}> ({other.law} · 보유 판본 {other.version})</span>}</li>;
          })}</ul>
        </>}

        {result.groups.map(group => <div key={group.id}>
          <h4 className={styles.detail_head}>{group.title}</h4>
          <ul className={styles.check_sources}>{group.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
        </div>)}

        <h4 className={styles.detail_head}>알레르기·교차접촉 상세</h4>
        <AllergenReview product={product} country={country} />
      </div>
    </details>
  </section>;
}
