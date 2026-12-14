// @ts-expect-error -- Node.js 직접 실행 테스트용 확장자
import { allergen_term, find_term, name_variants, specific_terms } from './allergen_terms.ts';

type Country = 'fr' | 'sg';
type Term = (typeof specific_terms)[number];
// 성분 하나와 식별 가능한 가공 형태만 대조한다. 단일 글자를 부분 검색하면 메밀·밀봉·가게 등도 걸린다.
const forms = [
  { ko: /(?:분말|가루|파우더)$/, sg: /\b(?:powder(?:ed)?|flour|meal|ground|dust)\b/i, fr: /\b(?:poudre|farine|moulu[e]?)\b/i },
  { ko: /(?:오일|기름|유)$/, sg: /\boil\b/i, fr: /\bhuile\b/i },
  { ko: /소스$/, sg: /\bsauce\b/i, fr: /\bsauce\b/i },
  { ko: /(?:추출물|추출액|엑기스|엑스)$/, sg: /\bextract\b/i, fr: /\bextrait\b/i },
];
const aliases: Record<string,string> = { 크랩:'게', 대게:'게', 밀크:'우유', 캐슈:'캐슈넛' };
function identity(raw: string) {
  const name = raw.normalize('NFC').trim().replace(/\s+/g,'').replace(/^(?:전지|탈지)?분유$/,'우유분말');
  const exact = allergen_term(raw);
  const form = exact ? undefined : forms.find(f=>f.ko.test(name));
  const stem = (form ? name.replace(form.ko,'') : name)
    .replace(/^(?:볶은|구운|건조|동결건조|건|탈지|전지|농축|훈제|생|분쇄)/,'')
    .replace(/(?:추출|농축|단백질|단백|조미|맛|건조|살)$/,'');
  const term = exact ?? allergen_term(aliases[stem] ?? stem);
  if (!term?.specific || term.group==='sulphite') return null;
  return { term, form };
}
const names = (t:Term,country:Country) => country==='fr'
  ? [t.fr]
  : t.fr==='crevette'?['shrimp','prawn']:t.sg==='oats'?['oat','oats']:name_variants(t.sg);
const mentions = (text:string, t:Term, country:Country) => names(t,country).some(n=>find_term(text,n)!==null);
const distinct = [...new Map(specific_terms.filter(t=>t.group!=='sulphite').map(t=>[t.fr,t])).values()];

// 다른 원료명에 등록명을 괄호로 추가해도 잘못된 원료명은 그대로 남는다.
// 새우와 게처럼 같은 분류에 속하거나 우유와 땅콩처럼 분류가 달라도 원문과 비교한다.
export function ingredient_substitution(source:string, target:string, country:Country, back?:string) {
  const expected=identity(source);
  if (!expected) return null;
  const {term,form}=expected;
  const other=distinct.find(t=>t.fr!==term.fr && mentions(target,t,country));
  if (other) return source + ': 다른 알레르기 원료명(' + other[country] + ')으로 변경됨';
  const reversed=back ? identity(back) : null;
  if (reversed && reversed.term.fr!==term.fr) return source + ': 역번역의 원료명이 다름(' + back + ')';
  // 단일 분말류의 재료가 빠져도 뒤에서 등록명을 덧붙이므로 재료명과 형태를 각각 확인한다.
  // '밀가루 → flour (wheat)'처럼 곡물명만 뒤에 따로 명시하는 기존 표기는 유지한다.
  if (form && !mentions(target,term,country) && term.group!=='gluten')
    return source + ': 번역에 원료명(' + term[country] + ') 확인 필요';
  if (form && !form[country].test(target)) return source + ': 번역의 가공 형태 확인 필요(' + target + ')';
  if (form && reversed?.form && reversed.form!==form) return source + ': 역번역의 가공 형태가 다름(' + back + ')';
  return null;
}

// 해당 원료명을 다시 입력했을 때만 미적용 AI 후보의 오류를 해소한다. 원산지·수치 등 다른 오류는 그대로 둔다.
export function ingredient_corrected(source:string, text:string, country:Country) {
  const expected=identity(source);
  if (!expected) return false;
  return text.split(/[,;:\n/[\]]/).some(part=>mentions(part,expected.term,country)
    && !ingredient_substitution(source,part,country));
}
