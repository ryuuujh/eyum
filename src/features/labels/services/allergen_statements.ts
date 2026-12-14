import type { AllergenSummary } from './ai_translation';
// @ts-expect-error -- Node.js 직접 실행 테스트용 확장자
import { find_term, local_name, group_name, name_variants, specific_terms, type AllergenGroup } from './allergen_terms.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트용 확장자
import { target_allergen_groups } from './ai_checks.ts';

type Country = 'fr'|'sg';
type Mode = 'direct'|'cross'|'negative'|'plain'|'other'|'not_added';
type Span = {start:number; end:number};
type Row = {key:string; text:string};
const titles:Record<string,string> = {
  packaging_claims:'기존 포장 강조 문구',
  product_name:'식품명', ingredients:'원재료', precaution:'주의 문구', storage:'보관 방법', instructions:'조리 방법', allergens:'알레르기 문구',
};
const clean = (s:string) => s.replace(/[™®]/g,' ').normalize('NFKC').toLowerCase().replace(/[‐‑‒–—−]/gu,'-').replace(/’/gu,"'").trim();
const negative = /(?<!\p{L})(?:(?:does|do)(?: not|n't) contain|contains? no|free (?:from|of)|without|no|sans|ne contien(?:t|nent) pas|exempte? de|pas de)\s*[:(]?\s*(?:any|traces? (?:of|de|d')|de|d')?$/u;
const cross = /(?<!\p{L})(?:(?:may|might|could|can) contain|traces? of|peu(?:t|vent) contenir|traces? (?:éventuelles? )?d(?:e|')|facility|facilities|atelier|usine|shared (?:line|equipment)|cross[- ](?:contact|contamination))(?!\p{L})/u;
const direct = /(?<!\p{L})(?:contains|made with|contient|contiennent)\s*[:(]?\s*(?:du|de|des|d')?$/u;
const prepared_with = /(?<!\p{L})(?:serve with|mix with|prepare with|servir avec|mélanger avec|préparer avec)\b/u;
// 10%, 0.0%와 소수점, "Not zero soy"의 부정을 구분한다. 함유량 표시가 아닌 단순 0은 제외한다.
const zero_before = /(?<![\p{L}\d.,])(?:0(?:[.,]0+)?\s*%|z[ée]ro|제로)[\s-]*(?:de|d')?$/u;
const zero_after = /^[\s:-]*(?:0(?:[.,]0+)?\s*%|z[ée]ro\b|제로)/u;

// 'No egg or milk'와 'Sans lait ni soja'는 하나의 목록이다. 'sans sucre, lait'의 부정은 설탕에만 붙는다.
function statement_prefix(left:string):string {
  let prefix=left;
  while(prefix){
    const prev=/(?<!\p{L})(\p{L}+)(?:\s*[,/]| (?:and|or|et|ou|ni))$/u.exec(prefix);
    if(!prev || prev[1]==='lactose' || !target_allergen_groups(prev[1]).length)break;
    prefix=prefix.slice(0,prev.index).trim();
  }
  return prefix;
}

// 알레르기 줄과 달리 원재료 목록에서 표지어 없는 이름은 직접 함유다.
// 같은 문장에 다른 원료의 부정문이 있어도 각 이름에 연결된 표현만 대조한다.
function mode_at(text:string,span:Span,ingredient:boolean):Mode {
  const left = clean(text.slice(0,span.start).split(/[.!?;\n]/u).at(-1)??'').replace(/\s+/gu,' ');
  const right = clean(text.slice(span.end).split(/[.!?;\n]/u)[0]).replace(/\s+/gu,' ');
  const term = clean(text.slice(span.start,span.end));
  if (term==='milk' && /\b(?:oat|rice|soy|soya|almond|coconut|cashew|hazelnut|plant[- ]based)[- ]?$/u.test(left)) return 'other';
  if (term==='lait' && /^d(?:e (?:coco|riz|soja|noisette)|'(?:amande|avoine))\b/u.test(right)) return 'other';
  if (/^nuts?$/.test(term) && /\b(?:brazil|macadamia)$/.test(left)) return 'other';
  if (!ingredient && prepared_with.test(left) && !/[,;]\s*(?:contains?|contient|no|sans)\b/u.test(left)) return 'other';
  const full_left = clean(text.slice(0,span.start));
  if (zero_before.test(full_left) || zero_after.test(clean(text.slice(span.end)))) {
    if (/(?:\bnot|n't|pas)$/.test(full_left.replace(zero_before,'').trim())) return 'other';
    return 'negative';
  }
  if (/^[- ]*free(?!\p{L})(?! (?:from|of)\b)/u.test(right)) {
    if (/(?:\bnot|n't|pas)$/u.test(left)) return 'other';
    return 'negative';
  }
  const prefix = statement_prefix(left);
  if (/\b(?:not|isn't|pas) (?:no|sans)$/u.test(prefix)) return 'other';
  if (/\b(?:no added|without added|sans (?:ajout|adjonction) (?:de|d'))$/u.test(prefix)||
      /\b(?:no|sans)$/u.test(prefix)&&/^(?:added|ajout[ée]s?)\b/u.test(right))return 'not_added';
  if (/\b(?:aucune?|ne contien(?:t|nent) aucun(?:e)?|ne contient ni)$/u.test(prefix)||
      /^(?:(?:(?:is|are) )?not (?:present|included|used)|absent(?:e)?|n'est pas pr[ée]sent(?:e)?)\b/u.test(right))return 'negative';
  if (negative.test(prefix)) return 'negative';
  if (direct.test(prefix)) return 'direct';
  if (cross.test(left)) return 'cross';
  return ingredient?'direct':'plain';
}

function spans(text:string,name:string):Span[] {
  const hits:Span[] = [];
  let from=0;
  while(name && from<text.length){
    const hit=find_term(text.slice(from),name);
    if(!hit)break;
    hits.push({start:from+hit[0],end:from+hit[1]});
    from+=hit[1];
  }
  return hits;
}

export function direct_ingredient_spans(text:string,name:string):Span[] {
  return spans(text,name).filter(hit=>mode_at(text,hit,true)==='direct');
}

export function direct_ingredient(text:string,name:string,country:Country,emphasis?:readonly Span[]):boolean {
  const terms = country==='sg'?name_variants(name):[name];
  return terms.some(term=>direct_ingredient_spans(text,term).some(hit=>
    !emphasis || emphasis.some(e=>e.start===hit.start && e.end===hit.end)));
}

// 같은 분류에 다른 물질이 있을 수 있다. 총칭은 명시적인 무함유에만 사용한다.
// 무유당 ≠ 우유 무함유, 글루텐 프리 ≠ 밀 무함유. 두 경우 모두 해당 원료명은 따로 확인한다.
const aliases:Record<string,string[]> = {
  milk:['dairy'], lait:['produits laitiers'], arachide:['cacahuète'], shrimp:['prawn'], prawn:['shrimp'],
};
const broad:Partial<Record<AllergenGroup,string[]>> = {
  tree_nut:['tree nut','nut','fruits à coque'], crustacean:['crustacean','crustacé'],
  fish:['fish','poisson'], mollusc:['mollusc','mollusk','mollusque'],
};
// 영·불문 옆에 남는 한글 주장도 제품 관리의 개별 알레르기 이름에 연결한다.
// 무첨가는 직접 함유에 대해서만 별도 대조한다. 혼입 가능성만으로 첨가를 단정하지 않는다.
function korean_claims(text:string,country:Country) {
  const absent=new Set<string>(),not_added=new Set<string>();
  const normalized=clean(text);
  for (const m of normalized.matchAll(/(?<![가-힣])([가-힣]+?)(?:이|가|은|는|을|를)?\s*(불포함|없(?:음|습니다)|(?:함유|포함|첨가|사용|들어\s*있|들어가)(?:하|되(?:어\s*있)?)?지\s*않(?:음|습니다|아|은|는|았|다))/gu)) {
    const key=local_name(m[1],country);
    if(key)(/첨가|사용/.test(m[2])?not_added:absent).add(key);
  }
  for (const m of normalized.matchAll(/(?<![가-힣])([가-힣]+(?:\s*[,·/]\s*[가-힣]+)*)\s*(무\s*첨가|미\s*함유|무\s*함유|불검출|프리|제로|0\s*%|없음)(?!(?:이|가|은|는)?\s*아(?:니|닌|님|닙))/gu)) {
    const names=m[1].split(/[,·/]/u);
    for (const raw of names) {
      const key=local_name(raw.trim(),country);
      if (key) (/첨가/.test(m[2])?not_added:absent).add(key);
    }
  }
  for (const m of normalized.matchAll(/(?<![가-힣\d.,])(?:0\s*%|제로|무)\s*([가-힣]+)/gu)) {
    const key=local_name(m[1],country);
    if (key) absent.add(key);
  }
  return {absent,not_added};
}
function allergen_free(text:string) {
  const t=clean(text).replace(/\b(?:not|pas)\s+(?:allergens?[- ]free|sans allerg[èe]nes?)\b/g,'');
  return /\b(?:allergens?[- ]free|free (?:of|from) (?:all )?allergens?|no allergens?|sans allerg[èe]nes?)\b|(?:알레르기\s*(?:유발\s*)?(?:물질|성분)|알레르겐)\s*(?:없음|미함유|프리)(?!\s*아(?:니|닌|님|닙))/u.test(t);
}
export function allergen_statement_errors(summary:Pick<AllergenSummary,'direct'|'cross'>, country:Country, rows:readonly Row[]):string[] {
  const errors = new Set<string>();
  const visible = rows.filter(r=>Object.hasOwn(titles,r.key) && r.text.trim())
    .map(r=>({...r,ko:korean_claims(r.text,country),all_free:allergen_free(r.text)}));
  const inspected=new Set<string>();
  function inspect(name:string, group:AllergenGroup, present:boolean|null) {
    if(inspected.has(name))return;
    const terms=new Set([...name_variants(name),...(aliases[name]??[])]);
    for(const term of terms)inspected.add(term);
    let positive_row='',negative_row='';
    for(const r of visible){
      const ingredient = r.key==='ingredients';
      const modes = new Set([...terms].flatMap(term=>spans(r.text,term).map(hit=>mode_at(r.text,hit,ingredient))));
      const absent = r.all_free || r.ko.absent.has(name) || modes.has('negative') || broad[group]?.some(term=>spans(r.text,term).some(hit=>mode_at(r.text,hit,ingredient)==='negative'));
      if(present===null){
        if(absent)negative_row=titles[r.key];
        if(modes.has('direct') || modes.has('cross'))positive_row=titles[r.key];
        continue;
      }
      if (present && (r.ko.not_added.has(name)||modes.has('not_added')))
        errors.add(titles[r.key]+'의 알레르기 표시 모순 · '+name+' 직접 함유와 무첨가 문구를 대조하세요.');
      if(ingredient && present && modes.has('direct') && !absent) continue;
      if(ingredient && present && modes.size && [...modes].every(m=>m==='other')){
        errors.add(titles[r.key]+'의 알레르기 표시 확인 필요 · '+name+'은 다른 원료명의 일부로만 표시됐습니다.');
        continue;
      }
      const conflict = absent?'미함유':present&&modes.has('cross')?'혼입 가능':!present&&modes.has('direct')?'직접 함유':null;
      if(conflict)errors.add(titles[r.key]+'의 알레르기 표시 모순 · '+name+'은 '+(present?'직접 함유':'혼입 가능')+'로 등록됐습니다. '+conflict+' 문구와 제품 원자료를 대조하세요.');
    }
    if(positive_row&&negative_row)errors.add('알레르기 표시 모순 · '+positive_row+'에 '+name+' 함유 또는 혼입 가능 문구가 있고 '+negative_row+'에 미함유 문구가 있습니다.');
  }
  for(const entry of summary.direct){
    const group=entry.group as AllergenGroup;
    const names=new Set(entry.sources.filter(s=>s.via==='registered'&&s.confirmed)
      .map(s=>s.raw?local_name(s.raw,country):group_name[country][group]));
    for(const name of names)if(name)inspect(name,group,true);
  }
  for(const c of summary.cross)for(const i of c.items??[])inspect(i.ko&&local_name(i.ko,country)||i.name,i.group as AllergenGroup,false);
  // 제품 관리에서 빠진 원료도 최종 문구끼리 명백히 모순되면 확인한다. 단어만으로 직접 함유를 등록하지 않는다.
  const negative_rows=visible.filter(r=>r.ko.absent.size||/\b(?:sans|no|not|without|free|pas|exempte?|z[ée]ro)\b|0\s*%/i.test(r.text));
  if(negative_rows.length){
    const groups=new Set(negative_rows.flatMap(r=>target_allergen_groups(r.text)));
    for(const r of negative_rows)for(const name of r.ko.absent)
      for(const term of specific_terms)if(term[country]===name)inspect(name,term.group,null);
    for(const term of specific_terms)if(groups.has(term.group))inspect(term[country],term.group,null);
    for(const group of Object.keys(group_name[country]) as AllergenGroup[]){
      if(groups.has(group))inspect(group_name[country][group],group,null);
    }
  }
  return [...errors];
}
