// 영양표 자체·연락처·제조일은 상품의 강조 문구로 읽지 않는다. 같은 줄에서도 '무첨가'와 '무함유'는 구분한다.
export type ClaimRow = {key: string; text?: string | null};
// 포장 입력칸에서 앞줄의 조리 예시나 부정이 다음 로고를 가리지 않도록 한다.
// 줄 경계에서만 생기는 강조("LOW\nCAL", "SUGAR\nFREE")와 직접 연결된 부정문은 이어서 검사한다.
function packaging_lines(raw:string) {
  const lines=raw.split(/\r?\n/).map(s=>s.trim());
  return lines.map((line,index)=>{
    if(!index)return line;
    const prev=lines[index-1];
    const continued=/\b(?:not|pas|isn't|n'est pas|mix with|serve with|melanger avec|servir avec)$/.test(prev)
      || [...find_claims(prev+' '+line)].some(k=>!patterns[k].test(prev)&&!patterns[k].test(line));
    return (continued?' ':';')+line;
  }).join('');
}
export function claim_parts(rows: readonly ClaimRow[]) {
  const direct:string[]=[], ambiguous:string[]=[];
  for (const r of rows) {
    if (!['product_name','precaution','instructions','storage','ingredients','packaging_claims'].includes(r.key)) continue;
    // 줄바꿈이나 소프트 하이픈으로 갈라진 하나의 강조를 복원한다. 서로 다른 라벨 줄은 합치지 않는다.
    // NFKD가 상표 표시를 TM으로 붙이기 전에 분리하고, 악센트를 없앤 뒤 한글 자모를 음절로 합친다.
    const normalized=(r.text??'').replace(/™/g,' ').normalize('NFKD')
      .replace(/[\p{M}\u00ad\u200b\ufeff]/gu,'').normalize('NFC').toLowerCase()
      .replace(/\b(lo|low|lite|light)\s*[·•]\s*(?=k?cal(?:orie)?s?\b)/gu,'$1 ');
    const separated = r.key==='packaging_claims' ? packaging_lines(normalized) : normalized;
    for (const part of separated.split(/[;!?•·|]|[,.](?=\s|$)|\b(?:but|mais)\b/)) {
      const text=part.replace(/[’'\s‐‑‒–—−-]+/g,' ').trim()
        // "0.0 g of sugar"와 "0,0 g de sucre"를 정리하되 "2.0 g sugar"의 마지막 0은 제외한다.
        .replace(/\b(?<![.,])0(?:[.,]0+)? ?([g%]?) ?(?:of )?(?=(?:de )?(?:added )?su(?:gar|cre)s?\b)/g,'0$1 ');
      if (r.key==='ingredients') { ambiguous.push(text); continue; }
      // 조리 대상이나 부정의 범위 앞에 있는 완제품 강조는 검사한다.
      // "Not sugar-free"는 문맥 확인, "Sugar-free (do not freeze)"는 수치 검사 대상이다.
      const context=text.search(context_start);
      if (context<0) direct.push(text);
      else {
        direct.push(text.slice(0,context));
        ambiguous.push(text.slice(context));
      }
    }
  }
  return {direct:direct.join('\n'),ambiguous:ambiguous.join('\n')};
}
export function claim_text(rows: readonly ClaimRow[]) {
  return claim_parts(rows).direct;
}

// 명시적 표현에 한해 검사한다. 영문 병기와 프랑스어의 곡절·생략부호·비분리 하이픈도 정규화한다.
// LO CAL은 띄어 쓴 경우만 검사해 LOCAL과 구분한다. CAL 뒤 경계가 없으면 CALCIUM도 잡힌다.
const low_energy_en=/\b(?:(?:low|light|lite)(?: in)? (?:energy|k?cal(?:orie)?s?)|lowk?cal(?:orie)?s?|lo cal)\b/;
const low_energy_fr=/\b(?:(?:faible|bas|basse) (?:valeur|apport|teneur) (?:energetique|calorique)|(?:faible(?: teneur)?|pauvre) en (?:calories?|energie)|(?:peu de|basses?) calories?|(?:peu |hypo)caloriques?)\b/;
const low_energy_ko=/(?<![가-힣])(?:초?저|낮은) ?(?:열량|칼로리)|(?:열량이?|칼로리가?) ?낮(?:은|다|아요|습니다)/;
const low_sugar_ko=/(?<![가-힣])(?:저 ?당(?:류)?(?!권|자|잡|상)|당류?가? ?낮(?:은|다|아요|습니다))/;
const high_protein_ko=/(?<![가-힣])(?:고 ?단백(?:질)?|단백질(?:이)? ?(?:풍부|가득))/;
const patterns = {
  free_sugar: /\b(?:(?:no|zero|without|(?<![.,])0[%g]?) sugars?(?! added)|sugars? ?free|free (?:of|from) sugars?|(?:sans|zero|(?<![.,])0[%g]?) (?:de )?sucres?(?! ajoute))\b|(?<![가-힣])(?:무 ?설탕|무 ?당류|(?:설탕|당류) ?(?:제로|무 ?함유)|제로 ?(?:설탕|슈가|당류))(?! ?첨가)/,
  low_sugar: new RegExp(low_sugar_ko.source+'|'+/\b(?:(?:low|lite|light)(?: in)? sugars?|(?:faible(?: teneur)?|pauvre) en sucres?)\b/.source),
  added_sugar: /\b(?:(?:no|zero|without|(?<![.,])0[%g]?) (?:added sugars?|sugars? added)|(?:sans|zero|(?<![.,])0[%g]?) (?:de )?(?:sucres? ajoutes?|ajout de sucres?))\b|(?<![가-힣])(?:무 ?가당|(?:설탕|당류) ?무 ?첨가|무 ?(?:설탕|당류) ?첨가)/,
  unsweetened: /\bunsweetened\b/,
  free_sodium: /\b(?:(?:no|zero) (?:sodium|salt)(?! added)|(?:sodium|salt) free|free of (?:salt|sodium)|sans (?:sel|sodium)(?! ajoute))\b/,
  low_sodium: /\b(?:(?:very )?(?:low|light|lite)(?: in)? (?:salt|sodium)|lightly salted|(?:tres )?(?:faible teneur|pauvre) en (?:sel|sodium))\b/,
  added_sodium: /\b(?:(?:no|without) added (?:salt|sodium)|no (?:salt|sodium) added|unsalted|sans (?:(?:sel|sodium) ajoute|(?:ajout|adjonction) de (?:sel|sodium)))\b/,
  free_cholesterol: /\b(?:cholesterol free|(?:no|zero|free of|sans) cholesterol)\b/,
  low_cholesterol: /\b(?:(?:low|light|lite)(?: in)? cholesterol|faible teneur en cholesterol)\b/,
  high_fibre: /\b(?:(?:high(?: in| source of)?|good source of|rich in) (?:dietary )?fib(?:re|er)s?|(?:dietary )?fib(?:re|er) rich|riche en fibres?)\b/,
  source_fibre: /\b(?:(?:contains|source of) (?:dietary )?fib(?:re|er)s?|source de fibres?)\b/,
  free_sat: /\b(?:(?:no|zero|free of) saturated fats?|saturated fats? free|sans (?:graisses|matieres grasses|acides gras) sature[es]+)\b/,
  low_sat: /\b(?:low(?: in)? saturated fats?|(?:faible teneur|pauvre) en (?:graisses|matieres grasses|acides gras) sature[es]+)\b/,
  free_trans: /\b(?:(?:no|zero|free of) trans fats?(?! added)|trans fats? free|sans acides gras trans)\b/,
  added_trans: /\b(?:(?:no|without) added trans fats?|no trans fats? added)\b/,
  free_fat: /\b(?:(?:no|zero|free of) fats?|(?<!saturated )(?<!trans )fat free|sans (?:matieres? grasses?|graisses?)(?! sature)|0 ?% (?:de )?(?:matieres? grasses?|mg))\b/,
  low_fat: /\b(?:(?:low|light|lite)(?: in)? fat|(?:faible teneur|pauvre) en (?:matieres? grasses?|graisses?)(?! sature))\b/,
  high_protein: new RegExp(high_protein_ko.source+'|'+/\b(?:(?:high(?: in)?|rich in|(?:good|excellent) source of) protein|riche en proteines?|hyperproteine)\b/.source),
  source_protein: /\b(?:(?:source of|contains) protein|source de proteines?)\b/,
  low_energy: new RegExp([low_energy_en,low_energy_fr,low_energy_ko].map(p=>p.source).join('|')),
  free_energy: /\b(?:(?:calorie|energy) free|(?:no|zero|sans) (?:k?cal(?:orie)?s?|energy)|sans apport energetique|(?<![.,])0(?:[.,]0+)? ?k?cal(?:orie)?s?)\b|(?<![가-힣])(?:무|제로) ?(?:열량|칼로리)/,
  low_carbs: /\blow(?: in)? (?:carbs?|carbohydrates?)\b/,
  source_carbs: /\b(?:source of|contains) carbohydrates?\b/,
  low_protein: /\blow(?: in)? protein\b/,
  source_energy: /\bsource of energy\b/,
  high_energy: /\bhigh(?: in)? energy\b/,
  comparison: /\b(?:(?:less|lower|reduced|more|increased)(?: (?:in|added|saturated))? (?:sugars?|fat|salt|sodium|cholesterol|protein|carbs?|carbohydrates?|calories?|energy|fib(?:re|er))|(?:allegee?s?|teneur reduite)(?: en)? (?:sucres?|sel|sodium|matieres grasses|graisses|acides gras|calories)|valeur energetique reduite)\b/,
  micronutrients: /\b(?:high(?: in)?|source (?:of|de)|rich in|contains|riche en) (?:vitamin\w*|minerals?|mineraux|fer|iron|calcium|omega 3|zinc|potassium)\b/,
  other: /\b(?:lactose free|sans lactose|low (?:gi|glycemic index))\b/,
  health: /\b(?:boosts?|supports?|strengthens?|improves?|helps?|maintains?|reduces? the risk of|contributes? to|renforce|soutient|aide|contribue|ameliore|reduit le risque de) (?:the |a |la |le |les |l |your |to |maintain |normal |healthy |build |strong |reduce |lower ){0,5}(?:immun\w*|digest\w*|bones?|os|muscles?|cholesterol|blood (?:sugar|pressure)|heart|coeur|sante|growth|fatigue|health|disease|diabet\w*)\b/,
  disease: /\b(?:cures?|prevents?|treats?|heals?|guerit|previent|traite|soigne) (?:le |les |la |l |type [12] )?(?:diabet\w*|cancers?|hypertension|obesity|obesite|asthma|asthme|arthrit\w*|diseases?|maladies?)\b/,
};
export type Claim = keyof typeof patterns;
// 부정어 다음에 실제 강조가 올 때만 문맥 확인으로 분리한다. 무관한 "not suitable" 등은 제외한다.
const claim_start=Object.values(patterns).map(p=>p.source).join('|');
const context_start=new RegExp(
  '\\b(?:serve with(?:out)?|add to|mix with|prepare with(?:out)?|servir avec|servir sans|ajouter|melanger avec|ne contient pas)\\b'+
  '|(?:'+[low_energy_ko,low_sugar_ko,high_protein_ko].map(p=>p.source).join('|')+')(?: ?(?:식품|제품))?(?:이|가|은|는)? ?아(?:니|닌|닙|님|닐)'+
  '|(?:무 ?(?:가당|설탕|당류|열량|칼로리)|(?:설탕|당류) ?(?:제로|무 ?(?:함유|첨가)))(?: ?(?:식품|제품))?(?:이|가|은|는)? ?아(?:니|닌|닙|님|닐)'+
  '|\\b(?:not|isn t|aren t|n est pas|pas) (?:a |an |un |une )?(?=(?:'+claim_start+'))'
);
export function find_claims(text: string) {
  const found = new Set((Object.keys(patterns) as Claim[]).filter(key=>patterns[key].test(text)));
  if (found.has('high_protein')) found.delete('source_protein');
  if (found.has('high_fibre')) found.delete('source_fibre');
  return found;
}
