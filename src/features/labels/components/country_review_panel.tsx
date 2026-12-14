import { confirm_country_check, type CountryAnswers, type CountryReview } from '../services/country_review';
import type { ClaimFacts } from '../services/nutrition_claims';
import { evidence_history } from '../services/regulatory_evidence';
import { eu_doc, eurlex_html, source_urls } from '../services/source_urls';
import styles from '../../../app/labels/labels.module.css';

type Props = {review:CountryReview; disabled:boolean; on_change:(answers:CountryAnswers)=>void; on_apply_name:(name:string)=>void};

export function CountryReviewPanel({review,disabled,on_change,on_apply_name}:Props) {
  const {nutrition,errors,checks,checked,problems,facts,unit}=review;
  const {assay,beverage,beverage_question,basis,country}=review;
  const entered=assay.fields.filter(f=>f.entered);
  const values=Object.fromEntries(entered.map(f=>[f.key,f.text]));
  // 수치·적용 조건을 편집하면 이전 확인 결과는 재사용하지 않는다.
  const {sources,description,packaging_claims,packaging,proof,reference_rows}=review;
  const update=(next:CountryAnswers)=>on_change({facts,beverage,assay:values,packaging_claims,
    packaging_review:packaging.value,nutrition_evidence:proof.value,ingredient_references:sources.values,...next});
  const change=(next:ClaimFacts)=>update({facts:{...facts,...next}});
  const prep=facts.preparation??{};
  const adjust=(next:NonNullable<ClaimFacts['preparation']>)=>change({preparation:{...prep,...next}});
  const input_text=(s:unknown)=>typeof s==='string'?s:'';
  const amount=(key:'serving'|'daily',name:string)=><label>{name} ({unit})
    <input inputMode="decimal" maxLength={16} value={typeof facts[key]==='string'?facts[key]:''}
      onChange={e=>change({[key]:e.target.value})}/>
  </label>;
  const nutrition_visible=Boolean(nutrition.errors.length||nutrition.comparisons.length||nutrition.checks.length);
  return <section className={styles.country_review} aria-label="국가별 추가 확인">
    <div className={styles.country_review_head}>
      <strong>{review.country==='sg'?'싱가포르':'프랑스'} 표시 확인</strong>
      <span className={problems.length?styles.warn:styles.muted} role="status">
        {problems.length?`저장 전 확인 ${problems.length}건`:checks.length?'추가 확인 완료':'추가 확인 항목 없음'}
      </span>
    </div>
    <details className={styles.country_sources}>
      <summary>검토 기준과 변경 이력 · 원문 일부 대조 {evidence_history[0].compared_at}</summary>
      <p>사전검토용입니다. 최종 출력 전 판매 시점의 개정 사항과 실제 포장에 적용되는 조건을 확인하세요.</p>
      {country==='sg'?<>
        <a href={source_urls.sg_food_regulations} target="_blank" rel="noreferrer">식품규정 5·8A·10·79·184A~D 및 제2부속표 ↗</a>
        <a href={source_urls.hpb_nutrition_labelling} target="_blank" rel="noreferrer">HPB 영양 강조 조건 ↗</a>
      </>:<>
        <a href={eurlex_html(eu_doc.eu_1169_consolidated)} target="_blank" rel="noreferrer">EU 1169/2011 제17~25조 및 부속서 VI·X ↗</a>
        <a href={source_urls.ec_nutrition_claims} target="_blank" rel="noreferrer">EU 영양 강조 조건 ↗</a>
      </>}
      {evidence_history.map(entry=><div key={entry.revision}>{entry.compared_at} · {entry.revision.split('-').at(-1)} · {entry[country]}</div>)}
    </details>
    <fieldset disabled={disabled}>
      <legend className={styles.visually_hidden}>제품별 적용 조건</legend>
      {description.suggestion&&<div className={styles.country_comparison}>
        <strong>식품명 설명 후보</strong>
        <p lang={country==='fr'?'fr':'en'}>{description.suggestion}</p>
        <p>확인된 구성품으로 만든 후보입니다. 현지에서 쓰는 식품명과 대조한 뒤 적용하세요.</p>
        <button type="button" className={styles.btn_outline} onClick={()=>on_apply_name(description.suggestion)}>미리보기에 적용</button>
      </div>}
      <div className={styles.packaging_input}>
        {packaging.registered&&<>
          <strong>제품 관리에 등록된 강조 표시</strong>
          <p className={styles.registered_text}>{packaging.registered}</p>
          <label className={styles.removed_claim}>
            <input type="checkbox" checked={Boolean(packaging.value.registered_removed)}
              onChange={e=>update({packaging_review:{...packaging.value,registered_removed:e.target.checked}})}/>
            등록 문구를 모두 제거하거나 가렸습니다. 남는 문구는 아래에 따로 입력합니다.
          </label>
        </>}
        <label>기존 포장에 남는 강조 문구
          <textarea rows={2} maxLength={1200} value={packaging_claims} placeholder="예) LOW CAL, Sugar free"
            onChange={e=>update({packaging_claims:e.target.value})}/>
        </label>
        <small>앞면·옆면·뚜껑의 로고와 문구를 그대로 입력하세요. 사진 속 문구는 자동으로 읽지 않습니다. 검토용으로만 저장됩니다.</small>
        {packaging.animal_notes.map((note,i)=><p className={styles.registered_text} key={i}>{note}</p>)}
        {(packaging.needs_reference||packaging.value.reference)&&<label>포장 대조 근거{packaging.needs_reference?' (필수)':''}
          <input type="text" maxLength={160} placeholder="인증 범위와 문서 번호, 가림을 확인한 포장 판본 등"
            value={packaging.value.reference??''} onChange={e=>update({packaging_review:{...packaging.value,reference:e.target.value}})}/>
        </label>}
      </div>
      {(sources.fields.length>0||sources.malformed)&&<details className={styles.country_sources}>
        <summary>원료 규격서 대조 · {Object.keys(sources.values).length}개 입력</summary>
        <p>같은 수출용 규격서에서 확인할 원료만 입력하세요. 알레르기는 하위 원료를 포함해 쉼표로 구분합니다. 시설 혼입은 제외하고, 직접 함유 성분이 없으면 ‘없음’을 적으세요. 빈칸은 대조하지 않습니다.</p>
        <p>입력값은 작업에 저장하며 라벨과 AI 번역에는 넣지 않습니다. 배합 비율이나 연락처는 제외하세요.</p>
        {sources.malformed&&<button type="button" className={styles.btn_small} onClick={()=>update({ingredient_references:{}})}>규격서 대조 입력 초기화</button>}
        {sources.fields.map(f=><div className={styles.source_entry} key={f.id}>
          <strong>{f.label}</strong>
          <span>등록 알레르기 · {f.registered_allergens.join(', ')||'기재 없음'}</span>
          <div>
            <label>규격서 원료명
              <input aria-label={f.label+' 규격서 원료명'} type="text" maxLength={100} value={f.value.name} placeholder="한국어 원료명"
                onChange={e=>update({ingredient_references:{...sources.values,[f.id]:{...f.value,name:e.target.value}}})}/>
            </label>
            <label>직접 함유 알레르기
              <input aria-label={f.label+' 규격서 직접 함유 알레르기'} type="text" maxLength={200} value={f.value.allergens} placeholder="예) 밀, 대두"
                onChange={e=>update({ingredient_references:{...sources.values,[f.id]:{...f.value,allergens:e.target.value}}})}/>
            </label>
          </div>
        </div>)}
      </details>}
      {beverage_question&&<label>포장 음료 Nutri-Grade 적용
        <select value={beverage??''} onChange={e=>update({beverage:e.target.value==='covered'?'covered':e.target.value==='excluded'?'excluded':undefined})}>
          <option value="">적용 여부 선택</option>
          <option value="covered">대상 · 영양정보와 등급 확인</option>
          <option value="excluded">제외 · 적용 예외 근거 확인</option>
        </select>
      </label>}
      {nutrition.gap&&<div className={styles.country_comparison}>
        <strong>열량 산식 대조</strong>
        <p>{nutrition.gap.text}</p>
        {nutrition.gap.blocked&&<p className={styles.warn}>열량 표시 보류 · 제품 관리의 기준량과 영양자료를 확인하세요.</p>}
        <small>0과 양수가 다르거나 차이가 20 kcal와 등록값의 12%를 모두 넘으면 보류합니다. 내부 검토 기준이며 법적 허용 오차가 아닙니다. 강조 판정이 바뀌는 차이도 보류합니다.</small>
        {nutrition.need_document&&<label>열량 차이 근거 (필수)
          <input type="text" maxLength={160} value={input_text(facts.energy_document)} placeholder="자료 번호와 환산 방식의 차이" onChange={e=>change({energy_document:e.target.value})}/>
        </label>}
      </div>}
      {nutrition.prep.active&&<div className={styles.country_comparison}>
        <strong>영양 강조 기준량</strong>
        <p>{country==='fr'?'제조사 지시대로 섭취할 때의 영양값을 비교합니다. 포장 영양표에는 판매 상태 수치를 유지합니다.':'일반 식품은 물을 넣은 중량으로 자동 환산하지 않습니다. 판매 상태 기준을 쓸 수 있는지 해당 강조 조건을 확인하세요.'}</p>
        <label>조제 상태
          <select value={input_text(prep.state)} onChange={e=>change({preparation:{state:(e.target.value||undefined) as typeof prep.state}})}>
            <option value="">적용 상태 선택</option>
            {country==='fr'?<>
              {!nutrition.prep.water&&<option value="unchanged">조리해도 중량·영양소 동일</option>}
              {nutrition.prep.can_scale&&<option value="water">고형식 · 물만 추가해 한 포장 전량 섭취</option>}
            </>:<option value="sold">판매 상태 기준 적용 확인</option>}
            <option value="other">그 외 조리·섭취 방법 · 별도 검토</option>
          </select>
        </label>
        {prep.state==='water'&&nutrition.prep.can_scale&&<label>조리 후 한 포장 실측 중량 (g)
          <input maxLength={16} inputMode="decimal" value={input_text(prep.prepared_g)} onChange={e=>adjust({prepared_g:e.target.value})}/>
          <small>조리 전 {nutrition.prep.source_g} g · 투입한 물과 판매 중량을 더한 추정치는 사용하지 마세요.</small>
        </label>}
        {prep.state&&prep.state!=='other'&&<>
          <label>제조사 조리 조건
            <input type="text" maxLength={180} value={input_text(prep.instructions)} onChange={e=>adjust({instructions:e.target.value})}/>
          </label>
          <label>강조 기준량 확인 자료
            <input type="text" maxLength={160} value={input_text(prep.document)} placeholder="실측 기록 또는 적용 기준서 번호" onChange={e=>adjust({document:e.target.value})}/>
          </label>
        </>}
      </div>}
      {nutrition.meal_question&&<label>제품 유형
        <select value={facts.type??''} onChange={e=>change({type:e.target.value==='meal'?'meal':e.target.value==='standard'?'standard':undefined,serving:''})}>
          <option value="">유형 선택</option>
          <option value="standard">일반 식품 · 100 {unit} 기준</option>
          <option value="meal">한 끼 대용으로 판매 · 1회분 기준</option>
        </select>
      </label>}
      {nutrition.energy_question&&<label>저열량 강조 식품 유형
        <select value={facts.low_energy_type??''} onChange={e=>change({low_energy_type:(e.target.value||undefined) as ClaimFacts['low_energy_type']})}>
          <option value="">유형 선택</option>
          <option value="beverage">바로 마시는 음료</option>
          <option value="spread">빵에 바르는 스프레드</option>
          <option value="other">그 외 식품</option>
        </select>
      </label>}
      {nutrition.serving_question&&amount('serving','1회 제공량')}
      {nutrition.serving_question&&nutrition.registered_serving!=null&&
        <span className={styles.muted}>제품 관리의 1회 제공량 {nutrition.registered_serving} {unit}</span>}
      {nutrition.daily_question&&amount('daily','표시된 1일 섭취량')}
      {(reference_rows.length>0||entered.length>0||proof.signature.some(Boolean))&&<details className={styles.country_sources}>
        <summary>포장 판본과 영양값 대조{reference_rows.length?' · '+reference_rows[0].basis+'당':''}
          {reference_rows.some(r=>r.candidates.length>0&&!r.selected)?' · 반올림 단위 확인 가능':''}</summary>
        <p>원본에서 사용한 반올림 단위가 명시된 경우에만 선택하세요. 단위를 바꿔도 계산값과 시험성적서 판정은 유지됩니다.</p>
        <div className={styles.source_entry}>
          <label>포장 판본
            <input type="text" maxLength={80} value={proof.value.edition} placeholder="표시안 버전 또는 승인일"
              onChange={e=>update({nutrition_evidence:{...proof.value,edition:e.target.value}})}/>
          </label>
          <label>영양값·반올림 근거
            <input type="text" maxLength={160} value={proof.value.document} placeholder="성적서 번호, 표시 단위 기준서 등"
              onChange={e=>update({nutrition_evidence:{...proof.value,document:e.target.value}})}/>
          </label>
        </div>
        {reference_rows.map(r=><div className={styles.reference_line} key={r.key}>
          <span><strong>{r.label}</strong> · 합산 {r.calculated??'미확인'} / 포장 {r.printed} {r.unit}</span>
          {r.candidates.length>0&&<select aria-label={r.label+' 원본 반올림 단위'} value={r.selected}
            onChange={e=>update({nutrition_evidence:{...proof.value,steps:{...proof.value.steps,[r.key]:e.target.value||undefined}}})}>
            <option value="">등록 자릿수 유지</option>
            {r.candidates.map(step=><option key={step} value={step}>{step} {r.unit} 단위 반올림</option>)}
          </select>}
        </div>)}
        <p>{country==='fr'?'프랑스는 EU 기준으로 열량을 다시 계산하고 나트륨을 소금으로 환산합니다.':'싱가포르는 HPB 양식에 따라 열량과 나트륨을 정수로 표시합니다.'} 포장 대조용 단위를 수출 라벨에 적용하지 않습니다.</p>
      </details>}
      {(basis!=='mixed'||entered.length>0)&&<details className={styles.country_sources}>
        <summary>시험성적서 수치 대조 · {entered.length?entered.length+'개 입력':'선택 사항'}</summary>
        <p>같은 생산분·조제 상태의 {basis==='mixed'?'기준량 확인 필요':'100 '+unit+'당'} 분석값만 입력하세요. 입력한 값은 작업에 저장됩니다. 빈칸은 대조하지 않으며 0은 실제 분석값으로 처리합니다.</p>
        <div className={styles.assay_grid}>
          {assay.fields.map(f=><label key={f.key}>
            <span>{f.label} ({f.unit})<small>계산값 {f.computed??'자료 없음'}</small></span>
            <input inputMode="decimal" maxLength={24} value={f.text} placeholder="미입력"
              aria-label={'시험성적서 '+f.label+' ('+f.unit+')'} onChange={e=>update({assay:{...values,[f.key]:e.target.value}})}/>
          </label>)}
        </div>
      </details>}
      {errors.length>0&&<ul className={styles.country_errors} role="alert">{errors.map(e=><li key={e}>{e}</li>)}</ul>}
      {nutrition_visible&&<div className={styles.country_comparison}>
        {nutrition.comparisons.map(line=><div key={line}>{line}</div>)}
        <a href={nutrition.guide} target="_blank" rel="noreferrer">{nutrition.basis} ↗</a>
      </div>}
      {checks.map(c=><div key={c.id} className={styles.country_item}>
        <label>
          <input type="checkbox" checked={checked.includes(c.id)}
            onChange={e=>on_change(confirm_country_check(review,c.id,e.target.checked))}/>
          <span><strong>{c.title}</strong> {c.label}</span>
        </label>
        <a href={c.url} target="_blank" rel="noreferrer">{c.basis} ↗</a>
      </div>)}
    </fieldset>
  </section>;
}
