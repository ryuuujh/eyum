import type { MappedProduct } from '../adapters/product_api';
import type { LabelCountry } from './label_generator';
import type { CountryCheck } from './nutrition_claims';
// @ts-expect-error -- Node 직접 실행용 확장자
import { component_order } from './component_ref.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { eu_doc, eurlex_html, source_urls } from './source_urls.ts';

type Kind = 'rice_cakes'|'wheat_cakes'|'noodles'|'sauce'|'seasoning'|'rice_flour';
const descriptions:Record<Kind,{sg:string;fr:string}>={
  rice_cakes:{sg:'Rice cakes',fr:'Gâteaux de riz'},
  wheat_cakes:{sg:'Wheat cakes',fr:'Gâteaux de blé'},
  noodles:{sg:'Noodles',fr:'Nouilles'},
  sauce:{sg:'Sauce',fr:'Sauce'},
  seasoning:{sg:'Seasoning powder',fr:'Assaisonnement en poudre'},
  rice_flour:{sg:'Rice flour',fr:'Farine de riz'},
};
const type_words={
  sg:/\b(?:cakes?|rice|wheat|noodles?|sauces?|pasta|powder|flour|snacks?|soups?|seasoning|beverages?|drinks?|juice|biscuits?|cookies?|tea|bread|chips|yogurt|candy|chocolate|coffee|paste)\b/i,
  fr:/(?<!\p{L})(?:gâteaux?|gateaux?|riz|blé|nouilles?|sauces?|pâtes?|poudres?|farine|soupes?|assaisonnement|boissons?|jus|biscuits?|thé|pain|chips|yaourt|bonbons?|chocolat|café)(?!\p{L})/iu,
};

function component_kind(c: MappedProduct['components'][number]):Kind|null{
  if(!c.ingredients_confirmed || !c.ingredients.length)return null;
  const name=c.name.normalize('NFKC').replace(/\s/g,'');
  const first=c.ingredients[0].name.replace(/\s/g,'');
  if(/떡볶이떡|쌀떡|밀떡|가래떡|^떡$/.test(name)){
    // 쌀·밀을 이름이나 알레르기 유무로 추측하지 않는다.
    if(/^(?:쌀|멥쌀|백미|찹쌀|쌀가루|쌀분말|쌀분|멥쌀가루|찹쌀가루)$/.test(first)&&!name.includes('밀떡'))return 'rice_cakes';
    if(/^(?:밀|밀가루|소맥분)$/.test(first)&&!name.includes('쌀떡'))return 'wheat_cakes';
    return null;
  }
  if(/분말소스|조미분말|시즈닝|소스분말/.test(name))return 'seasoning';
  if(/소스|조미액/.test(name))return 'sauce';
  if(/국수|당면|라면사리|우동면|^면$/.test(name))return 'noodles';
  if(/^쌀가루$/.test(name)&&/^쌀$/.test(first))return 'rice_flour';
  return null;
}

// 확인된 구성품으로 식품군을 구별할 수 있을 때만 명백한 교체를 판정한다.
// 'noodle sauce', 'sauce pour nouilles' 같은 용도 표현은 면 자체로 읽지 않는다.
function kind_conflict(kind:Kind|null,text:string) {
  const words=text.normalize('NFKC').toLowerCase().replace(/\b(?:noodle sauce|sauce pour (?:les )?nouilles)\b/g,'');
  const noodles=/\b(?:noodles?|nouilles?|vermicelli|vermicelles?)\b/.test(words);
  const rice=/\b(?:rice cakes?|gâteaux? de riz|gateaux? de riz)\b/u.test(words);
  const wheat=/\b(?:wheat cakes?|gâteaux? de blé|gateaux? de ble)(?!\p{L})/u.test(words);
  if((kind==='rice_cakes'||kind==='wheat_cakes')&&noodles)return '떡이 면류로 표시됐습니다.';
  if(kind==='noodles'&&(rice||wheat))return '면이 떡으로 표시됐습니다.';
  if((kind==='rice_cakes'&&wheat)||(kind==='wheat_cakes'&&rice))return '표시한 곡물과 떡의 첫 등록 원료가 다릅니다.';
  return null;
}

export function component_title_conflict(component:MappedProduct['components'][number], title:string){
  return title ? kind_conflict(component_kind(component),title) : null;
}

// 이름 후보만 제시한다. 구성품이 불명확한 경우나 여러 주재료가 섞인 경우는 담당자가 직접 작성한다.
export function food_description(country:LabelCountry,product:MappedProduct,text:string|undefined){
  const checks:CountryCheck[]=[];
  const name=text?.normalize('NFC').trim()??'';
  const components=product.components;
  const order=component_order(components);
  const main=components[order[0]];
  const kinds=order.map(i=>{
    const c=components[i];
    const type=product.fields?.find(f=>f.key==='component.'+(c.id??c.name)+'.food_type_kr'&&f.usable&&f.status==='confirmed');
    if(c.ingredients_confirmed&&c.ingredients.length&&type?.raw==='복합조미식품'&&/분말|파우더/.test(c.name))return 'seasoning';
    return component_kind(c);
  });
  const first=kinds[0], second=kinds[1];
  const comparable=components.length===1||components.every(c=>['g','kg'].includes(c.unit)&&c.amount>0&&c.quantity>0);
  const side=second==='sauce'||second==='seasoning';
  const pair=side&&(first==='rice_cakes'||first==='wheat_cakes'||first==='noodles');
  const kind=main&&first&&comparable&&(kinds.length===1||(kinds.length===2&&pair))?first:null;
  let suggestion=kind?descriptions[kind][country]:'';
  if(suggestion&&second&&pair) {
    suggestion+=country==='fr'?second==='sauce'?' avec sauce':' avec assaisonnement en poudre'
      :second==='sauce'?' with sauce':' with seasoning powder';
  }
  const packaging=/(?:^|[\s-])(?:cups?|bowls?|pots?|gobelets?|bols?|sachets?|packs?)(?:$|[\s-])/i;
  const cake=kind==='rice_cakes'||kind==='wheat_cakes';
  const described=cake
    ?(country==='sg'?/\b(?:cake|cakes|dumplings?|sticks?)\b/i:/\b(?:gâteaux?|gateaux?|bâtonnets?|galettes?|pâtes?)\b/iu).test(name)
    :type_words[country].test(name);
  const candidate=Boolean(name && !described && (suggestion||packaging.test(name)||/[®™]/.test(name)));
  if(candidate){
    checks.push({id:'food_description',row:'product_name',title:'식품 종류를 알 수 있는 명칭',
      label:'포장 형태나 상표만으로 보일 수 있습니다. 판매국에서 통용되는 식품명인지 확인하고, 필요한 경우 식품의 종류와 형태를 설명하는 명칭을 적용했습니다.',
      basis:country==='sg'?'싱가포르 식품규정 5(4)(a)':'EU 1169/2011 제17조',
      url:country==='sg'?source_urls.sg_food_regulations+'?ProvIds=pr5-':eurlex_html(eu_doc.eu_1169_consolidated)+'#art_17'});
  }
  const errors:string[]=[];
  const conflict=kind_conflict(kind,name);
  if(conflict)errors.push('식품명 · '+conflict+' 구성품과 식품명을 대조하세요.');
  return {checks,errors,suggestion:!conflict&&candidate&&suggestion?name+' — '+suggestion:'',name};
}
