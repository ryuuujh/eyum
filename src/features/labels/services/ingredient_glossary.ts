// 사전은 오역 탐지용이다. 법정 명칭이나 원료 사용 승인을 뜻하지 않는다.
// 같은 줄의 별칭만 동등하게 인정한다. 가공 형태·종류가 다른 것은 별도 항목이다.
type Country = 'sg'|'fr';
const words: [string,string,string][] = [
  ['쌀|백미','rice|white rice','riz|riz blanc'],
  ['쌀가루|쌀분말|미분','rice flour|rice powder|ground rice','farine de riz|poudre de riz|riz en poudre'],
  ['쌀전분','rice starch','amidon de riz'],
  ['찹쌀','glutinous rice|sticky rice','riz gluant'],
  ['찹쌀가루|찹쌀분말','glutinous rice flour|sticky rice flour','farine de riz gluant'],
  ['기장가루|기장분말','millet flour|millet powder','farine de millet|poudre de millet'],
  ['옥수수','corn|maize','maïs'],
  ['옥수수가루|옥수수분말','corn flour|maize flour|corn powder','farine de maïs|poudre de maïs'],
  ['옥수수전분|옥수수전분가루','corn starch|cornstarch|maize starch','amidon de maïs|fécule de maïs'],
  ['감자전분','potato starch','fécule de pomme de terre|amidon de pomme de terre'],
  ['변성전분','modified starch','amidon modifié'],
  ['물','water','eau'],
  ['정제수','purified water|water','eau purifiée|eau'],
  ['소금|식염','salt|table salt','sel|sel de table'],
  ['정제소금|정제염','refined salt|salt','sel raffiné|sel'],
  ['천일염','sea salt|solar salt','sel marin|sel de mer'],
  ['설탕|자당','sugar|sucrose','sucre|saccharose'],
  ['백설탕|백당','white sugar|sugar','sucre blanc|sucre'],
  ['갈색설탕|황설탕','brown sugar','sucre brun|sucre roux'],
  ['포도당','glucose|dextrose','glucose|dextrose'],
  ['과당','fructose','fructose'],
  ['꿀|벌꿀','honey','miel'],
  ['구연산|시트르산','citric acid|e330|e 330|ins 330','acide citrique|e330|e 330'],
  ['젖산|유산','lactic acid|e270|e 270|ins 270','acide lactique|e270|e 270'],
  ['다시마분말|다시마가루|다시마파우더','kelp powder|kombu powder|powdered kelp|powdered kombu','poudre de kombu|poudre de laminaire|kombu en poudre'],
  ['코코아분말|코코아가루|카카오분말','cocoa powder|cacao powder','poudre de cacao|cacao en poudre'],
  ['물엿','starch syrup|glucose syrup','sirop de glucose|sirop d’amidon'],
  ['고추','chilli|chili|red pepper|chili pepper|chilli pepper','piment|piment rouge'],
  ['고춧가루|고추가루|고추분말','chilli powder|chili powder|red pepper powder|red chili powder|red chilli powder|chilli pepper powder|chili pepper powder|ground chili|ground chilli','poudre de piment|poudre de piment rouge|piment moulu|piment en poudre|piment rouge en poudre'],
  ['후추|흑후추','black pepper|pepper','poivre|poivre noir'],
  ['마늘','garlic','ail'],
  ['마늘가루|마늘분말','garlic powder|powdered garlic','poudre d’ail|ail en poudre'],
  ['양파','onion|onions','oignon|oignons'],
  ['양파분말|양파가루','onion powder|powdered onion','poudre d’oignon|oignon en poudre'],
  ['대파','green onion|spring onion|scallion','oignon vert|cébette|ciboule'],
  ['건대파|건조대파','dried green onion|dried spring onion|dried scallion','oignon vert séché|ciboule séchée|cébette séchée'],
  ['토마토','tomato|tomatoes','tomate|tomates'],
  ['토마토분말|토마토가루','tomato powder','tomate en poudre|poudre de tomate'],
  ['토마토퓌레|토마토퓨레','tomato purée','purée de tomate|purée de tomates'],
  ['사과퓌레|사과퓨레','apple purée','purée de pomme|purée de pommes'],
  ['주정|에탄올','ethanol|ethyl alcohol|alcohol','éthanol|alcool éthylique|alcool'],
  ['간장','soy sauce|soya sauce','sauce soja|sauce de soja'],
  ['양조간장','brewed soy sauce|brewed soya sauce|naturally brewed soy sauce','sauce soja fermentée|sauce de soja fermentée'],
  ['간장분말|분말간장|간장가루','soy sauce powder|powdered soy sauce|soya sauce powder','sauce soja en poudre|poudre de sauce soja|poudre de sauce de soja'],
  ['양조간장분말|분말양조간장|양조간장가루','brewed soy sauce powder|brewed soya sauce powder|powdered brewed soy sauce|naturally brewed soy sauce powder','sauce soja fermentée en poudre|poudre de sauce soja fermentée|poudre de sauce de soja fermentée'],
  ['콩발효추출물|대두발효추출물|발효대두추출물|발효콩추출물','fermented soybean extract|fermented soya bean extract|fermented soy extract|fermented soy bean extract','extrait de soja fermenté'],
  ['두유','soy milk|soya milk|soy drink|soya drink','boisson au soja|boisson de soja'],
  ['고추장','gochujang|red pepper paste|chilli paste|chili paste','gochujang|pâte de piment|pâte de piment rouge'],
  ['참기름','sesame oil','huile de sésame'],
  ['볶은참깨','roasted sesame|toasted sesame|roasted sesame seeds|toasted sesame seeds','sésame grillé|graines de sésame grillées'],
  ['새우분말|새우가루|새우파우더','shrimp powder|prawn powder|powdered shrimp|powdered prawns','poudre de crevette|poudre de crevettes|crevettes en poudre|crevette en poudre'],
  ['게분말|게가루|꽃게분말','crab powder|powdered crab','poudre de crabe|crabe en poudre'],
  ['우유분말|분유','milk powder|powdered milk','lait en poudre|poudre de lait'],
];
const ko = (s:string)=>s.normalize('NFKC').replace(/\s/g,'');
const fold = (s:string)=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/[’‘]/g,"'").replace(/\s+/g,' ').trim();
const from_ko = new Map(words.flatMap(row=>row[0].split('|').map(name=>[name,row] as const)));
export function ingredient_names(name:string,country:Country):string[] {
  return from_ko.get(ko(name))?.[country==='sg'?1:2].split('|')??[];
}
export function same_ingredient_name(left:string,right:string) {
  const a=ko(left), b=ko(right);
  return a===b || (from_ko.has(a) && from_ko.get(a)===from_ko.get(b));
}
function index(column:1|2) {
  const aliases=words.flatMap(row=>row[column].split('|').map(fold));
  // 'rice flour' 안의 'rice'를 별개의 원재료로 다시 세지 않는다.
  const pattern=[...new Set(aliases)].sort((a,b)=>b.length-a.length).map(s=>s.replace(/[.*+?^$()|[\]\\]/g,'\\$&')).join('|');
  return {column,names:new Set(aliases),terms:new RegExp('(?<!\\p{L})(?:'+pattern+')(?!\\p{L})','gu')};
}
const by_country={sg:index(1),fr:index(2)};
export const glossary_name=(target:string,country:Country)=>by_country[country].names.has(fold(target));
export function glossary_match(source:string,target:string,country:Country,back?:string) {
  const row=from_ko.get(ko(source));
  if(!row)return null;
  const {column,terms}=by_country[country];
  const aliases=row[column].split('|').map(fold);
  const text=fold(target);
  const other=text.match(terms)?.find(s=>!aliases.includes(s)) || (!aliases.includes(text) && glossary_name(target,country==='sg'?'fr':'sg'));
  const reversed=back && from_ko.get(ko(back).replace(/\([^()]*\)$/,''));
  const conflict=other ? source+' 원료명이 다릅니다. '+target+' → '+row[column].split('|')[0]+' 확인 필요'
    : reversed && reversed!==row ? source+' 역번역의 원료명이 다릅니다 ('+back+')' : null;
  return {conflict,exact:aliases.includes(text)};
}
