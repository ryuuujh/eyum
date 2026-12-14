import type { MappedProduct } from '../adapters/product_api';
import type { LabelCountry, LabelPack } from './label_generator';
// @ts-expect-error -- Node 직접 실행에 필요한 확장자
import { condition_problems, has_source_negation, has_target_negation, is_unknown_value, negation_clause_problems, safety_word_problems, temperature_problems } from './ai_checks.ts';
// @ts-expect-error -- Node 직접 실행에 필요한 확장자
import { review_directions } from './instruction_meaning.ts';

type Rows = readonly {key:string; text:string}[];
const source_keys = [
  ['instructions','product.cooking_en','조리 방법'],
  ['precaution','product.caution_en','주의 문구'],
  ['storage','product.storage_text','보관 방법'],
] as const;

// 숫자만 정렬하면 초와 분이 바뀌거나 가열 순서가 뒤집혀도 같아진다.
// 같은 종류의 수치끼리만 등장 순서를 비교한다. "2분간 600 W"와 "600 W for 2 minutes"는 같다.
const units = [
  ['시간', /초|분|시간|일|seconds?|secondes?|secs?|s|minutes?|mins?|hours?|heures?|hrs?|h|days?|jours?/],
  ['출력', /와트|watts?|w|kw/],
  ['물·액체량', /밀리리터|리터|ml|l|(?:milli)?lit(?:er|re)s?/],
  ['중량', /킬로그램|밀리그램|그램|kg|mg|g|(?:kilo|milli)?gram(?:me)?s?/],
  ['온도', /°\s*[cf]?|도|degrees?|degrés?/],
] as const;
const unit_pattern = new RegExp('^(?:'+units.map(([,pattern])=>'('+pattern.source+')').join('|')+')(?![a-z])','i');
const aliases:Record<string,string> = {
  '초':'s','분':'min','시간':'h','일':'d','와트':'w','밀리리터':'ml','리터':'l','킬로그램':'kg','그램':'g','밀리그램':'mg','도':'°c','°':'°c',
};
function normalize_unit(unit:string) {
  const key=unit.toLowerCase().replace(/\s/g,'').replace(/(?:secondes?|seconds?|secs?)$/,'s')
    .replace(/min(?:ute)?s?$/,'min').replace(/hours?|heures?|hrs?/,'h').replace(/days?|jours?/,'d')
    .replace(/watts?/,'w').replace(/degrees?|degrés?/,'°c').replace('milli','m').replace('kilo','k')
    .replace(/lit(?:er|re)s?/,'l').replace(/gram(?:me)?s?/,'g');
  return aliases[key]??key;
}
function measurements(text:string) {
  const values = new Map<string,string[]>();
  const normalized=text.normalize('NFKC').replace(/[−‑]/g,'-');
  for(const m of normalized.matchAll(/\d+(?:[.,]\d+)?/g)) {
    const rest=normalized.slice(m.index+m[0].length).trimStart();
    const unit=rest.match(unit_pattern);
    if (!unit) continue;
    const name=units[unit.slice(1).findIndex(Boolean)][0];
    const before=normalized.slice(0,m.index).trimEnd();
    const negative=/(?:영하|마이너스|\bminus|\bmoins|(?<!\d\s*)[-–])$/i.test(before);
    const value=(negative?'-':'')+Number(m[0].replace(',','.'))+normalize_unit(unit[0]);
    if (!values.has(name)) values.set(name,[]);
    values.get(name)!.push(value);
  }
  return values;
}

function changes(source:string, target:string, warning:boolean) {
  const problems:string[]=[];
  const from=measurements(source), to=measurements(target);
  for (const key of new Set([...from.keys(),...to.keys()])) {
    const a=from.get(key)?.join(' → '), b=to.get(key)?.join(' → ');
    if (a!==b) problems.push(key+' 수치·단위 변경 (제품 관리 '+(a||'없음')+' / 라벨 '+(b||'없음')+')');
  }
  // 범위의 첫 수치처럼 단위 없이 적은 숫자도 다시 확인한다. 소수점 쉼표는 동일하게 취급한다.
  const numbers=(s:string)=>[...s.normalize('NFKC').matchAll(/\d+(?:[.,]\d+)?/g)]
    .map(m=>Number(m[0].replace(',','.'))).sort((a,b)=>a-b).join('|');
  if (!problems.length && numbers(source)!==numbers(target)) problems.push('숫자 변경');
  if (/[가-힣]/.test(source)) problems.push(...temperature_problems(source,target));
  problems.push(...safety_word_problems(source,target,warning));
  if (has_source_negation(source) && !has_target_negation(target)) problems.push('금지·부정 표현 누락');
  else problems.push(...negation_clause_problems(source,target));
  if (warning) problems.push(...condition_problems(source,target));
  return problems;
}

// 수동 편집 시 row.ai와 source_fill은 사라진다. 복원된 저장본도 제품 관리에서 확인한 원문으로 대조한다.
export function edited_safety_errors(country:LabelCountry, pack:LabelPack, product:MappedProduct, rows:Rows):string[] {
  const errors:string[]=[];
  const fields=product.source?.fields??product.fields??[];
  for(const [key,field,label] of source_keys) {
    const f=fields.find(x=>x.key===field);
    if (!f?.usable || f.status!=='confirmed' || typeof f.raw!=='string') continue;
    const source=f.raw.trim();
    if (!source || is_unknown_value(source)) continue;
    const target=rows.find(r=>r.key===key)?.text.trim()??'';
    // 운송용 외박스에서 조리법을 생략할 수 있다. 개별포장 보관법은 외박스에 자동 적용하지 않는다.
    if (pack==='outer' && (key==='storage' || (!target && key==='instructions'))) continue;
    if (source===target) continue;
    const pair=review_directions(key,source,target);
    const problems=[...changes(pair.source,pair.target,key==='precaution'),...pair.problems];
    if (key!=='precaution' && !has_source_negation(pair.source) && has_target_negation(pair.target))
      problems.push('원문에 없는 금지·부정 표현 추가');
    if (problems.length) errors.push(label+' · '+problems.join(' · ')+' · 제품 관리 원문과 '+(country==='sg'?'영문':'불문')+'을 대조해 수정하세요.');
  }
  return errors;
}
