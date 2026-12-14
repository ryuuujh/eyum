import { confirm_country_check, type CountryAnswers, type CountryReview } from '../services/country_review';
import type { ClaimFacts } from '../services/nutrition_claims';
import styles from '../../../app/labels/labels.module.css';

type Props = {review:CountryReview; disabled:boolean; on_change:(answers:CountryAnswers)=>void};

export function CountryReviewPanel({review,disabled,on_change}:Props) {
  const {nutrition,errors,checks,checked,problems,facts,unit}=review;
  if (!problems.length && !checks.length && !nutrition.comparisons.length) return null;
  const change=(next:ClaimFacts)=>on_change({facts:{...facts,...next}});
  const amount=(key:'serving'|'daily',name:string)=><label>{name} ({unit})
    <input inputMode="decimal" maxLength={16} value={typeof facts[key]==='string'?facts[key]:''}
      onChange={e=>change({[key]:e.target.value})}/>
  </label>;
  const nutrition_visible=Boolean(nutrition.errors.length||nutrition.comparisons.length||nutrition.checks.length);
  return <section className={styles.country_review} aria-label="국가별 추가 확인">
    <div className={styles.country_review_head}>
      <strong>{review.country==='sg'?'싱가포르':'프랑스'} 표시 확인</strong>
      <span className={problems.length?styles.warn:styles.muted} role="status">
        {problems.length?`저장 전 확인 ${problems.length}건`:'추가 확인 완료'}
      </span>
    </div>
    <fieldset disabled={disabled}>
      <legend className={styles.visually_hidden}>제품별 적용 조건</legend>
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
      {nutrition.daily_question&&amount('daily','표시된 1일 섭취량')}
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
