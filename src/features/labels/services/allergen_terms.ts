// 2026-12-10 최유진: 알레르기 물질의 나라별 표시 이름.
// 근거
//  - EU 1169/2011 제21조·부속서 II, 집행위 알레르기 고시 2017/C 428/01(2017-07-13): 글루텐 함유 곡류와 견과류는 "구체적인 곡류·견과 이름"(blé, noix 등)으로 밝혀야 한다.
//    "céréales contenant du gluten", "fruits à coque" 같은 분류 이름만으로는 부족하다. 그 밖의 분류(œufs, lait, poisson 등)는 부속서 II의 이름으로 충분하다.
//  - 싱가포르 SFA 가이드: 원재료 목록에 알레르기를 밝히고 "Contains" 문구는 선택. 같은 원칙으로 구체 이름을 쓴다.
// 제품 관리는 한국 표시 대상 22종 이름(밀·호두·오징어·굴 등)으로 등록한다(products/word_check.ts ALLERGENS). 영어 이름도 받는다.

export type AllergenGroup = 'gluten' | 'crustacean' | 'egg' | 'fish' | 'peanut' | 'soy' | 'milk' | 'tree_nut' | 'celery' | 'mustard' | 'sesame' | 'sulphite' | 'lupin' | 'mollusc';
type Term = { group: AllergenGroup; fr: string; sg: string; specific: boolean };

const t = (group: AllergenGroup, fr: string, sg: string, specific = true): Term => ({ group, fr, sg, specific });
// specific=false: 분류 이름만 있는 등록값. 글루텐 곡류·견과류는 이것만으로 라벨을 만들 수 없다(구체 이름 필요).
const table: Record<string, Term> = {
  // 글루텐 함유 곡류
  '밀': t('gluten', 'blé', 'wheat'), '소맥': t('gluten', 'blé', 'wheat'), 'wheat': t('gluten', 'blé', 'wheat'),
  '호밀': t('gluten', 'seigle', 'rye'), 'rye': t('gluten', 'seigle', 'rye'),
  '보리': t('gluten', 'orge', 'barley'), 'barley': t('gluten', 'orge', 'barley'),
  '귀리': t('gluten', 'avoine', 'oats'), 'oats': t('gluten', 'avoine', 'oats'),
  // 고시 9항: 스펠트·호라산은 'wheat'(blé)를 반드시 밝힌다 — 예시 "wheat (spelt)"·"spelt wheat". 부속서 II 불어: "blé (comme épeautre et blé de Khorasan)".
  '스펠트밀': t('gluten', 'blé (épeautre)', 'wheat (spelt)'), 'spelt': t('gluten', 'blé (épeautre)', 'wheat (spelt)'),
  '카무트': t('gluten', 'blé de Khorasan', 'khorasan wheat'), 'kamut': t('gluten', 'blé de Khorasan', 'khorasan wheat'),
  '글루텐': t('gluten', 'céréales contenant du gluten', 'cereals containing gluten', false), 'gluten': t('gluten', 'céréales contenant du gluten', 'cereals containing gluten', false),
  // 갑각류
  '새우': t('crustacean', 'crevette', 'shrimp'), 'shrimp': t('crustacean', 'crevette', 'shrimp'), 'prawn': t('crustacean', 'crevette', 'prawn'),
  '게': t('crustacean', 'crabe', 'crab'), '꽃게': t('crustacean', 'crabe', 'crab'), 'crab': t('crustacean', 'crabe', 'crab'),
  '랍스터': t('crustacean', 'homard', 'lobster'), 'lobster': t('crustacean', 'homard', 'lobster'),
  '크릴': t('crustacean', 'krill', 'krill'), 'krill': t('crustacean', 'krill', 'krill'),
  '갑각류': t('crustacean', 'crustacés', 'crustacean', false), 'crustaceans': t('crustacean', 'crustacés', 'crustacean', false),
  // 알류
  '알류': t('egg', 'œufs', 'egg', false), '난류': t('egg', 'œufs', 'egg', false), '계란': t('egg', 'œufs', 'egg'), '달걀': t('egg', 'œufs', 'egg'),
  '메추리알': t('egg', 'œufs de caille', 'quail egg'), 'eggs': t('egg', 'œufs', 'egg'), 'egg': t('egg', 'œufs', 'egg'),
  // 어류
  '고등어': t('fish', 'maquereau', 'mackerel'), 'mackerel': t('fish', 'maquereau', 'mackerel'),
  '어류': t('fish', 'poisson', 'fish', false), '생선': t('fish', 'poisson', 'fish', false), 'fish': t('fish', 'poisson', 'fish', false),
  // 땅콩·대두·우유
  '땅콩': t('peanut', 'arachide', 'peanut'), 'peanut': t('peanut', 'arachide', 'peanut'), 'peanuts': t('peanut', 'arachide', 'peanut'),
  '대두': t('soy', 'soja', 'soybean'), '콩': t('soy', 'soja', 'soybean'), 'soybean': t('soy', 'soja', 'soybean'), 'soybeans': t('soy', 'soja', 'soybean'), 'soya': t('soy', 'soja', 'soybean'), 'soy': t('soy', 'soja', 'soybean'),
  '우유': t('milk', 'lait', 'milk'), '유제품': t('milk', 'lait', 'milk'), 'milk': t('milk', 'lait', 'milk'), 'milk products': t('milk', 'lait', 'milk'),
  // 견과류(부속서 II의 8종만)
  '호두': t('tree_nut', 'noix', 'walnut'), 'walnut': t('tree_nut', 'noix', 'walnut'), 'walnuts': t('tree_nut', 'noix', 'walnut'),
  '아몬드': t('tree_nut', 'amande', 'almond'), 'almond': t('tree_nut', 'amande', 'almond'), 'almonds': t('tree_nut', 'amande', 'almond'),
  '헤이즐넛': t('tree_nut', 'noisette', 'hazelnut'), 'hazelnut': t('tree_nut', 'noisette', 'hazelnut'),
  '캐슈넛': t('tree_nut', 'noix de cajou', 'cashew'), 'cashew': t('tree_nut', 'noix de cajou', 'cashew'),
  '피칸': t('tree_nut', 'noix de pécan', 'pecan'), 'pecan': t('tree_nut', 'noix de pécan', 'pecan'),
  '브라질너트': t('tree_nut', 'noix du Brésil', 'Brazil nut'), 'brazil nut': t('tree_nut', 'noix du Brésil', 'Brazil nut'),
  '피스타치오': t('tree_nut', 'pistache', 'pistachio'), 'pistachio': t('tree_nut', 'pistache', 'pistachio'),
  '마카다미아': t('tree_nut', 'noix de macadamia', 'macadamia nut'), 'macadamia': t('tree_nut', 'noix de macadamia', 'macadamia nut'),
  '견과류': t('tree_nut', 'fruits à coque', 'tree nuts', false), 'nuts': t('tree_nut', 'fruits à coque', 'tree nuts', false), 'tree nuts': t('tree_nut', 'fruits à coque', 'tree nuts', false),
  // EU만 의무(싱가포르 목록 밖): 셀러리·겨자·참깨·루핀
  '셀러리': t('celery', 'céleri', 'celery'), 'celery': t('celery', 'céleri', 'celery'),
  '겨자': t('mustard', 'moutarde', 'mustard'), 'mustard': t('mustard', 'moutarde', 'mustard'),
  '참깨': t('sesame', 'sésame', 'sesame'), 'sesame': t('sesame', 'sésame', 'sesame'), 'sesame seeds': t('sesame', 'sésame', 'sesame'),
  '루핀': t('lupin', 'lupin', 'lupin'), '루핀콩': t('lupin', 'lupin', 'lupin'), 'lupin': t('lupin', 'lupin', 'lupin'),
  // 연체동물: EU 의무, SG는 어류로 묶어 표시 대상(SFA 안내서 Table 2가 (iv) 어류 항목에 연체동물 포함 · 2026-12-13 확인)
  '오징어': t('mollusc', 'calmar', 'squid'), 'squid': t('mollusc', 'calmar', 'squid'),
  '문어': t('mollusc', 'poulpe', 'octopus'), 'octopus': t('mollusc', 'poulpe', 'octopus'),
  '조개': t('mollusc', 'mollusques bivalves', 'bivalve molluscs', false),
  '바지락': t('mollusc', 'palourde japonaise', 'Manila clam'), 'manila clam': t('mollusc', 'palourde japonaise', 'Manila clam'),
  'clam': t('mollusc', 'palourde', 'clam'), 'clams': t('mollusc', 'palourde', 'clam'),
  '가리비': t('mollusc', 'pétoncle', 'scallop'), 'scallop': t('mollusc', 'pétoncle', 'scallop'), 'scallops': t('mollusc', 'pétoncle', 'scallop'),
  '굴': t('mollusc', 'huître', 'oyster'), 'oyster': t('mollusc', 'huître', 'oyster'),
  '전복': t('mollusc', 'ormeau', 'abalone'), 'abalone': t('mollusc', 'ormeau', 'abalone'),
  '홍합': t('mollusc', 'moule', 'mussel'), 'mussel': t('mollusc', 'moule', 'mussel'),
  '조개류': t('mollusc', 'mollusques', 'molluscs', false), '연체동물': t('mollusc', 'mollusques', 'molluscs', false), '연체류': t('mollusc', 'mollusques', 'molluscs', false),
  'molluscs': t('mollusc', 'mollusques', 'molluscs', false), 'mollusks': t('mollusc', 'mollusques', 'molluscs', false),
  // 총 SO₂ 농도 조건은 ingredient_law에서 별도 확인한다. FR은 10 mg/kg 또는 10 mg/L 초과, SG는 10 mg/kg 이상.
  '아황산류': t('sulphite', 'sulfites', 'sulphite'), '아황산염': t('sulphite', 'sulfites', 'sulphite'), '이산화황': t('sulphite', 'anhydride sulfureux', 'sulphur dioxide'),
  'sulphite': t('sulphite', 'sulfites', 'sulphite'), 'sulfite': t('sulphite', 'sulfites', 'sulphite'), 'sulphites': t('sulphite', 'sulfites', 'sulphite'), 'sulfites': t('sulphite', 'sulfites', 'sulphite'),
  'sulphur dioxide': t('sulphite', 'anhydride sulfureux', 'sulphur dioxide'), 'sulfur dioxide': t('sulphite', 'anhydride sulfureux', 'sulphur dioxide'),
};
// 2026-12-13: 라벨 문구에 실제로 나오는 나라별 이름(mackerel·squid·calmar 등). 번역문 알레르기 검사(ai_checks.ts)가 이 이름도 그 분류로 알아보게 한다.
export const local_names_by_group: Record<string, string[]> = Object.values(table).reduce((acc, term) => { for (const n of [term.fr, term.sg]) if (!(acc[term.group] ??= []).includes(n)) acc[term.group].push(n); return acc; }, {} as Record<string, string[]>);
// 등록값 → 분류·나라별 이름. 모르는 이름이면 null.
export function allergen_term(raw: string): Term | null { return table[raw.normalize('NFC').trim().toLowerCase()] ?? null; }
// 원문 별칭별 중복을 제외한 개별 원료명. 상위 분류(어류·견과류 등)는 포함하지 않는다.
export const specific_terms = [...new Map(Object.values(table).filter(t => t.specific).map(t => [t.sg, t])).values()];
// 교차접촉과 직접 함유에 영문 등록값이 섞여도 제품 관리 원문은 보존하고, 한국어 뜻만 구체 이름으로 표시한다.
const korean_terms = Object.entries(table).filter(([key]) => /[가-힣]/.test(key));
export function korean_name(raw: string): string {
  if (/[가-힣]/.test(raw)) return raw;
  const term = allergen_term(raw);
  return term ? korean_terms.find(([, other]) => other.fr === term.fr && other.specific === term.specific)?.[0] ?? raw : raw;
}
// 등록값에 기대지 않을 때(AI 후보 등) 쓰는 부속서 II의 분류 이름.
export const group_name: Record<'fr' | 'sg', Record<AllergenGroup, string>> = {
  fr: { gluten: 'céréales contenant du gluten', crustacean: 'crustacés', egg: 'œufs', fish: 'poisson', peanut: 'arachide', soy: 'soja', milk: 'lait', tree_nut: 'fruits à coque', celery: 'céleri', mustard: 'moutarde', sesame: 'sésame', sulphite: 'sulfites', lupin: 'lupin', mollusc: 'mollusques' },
  sg: { gluten: 'cereals containing gluten', crustacean: 'crustacean', egg: 'egg', fish: 'fish', peanut: 'peanut', soy: 'soybean', milk: 'milk', tree_nut: 'tree nuts', celery: 'celery', mustard: 'mustard', sesame: 'sesame', sulphite: 'sulphite', lupin: 'lupin', mollusc: 'molluscs' },
};
// 분류 이름만으로는 라벨에 쓸 수 없는 분류(부속서 II가 구체 이름을 나열).
export const needs_specific_name = (group: string): boolean => group === 'gluten' || group === 'tree_nut';
// 등록값 하나의 표시 이름. 분류 이름만 있는 글루텐·견과류는 null(구체 이름 필요).
export function local_name(raw: string, country: 'fr' | 'sg'): string | null {
  const term = allergen_term(raw);
  if (!term || (!term.specific && needs_specific_name(term.group))) return null;
  return term[country];
}
const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/œ/g, 'oe').replace(/Œ/g, 'OE').toLowerCase();
// 2026-12-10(2단계): 원재료 이름에 이미 같은 물질 이름이 다른 표기로 있으면(Soy sauce의 soy 등) 덧붙이지 않는다. 표시 이름 → 같은 뜻으로 인정할 표기.
const variants: Record<string, string[]> = { soybean: ['soy', 'soya', 'soya bean','soy bean'], peanut: ['groundnut'], sulphite: ['sulfite'], 'sulphur dioxide': ['sulfur dioxide'], egg: ['eggs'], milk: ['dairy milk'], shrimp:['prawn'], prawn:['shrimp'], oats:['oat'] };
export const name_variants = (name: string): string[] => [name, ...(variants[name] ?? [])];
// 원재료 문구 안에서 알레르기 이름을 찾는다(대소문자·악센트·œ/oe·복수 s 무시, 낱말 경계). 찾으면 [시작, 끝] 글자 위치.
export function find_term(text: string, name: string): [number, number] | null {
  // 위치를 원문 그대로 쓰려고 글자 하나씩 정규화해 비교한다(œ는 두 글자로 늘어나므로 글자 단위로 맞춘다).
  const units: { s: string; i: number }[] = [];
  for (let i = 0; i < text.length; i++) for (const c of strip(text[i])) units.push({ s: c, i });
  const hay = units.map(u => u.s).join('');
  // 단수 œuf와 복수 œufs 모두 허용한다. 메추리알은 별개 원료로 유지한다.
  const needle = strip(name).replace(/^oeufs\b/, 'oeuf');
  // 호두(noix)와 캐슈넛(noix de cajou)처럼 개별 이름에 다른 이름을 포함하는 경우를 구별한다.
  const before = needle === 'egg' || needle === 'eggs' ? '(?<!quail\\s+)'
    : needle === 'wheat' ? '(?<!khorasan\\s+)' : '';
  const after = needle === 'noix' ? '(?!\\s+(?:de\\s+(?:cajou|pecan|macadamia|coco)|du\\s+bresil)\\b)'
    : needle === 'ble' ? '(?!\\s+(?:de\\s+khorasan\\b|\\(epeautre\\)))'
    : needle === 'wheat' ? '(?!\\s+\\(spelt\\))'
    : needle === 'oeuf' ? '(?!\\s+de\\s+caille\\b)' : '';
  const pattern = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/^oeuf /,'oeufs? ');
  const re = new RegExp(`(?<![\\p{L}])${before}${pattern}s?(?![\\p{L}])${after}`, 'u');
  const m = re.exec(hay);
  if (!m) return null;
  const first = units[m.index], last = units[m.index + m[0].length - 1];
  return [first.i, last.i + 1];
}
