import type { Ingredient } from '../adapters/product_validator';
import type { MappedProduct } from '../adapters/product_api';
import type { LabelCountry } from './label_generator';
// @ts-expect-error -- Node 직접 실행용 확장자
import { countries_in, country_code_exact } from './ai_checks.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { ingredient_names } from './ingredient_glossary.ts';

type Message = {error?:string; review?:string; omitted?:boolean};
type Item = {item:Ingredient; name:string};
type Row = {key:string; text:string};
const percentage=/(?<![\d.,+\-−])\d+(?:[.,]\d+)?\s*%/gu;
const component_basis=/(?:구성품\s*기준|\bof (?:the )?component\b|\bdu composant\b)/i;
const product_basis=/(?:완제품\s*기준|\bof (?:the )?(?:finished |final |total )?product\b|\bdu produit(?: fini)?\b)/i;

function read_percent(text:string){
  const matches=[...text.matchAll(percentage)];
  if(matches.length!==1 || (text.match(/%/g)??[]).length!==1 || /[+\-−]\s*\d+(?:[.,]\d+)?\s*%/.test(text))return null;
  const value=Number.parseFloat(matches[0][0].replace(',','.'));
  return value>0&&value<=100 ? value : null;
}

// 구성품 제목에는 원재료별 등록값을 대입하지 않는다. 배합비나 투입 중량에서 표시 함량을 추정하지 않는다.
export function ingredient_quantity(text:string,item?:Ingredient,ambiguous=false):Message {
  const value=item?.labeled_pct, basis=item?.pct_basis;
  if(!text.includes('%')){
    if(!item || value==null&&basis==null)return {};
    if(value==null||!Number.isFinite(value)||value<=0||value>100)
      return {error:item.name+'의 등록 표시 함량을 확인하세요.'};
    if(basis!=='구성품 기준'&&basis!=='완제품 기준')
      return {error:item.name+'의 등록 함량 기준이 없습니다. 구성품과 완제품 중 어느 기준인지 확인하세요.'};
    // 등록값은 자동 표시 의무가 아니다. 식품명·기존 포장·다른 경로에 같은 숫자가 있어도
    // 지금 검사하는 원료의 표시 근거인지는 담당자가 판단한다.
    return {omitted:true,review:item.name+'의 등록 표시 함량 '+value+'%('+basis+')이 원재료 목록의 이 위치에 없습니다. '+
      '원자료와 판매국 표시 조건을 대조해 다른 위치의 표시와 그 기준 또는 생략 사유와 근거를 확인했습니다.'};
  }
  const displayed=read_percent(text);
  if(displayed===null)return {error:'표시 함량을 대조할 수 없습니다. 원료별로 0% 초과 100% 이하의 수치 하나를 표시하세요.'};
  if(!item)return {review:'구성품 표시 함량 '+displayed+'%의 기준과 근거를 대조했습니다.'};
  if(value==null)return {error:item.name+' 표시 함량 '+displayed+'%의 등록 근거가 없습니다. 제품 관리와 원료 규격서를 대조하세요.'};
  if(value!==displayed)return {error:item.name+' 표시 함량 '+displayed+'%가 등록값 '+value+'%와 다릅니다. 함량 기준을 대조하세요.'};
  if(basis!=='구성품 기준'&&basis!=='완제품 기준')return {error:item.name+'의 등록 함량 기준이 없습니다. 구성품과 완제품 중 어느 기준인지 확인하세요.'};
  const component=component_basis.test(text), product=product_basis.test(text);
  if((component&&basis!=='구성품 기준')||(product&&basis!=='완제품 기준'))
    return {error:item.name+' 표시 함량 기준이 등록값('+basis+' '+value+'%)과 다릅니다.'};
  if(ambiguous&&!component&&!product)
    return {review:item.name+' 표시 함량 '+value+'%의 분모가 '+basis+'임을 원자료와 대조했습니다.'};
  return {};
}

export function without_percentage(text:string){
  if(!text.includes('%')||read_percent(text)===null)return text;
  return text.replace(percentage,'').replace(component_basis,'').replace(product_basis,'')
    .replace(/^\s*(?:de\s+|d['’])/i,'').replace(/\(\s*\)/g,'').trim();
}

const fold=(s:string)=>s.normalize('NFKC').toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').normalize('NFC')
  .replace(/[’‘]/g,"'").replace(/\s+/g,' ').trim();
function references(product:MappedProduct,country:LabelCountry){
  const items:Item[]=[];
  function visit(list:Ingredient[]){
    list.forEach(item=>{
      const aliases=ingredient_names(item.name,country);
      aliases.push(item.name);
      if(item.name_en&&country==='sg')aliases.push(item.name_en);
      for(const name of new Set(aliases.map(fold)))if(name)items.push({item,name});
      visit(item.children??[]);
    });
  }
  product.components.forEach(c=>visit(c.ingredients));
  return items.sort((a,b)=>b.name.length-a.name.length);
}

// 식품명에서는 수치 양옆의 원료를 찾는다. 같은 이름이 여러 경로에 있으면 임의로 하나를 고르지 않는다.
// 무당 등 0% 주장에 대한 검토는 영양 강조·알레르기 검사에서 수행한다.
function name_quantities(line:string,registered:Item[],multi:boolean):Message[]{
  const results:Message[]=[];
  for(const m of line.matchAll(/[+−-]?\d+(?:[.,]\d+)?\s*%/g)){
    if(/^0(?:[.,]0+)?\s*%$/.test(m[0]))continue;
    if(read_percent(m[0])===null){
      results.push({error:'표시된 함량의 범위를 확인하세요.'});
      continue;
    }
    const left=line.slice(0,m.index).replace(/\s*[:(]?\s*$/,'');
    const suffix=line.slice(m.index+m[0].length).trimStart();
    const right=suffix.replace(/^(?:de |d'|of )/,'');
    const found=registered.find(({name})=>left.endsWith(name)&&!/\p{L}$/u.test(left.slice(0,-name.length)))
      ??registered.find(({name})=>right.startsWith(name)&&!/^\p{L}/u.test(right.slice(name.length)));
    if(!found)continue;
    const same=registered.filter(x=>x.name===found.name);
    const claim=m[0]+(line.indexOf('%')===line.lastIndexOf('%')?' '+suffix:'');
    if(same.length>1){
      // 같은 이름으로 등록된 경로가 여러 개면 단일 경로로 자동 연결하지 않는다.
      if(same.every(x=>ingredient_quantity(claim,x.item).error))
        results.push({error:found.item.name+' 표시 함량 '+m[0]+'와 기준이 어느 등록 원료와도 일치하지 않습니다.'});
      else results.push({review:'여러 경로에 등록된 '+found.item.name+'의 표시 함량 '+m[0]+'와 기준을 해당 원료에 대조했습니다.'});
      continue;
    }
    results.push(ingredient_quantity(claim,found.item,multi));
  }
  return results;
}

// 별도 원산지 줄의 "Rice: Thailand"와 "Riz : Thaïlande"를 완제품 제조국과 섞지 않는다.
// 법적 원산지가 제조국과 다를 수 있어 제조국과 직접 대조하는 표현은 제조지 표시에 한정한다.
export function ingredient_declarations(country:LabelCountry,product:MappedProduct,rows:readonly Row[]){
  const errors:string[]=[],reviews:{row:string;label:string}[]=[];
  const text=(key:string)=>rows.find(r=>r.key===key)?.text??'';
  const origin=text('origin'),name=text('product_name'),packaging=text('packaging_claims');
  if(!origin&&!name&&!packaging)return {errors,reviews};
  const place=typeof product.manufacturing_country==='string'?product.manufacturing_country.trim():'';
  const made=country_code_exact(place)??(/^[A-Z]{2}$/.test(place)?place:null);
  const registered=packaging
    ?references(product,country).concat(references(product,country==='fr'?'sg':'fr')).filter((r,i,a)=>a.findIndex(x=>x.name===r.name&&x.item===r.item)===i)
    :origin||/[%％]/.test(name)?references(product,country):[];
  const reported=new Set<string>();
  for(const [row,value] of [['origin',origin],['product_name',name],['packaging_claims',packaging]]){
    for(const part of value.normalize('NFKC').split(/[\n;]|[,.](?!\d)/)){
      const line=fold(part).replace(/^(?:제조국|제조지|제조 국가)\s*[:：]?\s*/,'made in ');
      if(!line)continue;
      const manufacture=line.match(/\b(?:made in|manufactured in|produced in|(?:fabrique|produit) (?:en|au|aux))\s+(.+)$/);
      const location=manufacture&&country_code_exact(manufacture[1]);
      if(location&&made&&location!==made)
        errors.push('표시한 제조국('+part.trim()+')이 제품 관리 제조국('+product.manufacturing_country+')과 다릅니다.');
      if(row!=='origin'&&line.includes('%')){
        for(const m of name_quantities(line,registered,product.components.length>1)){
          if(m.error)errors.push((row==='product_name'?'식품명':'기존 포장')+' · '+m.error);
          if(m.review)reviews.push({row,label:m.review});
        }
      }
      if(row==='product_name')continue;
      const body=line.replace(/^(?:(?:country of )?origin of (?:the )?|origine (?:du |de (?:la )?|de l'|des )|le |la |les |l')/,'');
      const key=registered.find(({name})=>body.startsWith(name)&&/^(?:\s*[:(]| (?:from|origin|de|en provenance de|provient de|d'origine)\b)/.test(body.slice(name.length)));
      if(!key){
        const code=country_code_exact(line.replace(/^(?:country of origin|product of|origine|pays d'origine)\s*:?\s*/,''));
        if(code&&code!=='IMPORT')reported.add(code);
        else if(!manufacture&&!/^(?:re)?packed in\b/.test(line)&&countries_in(line).size)
          reviews.push({row,label:'원산지 문구 “'+part.trim()+'”를 제품과 원료별 증빙에 대조했습니다.'});
        continue;
      }
      const stated=countries_in(body.slice(key.name.length),true);
      const matches=registered.filter(item=>item.name===key.name);
      const allowed=matches.flatMap(i=>[...countries_in(i.item.origin??'')]);
      if(stated.size&&allowed.length&&[...stated].some(s=>!allowed.includes(s)))
        errors.push('원산지 줄의 '+key.item.name+' 원산지('+part.trim()+')가 등록 원료 원산지('+[...new Set(matches.map(m=>m.item.origin))].join(', ')+')와 다릅니다.');
      else if(!stated.size || !allowed.length || matches.length>1 || stated.size!==allowed.length)
        reviews.push({row,label:'원료 '+key.item.name+'의 원산지 문구 “'+part.trim()+'”를 해당 구성품의 규격서와 대조했습니다.'});
    }
  }
  if(reported.size>1)errors.push('원산지 줄에 서로 다른 완제품 원산지가 있습니다. 원료별 원산지와 구분하세요.');
  return {errors,reviews};
}
