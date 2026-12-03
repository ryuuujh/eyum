'use client';
// 12/3 박진혁: "검토 사항"(왼쪽 카드)과 "식품 규제 점검 결과"(아래 노란 상자)를 하나의 "라벨 검토 결과"로 합쳤다.
// 최유진 PM의 아래 노란 상자 자리·모양을 그대로 쓰고, 안을 ① 조치 필요(빨간 느낌표) ② 검토 필요 ③ 자료 확인됨(접힘)으로 나눈다.
// 분류는 services/review_display.ts의 label_review_result가 정한다. 화면 표시만 맡고 검토 로직·법령 근거는 바꾸지 않는다.
import type { MappedProduct } from '../adapters/product_api';
import { review_allergens } from '../services/allergen_review';
import { base_url, source_key, type label_review_result } from '../services/review_display';
import styles from '../../../app/labels/labels.module.css';

type Result = ReturnType<typeof label_review_result>;
type Check = Result['checked'][number];
type Header = Result['header'];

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

// 규제 점검 한 줄. 12/3 박진혁(최유진 PM 의견): 펼치면 제목의 사유를 다시 쓰지 않고 바로 "규제 근거 요약 · 조항"부터 보인다.
// 법령명·출처·판본·최신성·재확인 안내가 위 공통 묶음과 같으면 생략하고, 다르면 그 항목에 그대로 보인다(임의로 합치지 않음).
// 조항 번호와 조항별 요약은 항목마다 유지한다. 같은 법령 링크는 위에 한 번만 두고 항목에는 링크를 반복하지 않는다(조항별 주소 데이터는 그대로).
// 위 공통 묶음과 다른 출처만 그 항목에 원문 링크를 둔다. 테두리 상자(장식)는 없앴다.
function CheckBody({ check, header }: { check: Check; header: Header }) {
  const common = header.sources.length === 1 ? header.sources[0].key : null;
  return <div className={styles.check_body}>
    <p className={styles.check_body_head}>규제 근거 요약 · {check.reference}</p>
    {check.sources.length ? <ul className={styles.check_sources}>{check.sources.map(source => {
      const own = source_key(source) !== common;
      return <li key={source.ref}>
        <strong>{source.ref}</strong> — {source.summary_ko}
        {own && <span className={styles.muted}> ({source.law} · {source.institution} · 보유 판본 {source.version} · 최신성 확인 {source.checked_at ?? '미확인'} · <a href={source.url} target="_blank" rel="noreferrer">원문 ↗</a>)</span>}
      </li>;
    })}</ul> : <p className={styles.warn}>해당 조항의 요약 자료 미확보 · 추가 확인 필요</p>}
    {check.note !== header.shared_note && <p className={styles.warn}>{check.note}</p>}
  </div>;
}

export function ReviewResult({ result, product, country, regulations_source }: { result: Result; product: MappedProduct; country: 'fr' | 'sg'; regulations_source?: string }) {
  const { header } = result;
  const review_count = result.review_items.filter(item => item.check || item.reasons.length).length;
  // 일반 표시 안내 링크가 위 법령 링크와 같은 주소면 한 번만(프랑스), 다른 출처면 따로 보인다(싱가포르 SFA 안내).
  const guide = regulations_source && !header.sources.some(s => s.url === base_url(regulations_source)) ? regulations_source : null;
  const item_view = (check: Check, reasons: string[] = [], allergen = false) => <details className={styles.check_item}>
    <summary><strong>{check.topic}</strong> — {check.reason}</summary>
    <CheckBody check={check} header={header} />
    {reasons.length > 0 && <div className={styles.check_body}><p className={styles.check_body_head}>검토 사유</p><ul className={styles.check_sources}>{reasons.map(reason => <li key={reason}>{reason}</li>)}</ul></div>}
    {allergen && <AllergenReview product={product} country={country} />}
  </details>;
  return <section className={styles.reg_box} aria-labelledby="label_review_title">
    <div className={styles.section_head}>
      <h2 id="label_review_title" className={styles.reg_title}>라벨 검토 결과</h2>
      <span className={styles.reg_meta}>조치 필요 {result.action.length} · 검토 필요 {review_count} · 자료 확인됨 {result.checked.length}</span>
    </div>
    {/* 공통 법령 근거: 법령명 ↗ · 출처 · 보유 판본 · 최신성 확인, 재확인 안내. 서로 다른 근거 묶음은 줄을 나눠 따로 보인다. */}
    {(header.sources.length > 0 || guide) && <div className={styles.law_head}>
      {header.sources.map(s => <p key={s.key}>법령 근거: <a href={s.url} target="_blank" rel="noreferrer">{s.law} ↗</a> · {s.institution} · 보유 판본 {s.version} · 최신성 확인 {s.checked_at ?? '미확인'}</p>)}
      {guide && <p>일반 표시 안내: <a href={guide} target="_blank" rel="noreferrer">{country === 'sg' ? 'SFA 식품 표시 요건' : '공식 일반 표시 근거'} ↗</a></p>}
      {header.shared_note && <p className={styles.warn}>{header.shared_note}</p>}
    </div>}

    {/* ① 조치 필요: 맨 위, 빨간 느낌표 */}
    <div className={styles.result_group}>
      <h3 className={styles.action_head}><span className={styles.alert_icon} aria-hidden="true">!</span>조치 필요 {result.action.length}</h3>
      {result.action.length ? <ul className={styles.action_list}>{result.action.map(item => <li key={item.id}>
        {item.check ? item_view(item.check)
          : <><strong>{item.title}</strong>{item.lines.length > 0 && <span className={styles.action_lines}>: {item.lines.join(', ')}</span>}
            {item.link === 'products' && <> · <a href={`/products/${encodeURIComponent(product.source.code)}`}>제품 관리에서 수정</a></>}</>}
      </li>)}</ul> : <p className={styles.muted}>지금 입력·수정이 필요한 항목은 없습니다. 아래 검토 필요 항목은 확인해 주세요.</p>}
    </div>

    {/* ② 검토 필요: 같은 주제(알레르기·영양표)는 토글 하나에 규제 근거와 검토 사유를 함께 */}
    <div className={styles.result_group}>
      <h3 className={styles.review_head}>검토 필요 {review_count}</h3>
      <ul className={styles.review_list}>
        {result.review_items.map(item => <li key={item.id}>{item.check ? item_view(item.check, item.reasons, item.allergen_detail)
          : <details className={styles.check_item}>
            <summary><strong>{item.title}</strong>{item.reasons.length > 0 && item.id !== 'edited' && <> — 검토 사유 {item.reasons.length}건</>}</summary>
            {item.reasons.length > 0 && <ul className={`${styles.check_sources} ${styles.check_body}`}>{item.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>}
            {item.allergen_detail && <AllergenReview product={product} country={country} />}
          </details>}</li>)}
      </ul>
    </div>

    {/* ③ 자료 확인됨: 필요한 등록 자료가 있는 항목만. 법적 적합성 확정은 아님. 미검증 항목은 넣지 않는다 */}
    {result.checked.length > 0 && <details className={styles.checked_fold}>
      <summary>자료 확인됨 {result.checked.length} <span className={styles.muted}>· 필요한 등록 자료가 있는 항목 (법적 적합성 최종 확인은 아님)</span></summary>
      <ul className={styles.review_list}>{result.checked.map(check => <li key={check.id}>{item_view(check)}</li>)}</ul>
    </details>}

    <p className={styles.reg_meta}>규제 점검 항목 {result.total_checks}개 · <a href={`/regulations?country=${country}`}>식품 규제 탭에서 수입 규제·필수 서류 확인</a></p>
  </section>;
}
