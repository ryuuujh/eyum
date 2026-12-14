// 원자료 검증용 내부 기준이다. 수출국의 허용 오차나 표시 반올림 규칙으로 쓰지 않는다.
type Values = Partial<Record<'fat_g'|'sat_fat_g'|'trans_fat_g'|'carb_g'|'sugar_g'|'fiber_g'|'protein_g'|'sodium_mg'|'cholesterol_mg', number|null>>;
const valid = (v:unknown): v is number => typeof v==='number' && Number.isFinite(v) && v>=0;
export const concise = (n:number) => String(Number(n.toPrecision(12)));

export function composition_errors(v:Values, mass:boolean) {
  const errors:string[]=[];
  const {fat_g,carb_g,protein_g,sat_fat_g,trans_fat_g,sugar_g,fiber_g}=v;
  const subtotal=(...values:(number|null|undefined)[])=>values.filter(valid).reduce((s,x)=>s+x,0);
  // 지방의 하위 항목과 탄수화물의 하위 항목을 전체 질량에 다시 더하지 않는다.
  const total=subtotal(fat_g,carb_g,protein_g);
  if(mass&&total>100+1e-9)errors.push('100 g당 탄수화물·단백질·지방 합계 '+concise(total)+' g이 100 g을 넘습니다. 기준량과 단위를 확인하세요.');
  if(mass&&[v.sodium_mg,v.cholesterol_mg].some(n=>valid(n)&&n>100000+1e-7))
    errors.push('100 g당 나트륨 또는 콜레스테롤이 100,000 mg을 넘습니다. 단위를 확인하세요.');
  if(valid(fat_g)&&subtotal(sat_fat_g,trans_fat_g)>fat_g+1e-9)
    errors.push('포화지방·트랜스지방 합계가 전체 지방보다 큽니다. 반올림 전 수치를 확인하세요.');
  if(valid(carb_g)&&subtotal(sugar_g,fiber_g)>carb_g+1e-9)
    errors.push('당류·식이섬유 합계가 탄수화물보다 큽니다. 원자료를 확인하세요.');
  return errors;
}

export function energy_gap(registered:number|null|undefined, calculated:number|undefined, basis:string) {
  if(!valid(registered)||!valid(calculated))return null;
  const difference=Math.abs(registered-calculated);
  if(difference<=Number.EPSILON*16*Math.max(registered,calculated))return null;
  // 제품 관리 nutrition_check.ts와 같은 이상치 경계. 0과 양수는 별도 모순이다.
  const blocked=!registered||!calculated||difference>Math.max(20,registered*0.12)+1e-9;
  const rounded=Math.round(registered)===Math.round(calculated);
  const text=basis+'당 등록 열량 '+concise(registered)+' kcal와 영양소 환산 열량 '+concise(calculated)+' kcal가 다릅니다.';
  return {blocked,rounded,text,registered,calculated};
}
