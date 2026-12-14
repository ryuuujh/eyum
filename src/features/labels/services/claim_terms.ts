// 영양표 자체·연락처·제조일은 상품의 강조 문구로 읽지 않는다. 같은 줄에서도 '무첨가'와 '무함유'는 구분한다.
export type ClaimRow = {key: string; text?: string | null};
export function claim_parts(rows: readonly ClaimRow[]) {
  const direct:string[]=[], ambiguous:string[]=[];
  for (const r of rows) {
    if (!['product_name','precaution','instructions','storage','ingredients'].includes(r.key)) continue;
    for (const line of (r.text??'').split(/[;!?\n]|[,.](?=\s|$)/)) {
      const text=line.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[’'\s‐‑‒–—−-]+/g,' ');
      // 조리 예시 속 다른 식품·원재료 수식어나 부정문을 완제품의 강조로 단정하지 않는다.
      if(r.key==='ingredients'||/\b(?:not|isn t|aren t|n est pas|ne contient pas|serve with|add to|mix with|prepare with|servir avec|ajouter|melanger avec)\b/.test(text)) ambiguous.push(text);
      else direct.push(text);
    }
  }
  return {direct:direct.join('\n'),ambiguous:ambiguous.join('\n')};
}
export function claim_text(rows: readonly ClaimRow[]) {
  return claim_parts(rows).direct;
}

// 명시적 표현에 한해 검사한다. 영문 병기와 프랑스어의 곡절·생략부호·비분리 하이픈도 정규화한다.
const patterns = {
  free_sugar: /\b(?:(?:no|zero|(?<![.,])0 ?(?:%|g)) sugars?(?! added)|sugars? free|free of sugars?|(?:sans|zero|(?<![.,])0 ?(?:%|g)) (?:de )?sucres?(?! ajoute))\b/,
  low_sugar: /\b(?:(?:low|lite|light)(?: in)? sugars?|(?:faible teneur|pauvre) en sucres?)\b/,
  added_sugar: /\b(?:(?:no|zero|without|(?<![.,])0 ?(?:%|g)) added sugars?|no sugars? added|(?:sans|zero|(?<![.,])0 ?(?:%|g)) (?:de )?(?:sucres? ajoutes?|ajout de sucres?|adjonction de sucres?))\b/,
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
  high_protein: /\b(?:(?:high(?: in)?|rich in|(?:good|excellent) source of) protein|riche en proteines?|hyperproteine)\b/,
  source_protein: /\b(?:(?:source of|contains) protein|source de proteines?)\b/,
  low_energy: /\b(?:(?:low|light|lite)(?: in)? (?:energy|calories?)|faible valeur energetique|pauvre en calories)\b/,
  free_energy: /\b(?:(?:calorie|energy) free|(?:no|zero|sans) calories?|sans apport energetique)\b/,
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
export function find_claims(text: string) {
  const found = new Set((Object.keys(patterns) as Claim[]).filter(key=>patterns[key].test(text)));
  if (found.has('high_protein')) found.delete('source_protein');
  if (found.has('high_fibre')) found.delete('source_fibre');
  return found;
}
