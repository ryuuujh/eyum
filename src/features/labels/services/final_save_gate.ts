// 12/8 박진혁(발견 사항 35): 미완성 라벨의 "최종 저장"(HOME 완료 처리의 근거) 차단 기준.
// 새 법령 기준을 만들지 않는다 — 이미 화면의 "라벨 검토 결과 · 조치 필요"(review_display.label_review_result)에 있는 항목과 라벨 필수 사항 빈 칸·입력 오류 중
// "라벨에 실제로 찍힐 문구가 비었거나 번역되지 않았거나 번역 의미가 불확실한 것"만 최종 저장을 막는다. 임시저장·미리보기·검토용 출력·실규격 PDF 차단 정책은 이 기준과 무관하다(바꾸지 않음).
// ★ 이 검사는 클라이언트(화면·저장 세션)에서만 한다. 저장 RPC(label_work_save)에는 서버 검증이 없어(SQL 변경 금지) API를 직접 부르는 우회는 막지 못한다.
// ★ 저장은 확인 담당자 기록일 뿐 법적 적합성 확정이 아니다(출력 모델 legal_approval·print_ready는 계속 false).
import type { label_review_result } from './review_display';
import type { AllergenSummary } from './ai_translation';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { allergen_groups_in, target_allergen_groups } from './ai_checks.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { country_group } from './allergen_review.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { local_name, group_name, specific_terms, find_term, name_variants, type AllergenGroup } from './allergen_terms.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { direct_ingredient, direct_ingredient_spans } from './allergen_statements.ts';

type Result = ReturnType<typeof label_review_result>;
export type FinalBlocker = { id: string; title: string; lines: string[] };

// 최종 저장을 막는 조치 항목(label_review_result.action의 id):
//  translate 현지어 번역 필요(제품 관리 원문이 한국어·타 언어로 남음, 직접 입력 주의 문구의 미번역·번역 실패·미승인)
//  pending 라벨 문구 확인 필요(보류·미입력인 필수 문구 줄. 조리 방법·외박스 보관 방법 같은 조건부 항목과 선택 항목인 주의 문구는 이미 제외돼 있음)
//  product_values 제품 수치 확인 필요(내용량 등 제품 수치 줄이 비어 있음. 제품 관리 API 미제공 "연동 대기" 줄은 이미 제외돼 있음)
//  ai_check AI 번역 확인 필요(번역이 불확실하거나 의미 검증에서 어긋난 줄 — 해결되지 않은 번역 의미 변조 포함)
//  input_errors 라벨 필수 사항 입력 오류(날짜 순서·사업자 소재국 등 명확한 오류)
//  allergen_omitted 제품 관리에 "명시적으로 확인·등록된" 직접 함유 알레르기(이 나라 표시 목록에 있는 분류)가 라벨 알레르기 문구에 없음(12/8 추가 · 아래 registered_allergen_omissions)
export const final_blocking_action_ids = ['translate', 'pending', 'product_values', 'ai_check', 'input_errors'] as const;
// 의도적으로 막지 않는 조치 항목(화면에는 계속 "조치 필요"로 보인다 — 정책 결정 전까지 막지 않음):
//  product_fields 제품 관리 미확인 항목(라벨 문구와 직접 연결되지 않는 것이 섞여 있음), nutrition_held 영양 계산 보류(영양표 의무는 품목·면제 조건 확인 필요),
//  allergen_check 알레르기 확인 필요(교차접촉 미확인 등 — 12/9: 원재료명 기반 누락 의심은 아래 allergen_suspected로 따로 막는다)
export const final_nonblocking_action_ids = ['product_fields', 'nutrition_held', 'allergen_check'] as const;
// 12/8 보완 — 같은 세 항목을 다시 나눠 본 결과(8가지 상황과 현재 처리):
//  1 라벨에 영향 없는 제품 관리 미확인 → 비차단.
//  2 필수 문구와 연결된 미확인 원자료(원재료·제품명·내용량·보관 등) → 그 원자료로 채우는 라벨 줄이 비거나 보류가 되므로 pending/product_values/translate로 이미 차단됨(product_fields 자체는 비차단).
//  3 영양표 적용 의무 미확정 / 4 적용 영양표의 필수값 누락 → 현재 구분할 수 없다: 영양표 적용 여부(품목·면제·제공량)를 시스템이 판정하지 않고 영양표는 전부 표시되거나 전부 보류된다. **정책 결정 필요**(그래서 nutrition_held는 비차단).
//  5 원재료명만 근거로 한 알레르기 의심 → 12/9(발견 사항 49 · 채주현 PR #40 수정 요청)부터 **차단**(allergen_suspected). 함유를 확정하는 것이 아니라 "제품 관리에서 확인되지 않음"을 막는다. 풀리는 조건: 제품 관리에 같은 분류의 알레르기 등록(원재료 확인된 구성품). "해당 없음" 확인은 제품 관리에 원재료별 해당 없음 표현이 없어 팀 협의 필요.
//  6 명시 등록 알레르기가 라벨 문구에 반영되지 않음 → 차단(allergen_omitted).
//  7 해결되지 않은 함유·교차접촉 의미 변조 → 알레르기 줄이 "보류"가 되어 pending으로 차단(사용자가 줄을 직접 확인·수정하면 해제).
//  8 일반 참고·법령 적용 조건 검토 → 비차단.

// 12/8(발견 사항 35): 명시적으로 등록·확인된 직접 함유 알레르기가 라벨 알레르기 줄에 "직접 함유"로 표시돼 있는지 본다(원재료명 기반 "의심"은 대상이 아니다).
// direct = allergen_summary().direct. 등록(via 'registered') + 원재료 확인됨(confirmed) + 이 나라 표시 목록(listed)인 분류만 본다. 줄 문구가 비어 있으면(이미 보류로 차단) 건너뛴다.
// 단어가 문구에 "있는지"만 보면 May contain fish·No fish·Sans poisson 같은 혼입 가능성·미함유 표현도 통과하므로, 표시 뜻을 아래처럼 나눈다.
//  - 문구를 문장(마침표·세미콜론·줄바꿈·" / ")으로 나누고, 문장 안은 표지어(함유 / 혼입 가능성·교차접촉 / 미함유)로 구간을 나눈다. 알레르기 분류는 자기 구간의 표지어에 따라 판단한다(문장 전체가 아님):
//    "Contains fish, may contain milk." → 어류=직접 함유, 우유=혼입 가능성.
//  - 직접 함유로 인정: 직접 함유 구간(Contains·Contient·함유)에 있는 분류. 직접 함유 구간 밖에서 미함유 표지가 같은 분류에도 붙으면 모순으로 본다.
//  - 확실하지 않은 표현(표지어 없이 이름만 있음 등)도 직접 함유로 인정하지 않고 확인 필요로 막는다.
// ★ 한국어·영어·프랑스어 표지어와 분류 낱말을 쓰는 **키워드 방식**이다. 완전한 자연어 의미 검증이나 법령 적합성 검증이 아니며, 표지어 목록에 없는 표현은 "확실하지 않음"으로 막힌다(허용 쪽으로 열리지 않음).
type Allergen_mode = 'direct' | 'cross' | 'negative' | 'none';
const Lb = '(?<![\\p{L}])', Rb = '(?![\\p{L}])';
const marker_re = new RegExp([
  `(?<negative>${Lb}(?:(?:does|do)(?:\\s+not|n['’]t)\\s+contain|not\\s+contain|contains?\\s+no|free\\s+(?:of|from)|without|no|ne\\s+contien(?:t|nent)\\s+pas(?:\\s+(?:de|d['’]))?|sans|pas\\s+de|exempt\\s+de)${Rb}|없음|미함유|불포함|(?:포함|함유)하지\\s*않)`,
  `(?<cross>${Lb}(?:(?:may|might|can|could)\\s+contain|traces?\\s+of|peu(?:t|vent)\\s+contenir|contient\\s+des\\s+traces|traces?\\s+(?:éventuelles?\\s+)?d(?:e|['’])|cross[- ]?contact(?:amination)?|facility|facilities|atelier|workshop)${Rb}|교차\\s*접촉|혼입|같은\\s*시설|시설에서)`,
  `(?<direct>${Lb}(?:contains?|contient|contiennent)${Rb}|함유|포함)`,
].join('|'), 'giu');
export type Allergen_clause_groups = Record<Allergen_mode, Set<string>>;
// "X-free"·"X free"·"어류 없음"처럼 분류 낱말 뒤에 붙는 미함유 표현은 앞에 오는 표현으로 바꿔 같은 방식으로 본다.
const normalize_negation = (text: string): string => text.normalize('NFC')
  .replace(/([\p{L}]+)[\s‐‑‒–—−-]+free(?![\p{L}])(?!\s+(?:of|from)(?![\p{L}]))/giu, 'no $1').replace(/([가-힣A-Za-z]+)\s*(없음|미함유|불포함)/gu, '없음 $1');
type AllergenClauses = Record<Allergen_mode, string[]>;
function allergen_clauses(text: string): AllergenClauses {
  const out: AllergenClauses = { direct: [], cross: [], negative: [], none: [] };
  for (const sentence of normalize_negation(text).split(/[.;\n]+|\s\/\s/u)) {
    let mode: Allergen_mode = 'none', cursor = 0;
    const take = (end: number) => { if (cursor < end) out[mode].push(sentence.slice(cursor, end)); };
    for (const m of sentence.matchAll(marker_re)) {
      take(m.index!);
      mode = m.groups!.negative ? 'negative' : m.groups!.cross ? 'cross' : 'direct';
      cursor = m.index! + m[0].length;
    }
    take(sentence.length);
  }
  return out;
}
function clause_groups(clauses: AllergenClauses, country?: 'fr' | 'sg'): Allergen_clause_groups {
  const out: Allergen_clause_groups = { direct: new Set(), cross: new Set(), negative: new Set(), none: new Set() };
  for (const mode of Object.keys(out) as Allergen_mode[]) {
    for (const text of clauses[mode]) {
      for (const group of [...allergen_groups_in(text), ...target_allergen_groups(text)]) {
        out[mode].add(country ? country_group(group, country) : group);
      }
    }
  }
  return out;
}
export function allergen_clause_groups(text: string): Allergen_clause_groups {
  return clause_groups(allergen_clauses(text));
}

type RegisteredGroup = { group: string; listed: boolean; sources: { via: string; confirmed: boolean; raw?: string }[] };
// 같은 분류여도 모든 등록 성분명을 확인한다. AI 추정·미확정 원재료는 제외한다.
// 이름 정보가 없는 구버전 입력에서는 분류 검사를 유지한다.
function registered_names(g: RegisteredGroup, country?: 'fr' | 'sg'): (string | null)[] {
  if (!g.listed) return [];
  return [...new Set(g.sources.filter(s => s.via === 'registered' && s.confirmed)
    .map(s => s.raw && country ? local_name(s.raw, country) : null))];
}
function mentions(text: string, name: string, country: 'fr' | 'sg'): boolean {
  const variants = country === 'sg' ? name_variants(name) : [name];
  return variants.some(n => find_term(text, n) !== null);
}
// 'No crab'은 새우 미함유를 뜻하지 않는다. 구체 이름을 제외한 뒤에도 남는
// 'No crustaceans'·'Sans fruits à coque' 등 총칭만 전체 분류의 부정으로 본다.
function negative_groups(clauses: AllergenClauses, country: 'fr' | 'sg'): Set<string> {
  if (!clauses.negative.length) return new Set();
  const negative = clauses.negative.map(text => {
    for (const term of specific_terms) {
      const name = term[country];
      if (name === group_name[country][term.group]) continue;
      let hit;
      while ((hit = find_term(text, name))) text = text.slice(0, hit[0]) + ' ' + text.slice(hit[1]);
    }
    // 무유당 주장은 우유 미함유, 글루텐 프리 주장은 곡물 자체의 미함유를 의미하지 않는다.
    return text.replace(/\b(?:lactose|gluten)\b/giu, ' ');
  });
  return clause_groups({ direct: [], cross: [], none: [], negative }, country).negative;
}
// 저장 당시 문구에는 지금 등록된 목록의 일부가 빠져 있을 수 있다. 현재 원자료의 목록과 대조하되
// 자유 서술 교차접촉은 기존 번역 검사를 유지한다. 직접 함유·부정문으로 바뀐 항목은 혼입 경고로 인정하지 않는다.
export function cross_contact_omission_lines(summary: Pick<AllergenSummary, 'cross'>, row_text: string | null | undefined, country: 'fr' | 'sg'): string[] {
  const expected = new Map(summary.cross.flatMap(c => c.items?.map(i => [i.name, i.group] as const) ?? []));
  if (!expected.size) return [];
  const clauses = allergen_clauses(row_text ?? ''), negative = negative_groups(clauses, country);
  return [...expected].flatMap(([name, group]) => {
    const present = (mode: Allergen_mode) => clauses[mode].some(s => mentions(s, name, country));
    if (!present('cross')) return ['등록한 혼입 가능 성분(' + name + ')이 혼입 문구에 없음 · 교차접촉 원문과 대조 필요'];
    if (present('direct') || present('negative') || negative.has(group)) return ['혼입 가능 성분(' + name + ')이 직접 함유 또는 미함유로도 표시됨 · 교차접촉 원문과 대조 필요'];
    return [];
  });
}
export type AllergenOmission = { group: string; label: string; reason: 'omitted' | 'not_direct' | 'contradiction' | 'unclear' };
export const omission_reason_text: Record<AllergenOmission['reason'], string> = {
  omitted: '라벨 알레르기 문구에 없음',
  not_direct: '직접 함유가 아니라 혼입 가능성·교차접촉·미함유 표현으로만 표시됨',
  contradiction: '직접 함유 표시와 미함유 표현이 함께 있어 모순',
  unclear: '직접 함유 표현(Contains·Contient·함유) 없이 이름만 있어 함유 여부가 확실하지 않음',
};
// country를 주면 문구에서 찾은 분류를 그 나라 분류로 맞춘다(SG: "Contains: squid."의 연체동물 → 어류, 2026-12-13).
export function allergen_omission_details(direct: RegisteredGroup[], row_text: string | null | undefined, label: (group: string) => string, country?: 'fr' | 'sg'): AllergenOmission[] {
  const text = (row_text ?? '').trim();
  if (!text && country !== 'sg') return [];
  const clauses = allergen_clauses(text), found = clause_groups(clauses, country), out: AllergenOmission[] = [];
  const broad_negative = country ? negative_groups(clauses, country) : found.negative;
  for (const g of direct) {
    for (const name of registered_names(g, country)) {
      // 직접 함유와 혼입 가능 구간을 구분한다. FR의 'Peut contenir : noix.'는 아몬드 직접 함유와 모순되지 않는다.
      const present = (mode: Allergen_mode) => name && country
        ? clauses[mode].some(s => mentions(s, name, country))
        : found[mode].has(g.group);
      const negative = broad_negative.has(g.group) || present('negative');
      const reason: AllergenOmission['reason'] | null = present('direct') ? (negative ? 'contradiction' : null)
        : negative || present('cross') ? 'not_direct' : present('none') ? 'unclear' : 'omitted';
      if (reason) out.push({ group: g.group, label: label(g.group) + (name ? ' (' + name + ')' : ''), reason });
    }
  }
  return out;
}
// 호환: 라벨 이름 목록만 필요한 호출용.
export const registered_allergen_omissions = (direct: Parameters<typeof allergen_omission_details>[0], row_text: string | null | undefined, label: (group: string) => string, country?: 'fr' | 'sg'): string[] => allergen_omission_details(direct, row_text, label, country).map(o => o.label);
// 차단 사유 줄(사용자에게 보이는 문구): "어류: 직접 함유가 아니라 …"
export const allergen_omission_lines = (direct: Parameters<typeof allergen_omission_details>[0], row_text: string | null | undefined, label: (group: string) => string, country?: 'fr' | 'sg'): string[] => allergen_omission_details(direct, row_text, label, country).map(o => `${o.label}: ${omission_reason_text[o.reason]}`);
// FR에서는 직접 함유 알레르기를 원재료 줄 안에서만 밝힌다. 알레르기 줄(혼입 가능 문구)에는
//  직접 함유 이름이 없는 것이 정상이므로 "omitted"는 보지 않고, 직접 함유를 혼입 가능·미함유로 적은 모순(not_direct·contradiction·unclear)만 막는다.
export const allergen_line_conflicts = (direct: Parameters<typeof allergen_omission_details>[0], row_text: string | null | undefined, label: (group: string) => string, country?: 'fr' | 'sg'): string[] =>
  allergen_omission_details(direct, row_text, label, country).filter(o => o.reason !== 'omitted').map(o => `${o.label}: ${omission_reason_text[o.reason]}`);
// 2026-12-10(최유진): FR은 알레르기를 "Contient" 줄이 아니라 원재료 목록 안 강조로 밝힌다(EU 1169/2011 제21조). 그래서 FR의 누락 검사는 원재료 줄을 본다.
// 등록·확인된 직접 함유 성분은 각각 원재료 줄에 강조되어야 한다.
// 직접 수정 후 복원한 강조도 최종 문구에서 해당 이름과 정확히 일치해야 한다. 혼입·미함유 구간은 제외한다.
type EmphasisRow = { text: string; status: string; emphasis?: { start: number; end: number }[] } | undefined;
export function fr_ingredient_emphasis_lines(direct: RegisteredGroup[], ingredients: EmphasisRow, label: (group: string) => string): string[] {
  if (!ingredients || !ingredients.text.trim()) return [];
  const out: string[] = [];
  for (const g of direct) {
    for (const specific of registered_names(g, 'fr')) {
      const name = specific ?? group_name.fr[g.group as AllergenGroup] ?? g.group;
      const spans=direct_ingredient_spans(ingredients.text,name);
      if (spans.length && spans.every(hit=>ingredients.emphasis?.some(e=>e.start===hit.start&&e.end===hit.end))) continue;
      out.push(`${label(g.group)}: 원재료 목록에 알레르기 이름(${name}) 강조 없음${ingredients.status === 'edited' ? ' · 원재료 줄에 등록된 이름을 다시 입력하거나 자동 문구로 복원 후 확인' : ''}`);
    }
  }
  return out;
}
// 2026-12-10(최유진, 2단계): SG는 원재료에서 넘어온 과민반응 성분을 원재료 목록에 구체 이름으로 적어야 한다(싱가포르 식품규정 5(4)(b)(vii), 2026-01-30부터).
// "Contains:" 줄은 선택 문구라 그것만으로는 부족하다 → 등록·확인된 직접 함유 분류마다 원재료 줄에 그 이름이 있어야 최종 저장된다(강조는 요구하지 않음).
export function sg_ingredient_allergen_lines(direct: RegisteredGroup[], ingredients: EmphasisRow, label: (group: string) => string): string[] {
  if (!ingredients || !ingredients.text.trim()) return [];
  const out: string[] = [];
  for (const g of direct) {
    for (const specific of registered_names(g, 'sg')) {
      const name = specific ?? group_name.sg[g.group as AllergenGroup] ?? g.group;
      if (direct_ingredient(ingredients.text,name,'sg')) continue;
      out.push(`${label(g.group)}: 원재료 목록에 알레르기 이름(${name}) 없음 · 싱가포르 식품규정 5(4)(b)(vii)${ingredients.status === 'edited' ? ' · 원재료 줄 직접 수정 확인 필요' : ''}`);
    }
  }
  return out;
}
// 저장 세션이 읽는 "최신 차단 사유" 참조는 렌더 뒤에 갱신되고 다른 작업 키 화면의 값일 수 있다. 저장하려는 작업 키와 같을 때만 쓰고, 다르면 사유를 확인할 수 없는 것으로 보고 막는다.
export function final_reasons_for(snapshot: { key: string | null; reasons: string[] }, key: string, closure: string[]): string[] {
  if (snapshot.key !== key) return [...new Set([...closure, '최종 저장 조건 확인 불가(화면 변경) · 다시 시도'])];
  return [...new Set([...closure, ...snapshot.reasons])];
}
// untranslated_rows: 미리보기·PDF 표식과 같은 판정(row_untranslated)으로 미번역인 줄의 항목명. 검토 결과의 "현지어 번역 필요"에 이미 있는 줄은 중복하지 않고, 번역 표시가 사라진 한국어 잔존·목표 언어가 아닌 문구 등 나머지를 같이 막는다(12/8 번역 2차).
// allergen_suspicions: 원재료명에 알레르기 단서가 있는데 제품 관리에 등록(원재료 확인된 구성품의 같은 분류)되지 않은 의심(allergen_summary().unresolved). 12/9(발견 사항 49) 수정 요청으로 최종 저장을 막는다 — 라벨 문구, AI 후보, 교차접촉 등록으로는 풀리지 않는다.
// nutrition_required(2026-12-10 최유진): FR 개별포장 영양성분표 필수인데 수치를 낼 수 없는 이유(nutrition_label.label_held_reasons). 비어 있으면 막지 않는다.
// nutrition_required_basis(2026-12-13, PR #59 리뷰 ②): 영양표가 필수인 근거 문구. 주지 않으면 FR(EU 1169/2011 제9조 제1항(l)). SG는 "표시 의무 있음" 선택(output_checks.sg_nip_required_reasons).
export const sg_nutrition_required_basis = '싱가포르 영양정보 패널 표시 의무 있음 선택 · 식품규정 8A';
export function final_save_blockers(input: { missing_inputs: string[]; result: Result | null; allergen_omissions?: string[]; untranslated_rows?: string[]; allergen_suspicions?: string[]; source_conflicts?: string[]; nutrition_required?: string[]; nutrition_required_basis?: string }): FinalBlocker[] {
  const out: FinalBlocker[] = [];
  if (input.missing_inputs.length) out.push({ id: 'required_inputs', title: `라벨 필수 사항 미입력 ${input.missing_inputs.length}개`, lines: input.missing_inputs });
  if (!input.result) { out.push({ id: 'not_ready', title: '라벨 검토 결과 생성 불가', lines: [] }); return out; }
  for (const item of input.result.action) if ((final_blocking_action_ids as readonly string[]).includes(item.id)) out.push({ id: item.id, title: item.title, lines: item.lines });
  // 12/10(6): 알레르기 줄 보류는 화면에서 "알레르기 확인 필요"로 한 번만 보이지만(라벨 문구 확인 필요에서 뺌) 최종 저장은 예전처럼 막는다.
  if (input.result.allergen_held && !out.some(b => b.id === 'pending')) out.push({ id: 'pending', title: '알레르기 줄 확인 필요 1개(알레르기 확인 필요 항목 참고)', lines: ['알레르기'] });
  const known = out.filter(b => b.id === 'translate').flatMap(b => b.lines);
  const extra = (input.untranslated_rows ?? []).filter(name => !known.some(l => l.startsWith(name)));
  if (extra.length) out.push({ id: 'untranslated', title: `번역되지 않은 문구 ${extra.length}개`, lines: extra });
  // 12/9(발견 사항 52): 제품 관리 원자료가 바뀌었는데 직접 고친 문구를 아직 다시 확인하지 않은 줄 — 바뀐 원자료와 맞는지 확인(고치거나 원본으로 되돌리기)하기 전에는 최종 저장하지 않는다.
  if (input.source_conflicts?.length) out.push({ id: 'source_conflict', title: `제품 관리 값 변경 줄에 직접 수정 문구 있음(${input.source_conflicts.length}줄) — 새 값과 일치 여부 재확인 필요`, lines: input.source_conflicts });
  if (input.allergen_suspicions?.length) out.push({ id: 'allergen_suspected', title: `원재료 알레르기 확인 필요 ${input.allergen_suspicions.length}건 — 제품 관리에서 해당 원재료의 알레르기 등록 또는 "해당 없음" 확인 후 최종 저장 가능`, lines: input.allergen_suspicions });
  if (input.nutrition_required?.length) out.push({ id: 'nutrition_required', title: `영양성분표 필수(${input.nutrition_required_basis ?? 'EU 1169/2011 제9조 제1항(l)'}) — 수치 보류 이유 해결 필요`, lines: input.nutrition_required });
  if (input.allergen_omissions?.length) out.push({ id: 'allergen_omitted', title: `알레르기 표시 확인 필요 ${input.allergen_omissions.length}건(직접 함유로 표시되지 않음·혼입 경고 누락·문구 모순)`, lines: input.allergen_omissions });
  return out;
}
export const final_blocker_message = (blockers: FinalBlocker[]): string =>
  `최종 저장 전 해결 필요(임시저장 가능) · ${blockers.map(b => b.lines.length ? `${b.title}: ${b.lines.slice(0, 4).join(', ')}${b.lines.length > 4 ? ` 외 ${b.lines.length - 4}개` : ''}` : b.title).join(' / ')}`;
