// 확인된 영문 제품명과 한국어 식품유형 양쪽으로 검토할 수 있는 표현만 연결한다.
// 분류 코드·세율·함량을 정하는 표가 아니다. 제품군이 같아도 개별 조건은 계속 확인한다.
type Expression = {
  food_type: RegExp;
  product: RegExp;
  tariff: RegExp;
  // 가공 방식이나 범위가 다른 하위 품목까지 같은 표현으로 묶지 않는다.
  compatible: (name: string, official: string, food_type: string) => boolean;
};

const expressions: Expression[] = [
  {
    food_type: /^(?:면류|조리면|즉석면|숙면|건면|건조면|생면|국수|파스타)$/,
    product: /\b(?:noodles?|spaghetti|macaroni)$/,
    tariff: /^(?:(?:un)?cooked |dried, prepared )?pasta(?:, cooked or otherwise prepared)?$/,
    compatible: (name, official, type) => {
      if (!/^(?:uncooked pasta,|dried, prepared pasta(?:[ ,(]|$)|pasta, cooked or otherwise prepared(?:[ ,(]|$))/.test(official)) return false;
      if (/\b(?:stuffed|filled|vermicelli)\b/.test(name)) return false;
      if (official.startsWith("dried")) return type !== "생면" && /\bdried\b/.test(name) && /\b(?:pre-?cooked|cooked|prepared)\b/.test(name);
      if (type === "즉석면" || /\binstant\b/.test(name)) return false;
      if (official.startsWith("uncooked")) return !/^(조리면|숙면)$/.test(type) && !/\b(?:pre-?cooked|cooked)\b/.test(name);
      return !/^(건면|건조면|생면)$/.test(type) && /\b(?:pre-?cooked|cooked)\b/.test(name) && !/\b(?:dried|uncooked)\b/.test(name);
    },
  },
  {
    food_type: /^(?:토마토|토마토가공품|채소가공품|과채가공품)$/,
    product: /\btomato (?:wedges|pieces|slices|chunks|cubes)$/,
    tariff: /^(?:(?:un)?peeled )?tomatoes(?:,? whole or in pieces)?$/,
    compatible: (name, official) => {
      const match = /^(?:(unpeeled|peeled) )?tomatoes,? whole or in pieces\b/.exec(official);
      return !!match && (!match[1] || name.split(" ").includes(match[1]));
    },
  },
  {
    food_type: /^감자(?:그라탱|그라탕|가공품)$/,
    product: /\bpotato (?:gratin|bites|wedges|croquettes)$/,
    tariff: /^(?:frozen )?potatoes(?:,? prepared or preserved(?: otherwise than by vinegar or acetic acid)?(?:, frozen)?)?$/,
    compatible: (name, official) => !/\bsweet[ -]?potato\b/.test(name) &&
      /^(?:frozen )?potatoes,? prepared or preserved(?:,| otherwise| other than|$)/.test(official) &&
      (!/\bfrozen\b/.test(official) || /\bfrozen\b/.test(name)),
  },
  {
    food_type: /^(?:과일주스|과채주스|과실주스|감귤류주스)$/,
    product: /\b(?:lemon|lime|orange|grapefruit) juice$/,
    tariff: /^single citrus fruit juice$/,
    compatible: (name, official) => {
      if (!official.startsWith("single citrus fruit juice,") || /\b(?:blend|concentrate|mixed|cocktail)\b/.test(name)) return false;
      const fruits = name.match(/\b(?:lemon|lime|orange|grapefruit)\b/g);
      if (fruits?.length !== 1) return false;
      const exclusion = official.split(/\b(?:excl|excluding|except|other than|without)\b/).slice(1).join(" ");
      return !exclusion.split(/[^a-z]+/).includes(fruits[0]);
    },
  },
  {
    food_type: /^(?:과일|과실|과채|감귤류)(?:펄프|과육|가공품)$/,
    product: /\b(?:grapefruit|orange|lemon|lime) pulp$/,
    tariff: /^citrus fruits?$/,
    compatible: (name, official) => {
      if (/^citrus fruits?,? prepared or preserved(?:,|$)/.test(official)) return true;
      if (!/^citrus fruit (?:not )?containing added sugar or other sweetening matter or spirit prepared or preserved\b/.test(official)) return false;
      return !(/\bsweetened\b/.test(name) && official.includes("not containing"));
    },
  },
  {
    food_type: /^(?:마테차|침출차|혼합침출차)$/,
    product: /\bmate (?:leaf )?infusion$/,
    tariff: /^preparations? with (?:a )?basis of (?:tea or )?mate$/,
    compatible: (_, official) => /^preparations? with (?:a )?basis of (?:tea or )?mate(?: *\(|$)/.test(official),
  },
];

function clean(text: string) {
  return text.toLowerCase().replace(/é/g, "e").replace(/\s+/g, " ").trim();
}

function product_head(text: string) {
  return clean(text).split(/\s+(?:with|containing)\s+/)[0].trim();
}

// 원문 인용·수치·제외 검증이 끝난 review 제안만 받는다. 인용도 제품명의 끝까지
// 포함해야 한다. 예를 들어 'potato wedges seasoning'에서 'potato wedges'만 뽑을 수 없다.
export function related_product_type(food_type: string, name_en: string, product_quote: string, quote: string, official: string) {
  const product = product_head(name_en);
  const cited = product_head(product_quote);
  const tariff = clean(quote);
  const source = clean(official);
  const type = food_type.replace(/\s+/g, "");
  if (!(" " + product).endsWith(" " + cited) || !source.startsWith(tariff)) return false;
  if (/[,&+;/]|\b(?:and|or|for|without|except|not|no|flavou?r(?:ed)?|extract|powder|seasoning|sauce|mix|soup|imitation)\b/.test(product)) return false;
  return expressions.some(rule => rule.food_type.test(type) && rule.product.test(cited) &&
    rule.tariff.test(tariff) && rule.compatible(product, source, type));
}
