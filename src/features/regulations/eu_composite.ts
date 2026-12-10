// 프랑스(EU) 공식 규칙: 복합식품의 EU 반입 증명(COMP·사적증명서·TRANSIT-COMP) 준비와 운송 경로별 판정(2026-12-07 개편).
// 대상: 프랑스 탭 제품. EU 판매(최초 입국 회원국·통관지와 관계없이 같은 반입 요건)와 EU 경유 제3국행(TRANSIT-COMP)을 나눈다.
//   - 경로 질문: EU 판매/경유/미정(fr_eu_purpose) → 최초 입국 회원국(fr_first_entry, 판매·경유일 때) → 수입통관 회원국(fr_clearance, 판매일 때).
//     예전 fr_eu_entry(‘프랑스 최초 입국·EU 판매’ 하나로 묻던 답)는 review_draft.ts가 예/아니오를 나눠 옮긴다.
//   - CN: 형식(EU CN 8자리)과 제20조(1) 목록 해당 여부(art20_cn, 앞자리 대조)를 따로 본다. 사용자의 범위 답·코드·근거가 어긋나면 판정 대기.
//   - 상온 보관 가능 복합식품: 육제품·초유 제품 포함 → COMP, 젤라틴·콜라겐·고도정제품만 → 반추동물 뼈 유래 확인, 육제품 없음 → 사적증명서
//     (식품첨가물·향료·효소·비타민 D3만이면 제20조(4)). 국경검사(BCP)와 증명서 면제는 따로 표시하고 2021/630 면제는 자동으로 정하지 않는다.
// 2026-12-07 추가 확인: Q&A 1.2·1.9·1.12·1.21·1.22·1.23·1.24·1.27·2.13·2.19·4.1·4.2·4.3·4.6·4.8·4.14·4.22·4.24·4.25·5.1·5.3,
//   2022/2292 제20~22조(제3자 법령 미러 lawplayer.com, 판본 날짜 표시 없음), ICS2·EORI(EU 집행위), 프랑스 세관 품목분류·DELTA IE 안내.
//
// 읽은 근거(2026-12-01 확인):
//   - EU 집행위원회 ‘Composite products’ 반입 요건 페이지와 요건표 PDF
//     · Non shelf-stable 복합식품: 이행규정 (EU) 2020/2235 부속서 III 제50장 공식 증명서(생산국 관할 당국 서명), BCP 검사
//   - EU 집행위원회 ‘Import of composite products into the EU – Questions & Answers’(2026-09-08판)
//     · 1.1 판단 순서: 동물성 원료 → 가공 여부 → 식물성 원료 동반 → 식물성 원료가 가공 동물성 제품의 주된 특성을 바꾸는가
//     · 1.4·1.16 허브를 넣은 치즈·과일을 넣은 요거트는 유제품으로 남는다(사례별 판단, 의심되면 BCP에 자료 제출)
//     · 1.11 ‘controlled temperatures’ = 제조 방식상 상온 운송·보관이 불가능. 품질 때문에 온도 관리하는 shelf-stable 제품은 shelf-stable
//     · 1.12 제20조 CN 목록 밖 복합식품은 2022/2292 적용 대상이 아니며, 가공 동물성 원료는 853/2004 제6조(4)을 따른다
//     · 1.20 같은 캡슐이면 복합식품, 캡슐이 따로면 복합식품이 아니고 유제품 쪽은 유제품 요건을 따른다
//     · 4.7 비상온 복합식품은 항상 제50장 COMP, 제조국 관할 당국 서명 / 4.27 한 포장 안의 복합식품마다 따로 본다
// 원문 미대조(EUR-Lex 자동 접근 불가): 위임규정 (EU) 2022/2292 제20·21조(CN 목록 본문 포함),
//   이행규정 (EU) 2020/2235 제28조·부속서 III 제50장 본문, 지침 C/2026/3013 3.2절.
//   그래서 앱은 CN 목록·shelf-stable 법적 정의를 자체 판정하지 않고, 사용자 확인 답과 그 근거를 따로 표시한다.
import type { Answer, Answers, Applicability, FollowUp, Question, ReviewProduct, Texts } from "./screening";
import { field_note, part_label } from "./screening";
import { hs6_state_label } from "./hs6";
import { ready_targets } from "./part_identity";
import { eu_cn_2026, eu_cn_2026_source } from "./eu_cn_2026";

const eu_food = "https://food.ec.europa.eu/";
export const eu_composite_source = {
  name: "EU 집행위원회 · 복합식품 반입 요건", url: `${eu_food}horizontal-topics/international-affairs/eu-entry-conditions/composite-products_en`, checked_on: "2026-12-01",
};
export const eu_composite_table = {
  name: "EU 집행위원회 · 복합식품 요건표(PDF)",
  url: `${eu_food}document/download/46e169fa-b69c-446b-a25d-e5ebe5137933_en?filename=ia_ic_composite-prods_table-cp.pdf`, checked_on: "2026-12-01",
};
export const eu_residue_source = {
  name: "EU 집행위원회 · 복합식품 잔류물질 요건(공고 C/2026/3013 5.3절)",
  url: "https://eur-lex.europa.eu/legal-content/EN/TXT/PDF/?uri=CELEX%3A52026XC03013#page=12", checked_on: "2026-12-07",
};
export const eu_composite_qna = {
  name: "EU 집행위원회 · 복합식품 Q&A(2026-09-08판, PDF)",
  url: `${eu_food}document/download/caef7035-91fc-491a-a0b2-b40dad2ec43b_en?filename=ia_ic_composite-prods_qandas.pdf`, checked_on: "2026-12-01",
};
// 리뷰에서 지정한 법령·지침 중 이 앱에서 원문을 아직 대조하지 못한 부분
export const eu_composite_unverified = [
  { name: "위임규정 (EU) 2022/2292 제20~22조 EUR-Lex 원문(제3자 미러로만 대조)", url: "https://eur-lex.europa.eu/eli/reg_del/2022/2292/oj" },
  { name: "이행규정 (EU) 2020/2235 부속서 III 제50장(COMP)·제52장(TRANSIT-COMP)·부속서 V(사적증명서)", url: "https://eur-lex.europa.eu/eli/reg_impl/2020/2235/oj" },
  { name: "위임규정 (EU) 2021/630 부속서(국경검사 면제 품목·조건)", url: "https://eur-lex.europa.eu/eli/reg_del/2021/630/oj" },
  { name: "복합식품 지침 C/2026/3013 제3.2절·제8절", url: "https://eur-lex.europa.eu/eli/C/2026/3013/oj/eng" },
];
// 위임규정 (EU) 2022/2292 제20조(1)의 CN 목록(앞자리). 제3자 법령 미러(lawplayer.com, ‘공식 원문 판본에서 편집, 이후 개정 미반영 가능’)로 대조했다.
// EUR-Lex 원문은 자동 접근이 막혀(HTTP 202 빈 응답) 미대조다. 그래서 목록 대조 결과와 사용자 답이 어긋나면 어느 쪽도 따르지 않고 판정 대기로 둔다.
export const art20_cn = {
  version: "위임규정 (EU) 2022/2292 제20조(1) · 제3자 미러 대조(EUR-Lex 원문 미대조)", checked_on: "2026-12-07",
  headings: ["1517", "1518", "160100", "1602", "160300", "1604", "1605", "1702", "1704", "1806", "1901", "1902", "1904", "1905",
    "2001", "2004", "2005", "2008", "2101", "2103", "2104", "210500", "2106", "2202", "2208"],
};
export const art20_heading = (code: string) => art20_cn.headings.find((heading) => code.startsWith(heading)) ?? null;
// 위임규정 (EU) 2021/630(2023/1674 개정) 국경검사 면제 후보 품목군. AGRINFO 요약(2023-09-15)에 나온 CN만 적었고 부속서 조건(품목 설명·포장 등)은 미대조다.
// 앱은 이 목록으로 면제를 정하지 않는다. 후보면 현지 수입자가 부속서 조건과 대조하라고 안내만 한다.
export const r630_candidates = { checked_on: "2026-12-07", headings: ["1704", "1806", "1904", "1905", "20052020", "2103"] };
// 젤라틴 캡슐·젤라틴·콜라겐 개정(2026-12-07 2차, 3차에 조·항을 바로잡음). EUR-Lex는 자동 접근이 막혀 아래 사본·관보 사본으로 대조했다.
//   - 위임규정 (EU) 2025/637(2025-01-29 채택, 관보 2025-04-29, 2025-05-19 시행) 제1조(5): 2022/2292 제22조 제2항을 바꿔 (a) 2021/630으로 국경검사가
//     면제된 복합식품은 사적증명서를 시장 출시 때 동반(제20조(4) 제품은 불요), (b) 가공 동물성 원료가 반추동물 뼈에서 유래하지 않은 젤라틴 캡슐뿐인
//     복합식품은 사적증명서 불요. 캡슐이 아닌 젤라틴·콜라겐 원료는 (b)에 들지 않는다.
//     (대조: 2026/908 전문 제(2)항이 ‘2025/637 제1조 (5)호가 2022/2292 제22조를 고쳤다’고 적음(이사회 문서 ST 8596/26 영문). 제2항 (a)·(b) 문언은
//     LawPlayer의 EUR-Lex 파생 사본으로 읽었다. EUR-Lex 원문은 자동 접근이 막혀(HTTP 202 빈 응답) 직접 읽지 못했다.)
//   - 위임규정 (EU) 2026/908(2026-04-27 채택, 관보 2026-07-03, 2026-07-23 시행) 제1조(1): 2021/630 제3조 제2항을 ‘(1)(a)의 상온 복합식품은 2022/2292 제22조의
//     사적증명서 요건을 따른다’로 바꿈(관보 스페인어판 BOE 사본 · 이사회 영문본 ST 8596/26 대조). 젤라틴·콜라겐 일반을 면제하는 문언은 없다.
//     제1조(2)는 부속서(면제 품목 표)를 바꾼다(앱은 면제 여부를 정하지 않는다).
//   - 지침 C/2026/3013 제8절: 원문을 읽지 못해 대조하지 못했다.
export const gelatine_sources = {
  checked_on: "2026-12-07",
  r2025_637: "위임규정 (EU) 2025/637 제1조(5) → 2022/2292 제22조 제2항 (a)·(b)(2025-05-19 시행 · EUR-Lex 파생 사본 대조, 원문 직접 미대조)",
  r2026_908: "위임규정 (EU) 2026/908 제1조(1) → 2021/630 제3조 제2항(2026-07-23 시행 · 관보 BOE 사본·이사회 영문본 대조)",
};
export const capsule_clause = "2022/2292 제22조 제2항 (b)";
export const exempt_attestation_clause = "2022/2292 제22조 제2항 (a)";
// 수입 연도 EU CN에 실제로 있는 코드인지(2026-12-07 3차): 앱이 수록한 연도(2026, eu_cn_2026.ts)의 8자리 전체 목록과 대조한다.
// 목록에 없는 코드는 사용자가 ‘조회됐어요’로 답해도 확정하지 않는다. 앱이 수록하지 않은 연도(2027년 수입 등)도 그 답만으로 확정하지 않는다.
export const cn_known = { year: eu_cn_2026_source.year, source: `${eu_cn_2026_source.regulation} 부속서 I(${eu_cn_2026_source.file}, ${eu_cn_2026_source.checked_on} 수록)` };
export function cn_in_table(code: string) {
  return (eu_cn_2026[code.slice(0, 4)] ?? "").split(" ").includes(code.slice(4));
}
// EU 회원국(27개). ‘다른 회원국’ 입력은 이 목록과 맞을 때만 입국 장소로 확정한다(한국·빈 값·EU 밖 국가는 미확정).
export const eu_states = [
  ["at", "오스트리아", "austria"], ["be", "벨기에", "belgium"], ["bg", "불가리아", "bulgaria"], ["hr", "크로아티아", "croatia"], ["cy", "키프로스", "cyprus"],
  ["cz", "체코", "czechia", "czech republic"], ["dk", "덴마크", "denmark"], ["ee", "에스토니아", "estonia"], ["fi", "핀란드", "finland"], ["fr", "프랑스", "france"],
  ["de", "독일", "germany"], ["gr", "그리스", "greece"], ["hu", "헝가리", "hungary"], ["ie", "아일랜드", "ireland"], ["it", "이탈리아", "italy"],
  ["lv", "라트비아", "latvia"], ["lt", "리투아니아", "lithuania"], ["lu", "룩셈부르크", "luxembourg"], ["mt", "몰타", "malta"], ["nl", "네덜란드", "netherlands"],
  ["pl", "폴란드", "poland"], ["pt", "포르투갈", "portugal"], ["ro", "루마니아", "romania"], ["sk", "슬로바키아", "slovakia"], ["si", "슬로베니아", "slovenia"],
  ["es", "스페인", "spain"], ["se", "스웨덴", "sweden"],
] as const;
// 최초 입국 회원국 선택값(2026-12-07 3차). 화면은 목록에서 고른다(회원국 코드). 미정(빈 값)·별도 확인(check)·북아일랜드(xi)도 고를 수 있다.
//   북아일랜드는 EU 회원국이 아니다(영국, 윈저 프레임워크로 EU 위생 규칙 일부 적용). 아일랜드(ie)로 저장하지 않고 별도 확인으로 둔다.
export const first_entry_choices = [
  { value: "", label: "선택 안 함 · 미정" },
  ...eu_states.filter(([code]) => code !== "fr").map(([code, name]) => ({ value: code as string, label: `${name}` })),
  { value: "xi", label: "북아일랜드(영국 · EU 회원국 아님) · 별도 확인" },
  { value: "check", label: "그 밖의 곳 · 포워더에게 별도 확인" },
];
// 선택값(또는 예전 초안의 글자)에서 회원국을 찾는다. 코드·한국어 이름·영어 이름과 글자 전체가 같을 때만 인정한다
// (부분 일치를 쓰지 않는다: ‘북아일랜드’ ⊃ ‘아일랜드’, ‘네덜란드(로테르담)’처럼 다른 글자가 붙은 예전 입력은 미정으로 두고 다시 고르게 한다).
export function eu_state_of(text?: string): { code: string; name: string } | null {
  const raw = (text ?? "").trim().toLowerCase();
  if (!raw) return null;
  const hit = eu_states.find(([code, name, ...english]) => raw === code || raw === name || english.some((word) => raw === word));
  return hit ? { code: hit[0], name: hit[1] } : null;
}
const northern_ireland = (raw: string) => ["xi", "북아일랜드", "northern ireland"].includes(raw.trim().toLowerCase());

// 예전 자유 입력을 ‘다른 회원국’ 선택창에서 표현할 수 있는 값으로 복원한다.
export function restored_entry_choice(value: string) {
  if (northern_ireland(value)) return "xi";
  if (value.trim().toLowerCase() === "check") return "check";
  const state = eu_state_of(value);
  return state && state.code !== "fr" ? state.code : "";
}

type Part = ReviewProduct["parts"][number];
const part_no = (part: Part) => part.question_id.replace(/^animal_/, "");
// 판정 단위: 한 제품으로 섞였으면 완제품 하나, 구성품별로 따로 포장됐으면 가공 동물성 원료가 든 봉지마다 하나(Q&A 1.20, 4.27)
type Unit = { key: string; name: string; part?: Part };
// 판정 단위 질문의 라벨: 구성품 봉지면 구성품 표시(봉지 이름)와 분류를 함께 둔다. 완제품 단위(whole)는 구성품 표시 없이 라벨만.
const unit_label = (unit: Unit, topic: string) => unit.part ? part_label(unit.name, topic) : { label: `${unit.name}의 ${topic}` };
const unit_id = (unit: Unit, base: string) => unit.key === "whole" ? `fr_${base}` : `fr_${base}_${unit.key}`;
export const fr_ids = {
  processed: (part: Part) => `fr_processed_${part_no(part)}`,
  packaging: "fr_packaging",
  // 경로(2026-12-07): EU 판매/경유, 최초 입국 회원국(+ 다른 회원국이면 이름), 수입통관 회원국
  purpose: "fr_eu_purpose", first_entry: "fr_first_entry", first_entry_state: "fr_first_entry_state", clearance: "fr_clearance",
  // 예전 초안의 합친 질문(프랑스 최초 입국 + EU 판매). 지금 화면에는 없고 review_draft.ts가 옮긴다.
  legacy_entry: "fr_eu_entry",
  plant: (unit: Unit) => unit_id(unit, "plant"),
  character: (unit: Unit) => unit_id(unit, "character"),
  temp: (unit: Unit) => unit_id(unit, "temp"),
  cn: (unit: Unit) => unit_id(unit, "cn"),
  // 경유 방식(육상 통과 / 같은 항구·공항 환적). 경유일 때만 묻는다.
  transit_mode: "fr_transit_mode",
  // 수입 연도 EU CN에 실제로 있는 코드인지 조회했는지(형식·제20조 목록 해당과 따로)
  cn_exists: (unit: Unit) => unit_id(unit, "cn_exists"),
  // 상온 보관 가능 단위의 가공 동물성 원료 종류(육제품·초유 / 젤라틴·콜라겐·고도정제품만 / 없음), 첨가물·비타민 D3만(제20조(4)),
  // 반추동물 뼈 유래, 비반추 젤라틴 캡슐만(2022/2292 제22조 제2항 (b), 2025/637 제1조(5))
  meat: (unit: Unit) => unit_id(unit, "meat"),
  bone: (unit: Unit) => unit_id(unit, "bone"),
  minor: (unit: Unit) => unit_id(unit, "minor"),
  capsule: (unit: Unit) => unit_id(unit, "capsule"),
  residue: (unit: Unit) => unit_id(unit, "residue"),
  // 글자 입력(Texts) id
  cn_code: (unit: Unit) => unit_id(unit, "cn_code"),
  cn_basis: (unit: Unit) => unit_id(unit, "cn_basis"),
  min_temp: (unit: Unit) => unit_id(unit, "min_temp"),
};

// 구성품 한 개의 프랑스 질문·글자 입력 ID(질문 종류 → ID). 구성품별 포장이면 봉지 판정 단위의 key가 part_no(구성품)이다(fr_units와 같다).
// 검토 초안(review_draft.ts)이 화면 질문 ID와 ‘질문 종류 + 구성품 참조’를 서로 바꿀 때 쓴다.
export function fr_part_question_ids(part: Part): Record<string, string> {
  const unit: Unit = { key: part_no(part), name: `${part.display_name} 봉지`, part };
  return {
    fr_processed: fr_ids.processed(part), fr_plant: fr_ids.plant(unit), fr_character: fr_ids.character(unit), fr_temp: fr_ids.temp(unit),
    fr_cn: fr_ids.cn(unit), fr_cn_code: fr_ids.cn_code(unit), fr_cn_basis: fr_ids.cn_basis(unit), fr_min_temp: fr_ids.min_temp(unit),
    fr_meat: fr_ids.meat(unit), fr_bone: fr_ids.bone(unit), fr_minor: fr_ids.minor(unit), fr_capsule: fr_ids.capsule(unit), fr_residue: fr_ids.residue(unit), fr_cn_exists: fr_ids.cn_exists(unit),
  };
}
// 완제품(한 제품으로 섞인 경우) 판정 단위와 제품 전체 질문의 ID
const whole_unit: Unit = { key: "whole", name: "" };
export const fr_product_question_ids = [fr_ids.packaging, fr_ids.purpose, fr_ids.first_entry, fr_ids.first_entry_state, fr_ids.clearance, fr_ids.transit_mode,
  fr_ids.cn_exists(whole_unit), fr_ids.capsule(whole_unit), fr_ids.residue(whole_unit),
  fr_ids.plant(whole_unit), fr_ids.character(whole_unit), fr_ids.temp(whole_unit),
  fr_ids.cn(whole_unit), fr_ids.cn_code(whole_unit), fr_ids.cn_basis(whole_unit), fr_ids.min_temp(whole_unit),
  fr_ids.meat(whole_unit), fr_ids.bone(whole_unit), fr_ids.minor(whole_unit)];

// CN 8자리: 공백·점·하이픈만 지우고 문자열로 둔다(선행 0 보존). 숫자 8자리가 아니면 null.
export function normalize_cn(value?: string) {
  const code = (value ?? "").replace(/[\s.\-]/g, "");
  return /^\d{8}$/.test(code) ? code : null;
}
export function format_cn(code: string) { return `${code.slice(0, 4)} ${code.slice(4, 6)} ${code.slice(6)}`; }
// 최저 운송·보관 온도(°C): "+4", "0", "-1", "4°C" 등을 숫자로 읽는다. 읽을 수 없으면 null.
export function parse_min_temp(value?: string) {
  const text = (value ?? "").replace(/\s|°C|℃|도/gi, "");
  return /^[+-]?\d+(\.\d+)?$/.test(text) ? Number(text) : null;
}
// 단위 접미사: 완제품이면 "", 봉지면 "_{n}", 해당 id가 아니면 null
const suffix_of = (id: string, base: string) => {
  const match = new RegExp(`^fr_${base}(_[\\da-z-]+)?$`, "i").exec(id);
  return match ? match[1] ?? "" : null;
};

// 선택 답이 바뀔 때 함께 비울 글자 입력: 온도 선택을 바꾸면 그 단위의 최저온도 입력을 비운다.
export function fr_texts_cleared_by_choice(id: string): string[] {
  const suffix = suffix_of(id, "temp");
  return suffix === null ? [] : [`fr_min_temp${suffix}`];
}
// 글자 입력이 바뀔 때 함께 비울 선택 답: 유효하던 CN 코드를 다른 값으로 바꾸거나 대조 근거를 지우면
// 그 단위의 CN 범위 판단(fr_cn*)을 비운다. 비어 있던 코드·근거를 처음 채울 때는 비우지 않는다.
export function fr_choices_cleared_by_text(id: string, previous: string | undefined, next: string): string[] {
  const code = suffix_of(id, "cn_code");
  if (code !== null) {
    const before = normalize_cn(previous);
    return before !== null && before !== normalize_cn(next) ? [`fr_cn${code}`, `fr_cn_exists${code}`] : [];
  }
  const basis = suffix_of(id, "cn_basis");
  if (basis !== null && (previous ?? "").trim() && !next.trim()) return [`fr_cn${basis}`];
  return [];
}
export function is_fr_question(id: string) { return id.startsWith("fr_"); }
// 질문 ID → 안내 문구 키(fr_why)
export function fr_question_kind(id: string): keyof typeof fr_why {
  const kind = /^fr_(processed|packaging|eu_purpose|first_entry|clearance|transit_mode|plant|character|temp|cn_exists|cn|meat|bone|minor|capsule|residue)/.exec(id)?.[1] ?? "processed";
  return kind === "eu_purpose" ? "purpose" : kind as keyof typeof fr_why;
}

// 답변 변경 시 함께 비울 프랑스 답. apply_answer(sfa_meat_fat.ts)가 호출한다. 다른 구성품·다른 봉지의 답은 건드리지 않는다.
//   - 구성품의 동물성 원료·가공 동물성 원료 답 → 그 봉지의 식물성 동반·주된 특성 답 + 완제품의 식물성 동반·주된 특성 답
//   - 포장 형태 답 → 식물성 동반·주된 특성 답 전체(판정 단위가 바뀌므로)
//   - 식물성 동반 답 → 같은 단위의 주된 특성 답
//   - 원료 종류 답(2026-12-07 2차): 구성품 원료·가공 여부·포장 형태가 바뀌면 그 봉지와 완제품의 육제품·첨가물·뼈 유래·캡슐 답도 비운다.
//     육제품 답 → 같은 단위의 첨가물·뼈 유래·캡슐 답, 첨가물 답 → 뼈 유래·캡슐 답, 뼈 유래 답 → 캡슐 답.
//   온도(fr_temp*)·CN 범위(fr_cn*)·경로 답은 단위·화물 자체의 사실이라 지우지 않는다. 바꾸면 판정이 바로 다시 계산된다.
const ingredient_kinds = ["meat", "minor", "bone", "capsule", "residue"];
export function fr_dependents(id: string, answers: Answers): string[] {
  const part = /^(?:animal|fr_processed)_([\da-z-]+)$/i.exec(id);
  if (part) {
    return [...(id.startsWith("animal_") ? [`fr_processed_${part[1]}`] : []),
      ...["plant", "character", ...ingredient_kinds].flatMap((kind) => [`fr_${kind}_${part[1]}`, `fr_${kind}`])];
  }
  if (id === fr_ids.packaging) return Object.keys(answers).filter((key) => /^fr_(plant|character|meat|minor|bone|capsule|residue)(_[\da-z-]+)?$/i.test(key));
  const plant = /^fr_plant(_[\da-z-]+)?$/i.exec(id);
  if (plant) return [`fr_character${plant[1] ?? ""}`];
  for (const [index, kind] of ingredient_kinds.entries()) {
    const suffix = suffix_of(id, kind);
    if (suffix !== null) return ingredient_kinds.slice(index + 1).map((next) => `fr_${next}${suffix}`);
  }
  return [];
}

function animal_answer(part: Part, answers: Answers): Answer | undefined {
  return part.animal ?? answers[part.question_id];
}
function processed(part: Part, answers: Answers): "yes" | "no" | "unknown_animal" | "unknown" {
  const animal = animal_answer(part, answers);
  if (animal === "no") return "no";
  if (animal !== "yes") return "unknown_animal";
  const reply = answers[fr_ids.processed(part)];
  return reply === "yes" || reply === "no" ? reply : "unknown";
}
const known = (value?: Answer) => value === "yes" || value === "no";

// 확정된 배합표의 유제품명만 직접 사용 근거로 삼는다. 이름이 낯설거나 표시가 없으면 질문으로 확인한다.
// 제품명·알레르기 주의문구·별도 포장된 다른 구성품은 이 단위의 배합 근거에 포함되지 않는다.
const dairy_ingredients = new Set(["우유", "분유", "탈지분유", "전지분유", "치즈", "버터", "요거트", "요구르트", "유청분말",
  "milk", "milk powder", "skim milk powder", "skimmed milk powder", "whole milk powder", "cheese", "butter", "yogurt", "yoghurt", "whey powder"]);
function contains_dairy(tree: unknown): boolean {
  if (!Array.isArray(tree)) return false;
  return tree.some((node: unknown) => {
    if (!node || typeof node !== "object") return false;
    const { name, name_en, children } = node as { name?: unknown; name_en?: unknown; children?: unknown };
    return [name, name_en].some((value) => typeof value === "string" && dairy_ingredients.has(value.trim().toLowerCase()))
      || contains_dairy(children);
  });
}
function confirmed_dairy(unit: Unit, processed_parts: Part[]) {
  return (unit.part ? [unit.part] : processed_parts).some((part) =>
    part.ingredients?.status === "confirmed" && part.ingredients.usable && contains_dairy(part.ingredient_tree));
}

export const fr_why = {
  residue: "잔류물질 관리계획·등재 요건은 완제품 안에 배합한 가공 동물성 원료의 종·품목별로 확인합니다. 젤라틴·콜라겐·고도정제품의 예외는 함께 넣은 우유나 난가공품에 적용되지 않습니다(EU 집행위 공고 C/2026/3013 5.3절).",
  processed: "EU에서 복합식품은 식물성 제품과 가공 동물성 제품(유제품·난가공품·육가공품·수산가공품 등)을 함께 포함한 식품입니다(Q&A 1.1). ‘동물성 원료 있음’만으로는 가공 동물성 제품인지 알 수 없어 따로 확인합니다. 같은 공장에서 생긴 교차오염(‘함유 가능’ 표시)만으로는 복합식품이 되지 않습니다(Q&A 1.21).",
  packaging: "같은 캡슐·봉지 안에 함께 있으면 복합식품이지만, 따로 포장돼 있으면 세트 전체가 복합식품이 되지 않고 각 봉지를 따로 봅니다(Q&A 1.20, 4.27). 한 상자에 함께 들어 있다는 것만으로는 정하지 않습니다.",
  plant: "복합식품이 되려면 가공 동물성 제품과 식물성 제품이 같은 제품(봉지) 안에 함께 있어야 합니다(Q&A 1.1).",
  character: "식물성 원료가 들어 있어도 가공 동물성 제품의 주된 특성을 바꾸지 않으면 복합식품이 아닙니다. 예: 허브를 넣은 치즈, 과일을 넣은 요거트는 유제품입니다(Q&A 1.4·1.16). 사례별 판단이며, 의심되면 BCP에 제품 자료를 내야 할 수 있습니다.",
  temp: "상온 보관이 불가능한(non shelf-stable) 복합식품에는 생산국 관할 당국이 서명한 COMP가 필요합니다(EU 요건표, Q&A 4.7). Q&A 1.11: 제조 방식상 상온 운송·보관이 불가능하면 ‘온도 관리 필요’입니다. 상온 보관이 가능한 제품을 품질·기술 목적으로 온도 관리하는 경우는 온도가 0°C 미만으로 내려가지 않을 때만 상온 제품 요건을 따릅니다(0°C 포함). ‘냉동’ 보관 표시만으로 확정하지 않습니다.",
  cn: "Q&A 1.12: 위임규정 (EU) 2022/2292 제20조에 열거된 CN 코드 밖의 복합식품은 그 규정의 적용 대상이 아니고, 가공 동물성 원료는 규정 (EC) 853/2004 제6조(4)을 따릅니다. 앱은 입력한 EU CN 8자리의 앞자리를 제20조(1) 목록(제3자 미러 대조, EUR-Lex 원문 미대조)과 대조하고, 고른 범위·대조 근거와 어긋나면 판정 대기로 둡니다. 한국 HSK 10자리(예: 가상 값 1234.56-7890)는 EU CN이 아니므로 앞 8자리를 그대로 쓰지 말고 TARIC·RITA에서 EU 코드를 확인하세요.",
  cn_exists: "CN 8자리 숫자 형식이 맞아도 수입 연도 EU CN(결합명명법)에 없는 코드일 수 있습니다. 앱은 2026년 EU CN 8자리 전체 목록(이행규정 (EU) 2025/1926 부속서 I, 2026-01-01 적용)과 대조하고, 목록에 없는 코드는 ‘조회됐어요’로 답해도 판정 대기로 둡니다. 2026년이 아닌 해에 수입하면(2027년 CN은 이행규정 (EU) 2026/2163, 2027-01-01 적용) 앱이 그 해 목록을 갖고 있지 않아 판정 대기로 둡니다. 프랑스 세관 안내: CN은 8자리, TARIC은 10자리이고 RITA에서 조회합니다.",
  meat: "상온 보관 가능 복합식품은 육제품·초유 제품이 들어 있으면 공식 증명서(COMP), 들어 있지 않으면 수입 식품사업자의 사적증명서(이행규정 (EU) 2020/2235 부속서 V)를 따릅니다. 육류 유래라도 젤라틴·콜라겐·고도정제품만 있으면 육제품 포함으로 보지 않습니다(2022/2292 제21조(1)(f)·제22조, Q&A 1.2·4.6). 정제 동물성 지방(라드 등)은 육제품입니다(Q&A 4.21). 비타민 D3는 어느 쪽을 골라도 다음 질문(첨가물·비타민 D3뿐인지)에서 같게 판정합니다.",
  bone: "반추동물(소·양 등) 뼈 유래 젤라틴·콜라겐이 든 상온 복합식품은 COMP 대상으로 보고(Q&A 1.27), TSE(규정 (EC) 999/2001) 요건 확인을 따로 남깁니다. 반추동물 뼈 유래가 아니면 육제품으로 보지 않습니다(Q&A 1.23·1.24·4.6).",
  minor: "가공 동물성 원료가 식품첨가물·향료·효소(규정 1332~1334/2008 범위·용법)뿐이거나 비타민 D3뿐인 상온 복합식품은 제20조(2)·(3)이 적용되지 않고 사적증명서도 요구되지 않습니다(2022/2292 제20조(4)·제22조(2), Q&A 2.13·2.19). 수입 식품사업자는 853/2004 제6조(4)을 확인해야 합니다.",
  capsule: "가공 동물성 원료가 반추동물 뼈에서 유래하지 않은 젤라틴 캡슐뿐인 복합식품은 사적증명서 없이 EU에 들어갑니다(2022/2292 제22조 제2항 (b), 위임규정 (EU) 2025/637 제1조(5)로 신설, 2025-05-19 시행). 캡슐이 아니라 젤라틴·콜라겐을 원료로 쓴 제품은 이 면제에 들지 않아 사적증명서가 필요합니다. 위임규정 (EU) 2026/908 제1조(1)(2026-07-23 시행)은 국경검사 면제 상온 복합식품도 같은 제22조를 따르게 할 뿐, 젤라틴·콜라겐 일반을 면제하지 않습니다.",
  transit_mode: "EU 안에서 육로·철도로 다른 국경까지 옮기는 경유는 입국 BCP에서 경유 화물 검사를 받고 CHED-P를 미리 제출합니다. 같은 항구·공항에서 다른 배·비행기로 옮겨 싣는 환적은 검사·통지 요건이 달라 앱이 정하지 않고 환적 BCP에 확인하도록 남깁니다(위임규정 (EU) 2019/2124 원문 미대조).",
  purpose: "EU에서 판매(수입통관 후 유통)하는 화물은 최초 입국 회원국이나 통관 회원국과 관계없이 같은 복합식품 반입 요건을 따릅니다. EU를 경유해 제3국으로만 가는 화물은 반입 요건 대신 일부 제품에 TRANSIT-COMP(이행규정 (EU) 2020/2235 부속서 III 제52장)가 필요합니다(Q&A 1.22·4.22).",
  first_entry: "복합식품의 국경검사(BCP)와 반입 사전신고(ENS)는 EU에 처음 들어오는 회원국에서 이뤄집니다(Q&A 4.3, ICS2). 프랑스가 아닌 회원국으로 들어와도 EU 판매면 증명서 요건은 같고 검사 장소만 달라집니다. ‘다른 회원국’은 목록에서 회원국을 고를 때만 입국 장소로 확정합니다. 미정·별도 확인·북아일랜드(EU 회원국 아님)는 입국 장소를 정하지 않습니다.",
  clearance: "프랑스 세관 수입신고(DELTA IE)는 프랑스에서 수입통관할 때만 씁니다. 다른 회원국에서 자유유통 반출 신고를 하면 그 회원국 세관 절차를 따릅니다.",
};

const options = {
  residue: [
    { value: "yes" as const, label: "유제품(우유·분유·치즈 등)이 들어 있어요" },
    { value: "managed" as const, label: "유제품 외의 다른 가공 동물성 원료가 들어 있어요" },
    { value: "no" as const, label: "가공 동물성 원료는 젤라틴·콜라겐·고도정제품뿐이에요" },
    { value: "unknown" as const, label: "모름 · 원료 공급처에 확인할게요" },
  ],
  processed: [
    { value: "yes" as const, label: "가공 동물성 원료가 있어요" },
    { value: "no" as const, label: "가공 동물성 원료가 아니에요" },
    { value: "unknown" as const, label: "모름 · 공급처에 확인할게요" },
  ],
  packaging: [
    { value: "yes" as const, label: "한 제품 안에 섞여 있어요" },
    { value: "no" as const, label: "구성품마다 따로 포장돼 있어요" },
    { value: "unknown" as const, label: "모름" },
  ],
  plant: [
    { value: "yes" as const, label: "식물성 원료도 함께 있어요" },
    { value: "no" as const, label: "동물성 제품만 있어요" },
    { value: "unknown" as const, label: "모름" },
  ],
  character: [
    { value: "yes" as const, label: "주된 특성을 바꿔요 (복합식품)" },
    { value: "no" as const, label: "특성을 더하거나 제조에 필요한 정도예요 (동물성 제품 유지)" },
    { value: "unknown" as const, label: "모름 · 분류 근거가 부족해요" },
  ],
  temp: [
    { value: "yes" as const, label: "상온 운송·보관이 불가능해요 (식품 안전상 냉장·냉동 필요)" },
    { value: "no" as const, label: "상온 보관이 가능해요 (온도 관리 없이 운송·보관)" },
    { value: "managed" as const, label: "상온 보관은 가능하지만 품질·기술 목적으로 냉장 등 온도 관리해요" },
    { value: "unknown" as const, label: "모름" },
  ],
  cn: [
    { value: "yes" as const, label: "해당해요 · CN 코드를 제20조 목록과 대조했어요" },
    { value: "no" as const, label: "해당하지 않아요 · CN 코드가 목록 밖이에요" },
    { value: "unknown" as const, label: "모름 · CN 코드가 확정되지 않았어요" },
  ],
  meat: [
    { value: "yes" as const, label: "육제품(햄·육수·고기 분말·동물성 지방 등)이나 초유 제품이 있어요" },
    { value: "managed" as const, label: "육류 유래는 젤라틴·콜라겐·고도정제품뿐이에요" },
    { value: "no" as const, label: "육류 유래 원료·초유 제품이 없어요 (유제품·난가공품·수산가공품 등만)" },
    { value: "unknown" as const, label: "모름 · 원료 명세서를 확인할게요" },
  ],
  bone: [
    { value: "yes" as const, label: "반추동물(소·양 등) 뼈 유래예요" },
    { value: "no" as const, label: "반추동물 뼈 유래가 아니에요 (돼지·어류·가죽 등 또는 고도정제품만)" },
    { value: "unknown" as const, label: "모름 · 공급처에 확인할게요" },
  ],
  minor: [
    { value: "yes" as const, label: "식품첨가물·향료·효소 또는 비타민 D3뿐이에요" },
    { value: "no" as const, label: "아니에요 (유제품·난가공품·젤라틴 등 다른 가공 동물성 원료가 있어요)" },
    { value: "unknown" as const, label: "모름" },
  ],
  capsule: [
    { value: "yes" as const, label: "젤라틴 캡슐(껍질)뿐이에요 · 다른 가공 동물성 원료 없음" },
    { value: "no" as const, label: "아니에요 (젤라틴·콜라겐이 원료로 들어가거나 다른 가공 동물성 원료가 있어요)" },
    { value: "unknown" as const, label: "모름" },
  ],
  cn_exists: [
    { value: "yes" as const, label: "2026년에 수입해요 · TARIC·RITA 2026년 EU CN으로 조회됐어요" },
    { value: "managed" as const, label: "2026년이 아닌 해에 수입해요 (2027년 등)" },
    { value: "no" as const, label: "조회되지 않아요 · 없는 코드예요" },
    { value: "unknown" as const, label: "아직 조회하지 않았어요" },
  ],
  transit_mode: [
    { value: "yes" as const, label: "EU 안에서 육로·철도로 다른 국경까지 이동해요 (육상 경유)" },
    { value: "no" as const, label: "같은 항구·공항에서 다른 배·비행기로 옮겨 실어요 (환적)" },
    { value: "unknown" as const, label: "모름 · 포워더에게 확인할게요" },
  ],
  purpose: [
    { value: "yes" as const, label: "EU에서 판매해요 (EU 안에서 수입통관 후 유통)" },
    { value: "no" as const, label: "EU를 경유해 제3국으로 보내요 (EU 판매 없음)" },
    { value: "unknown" as const, label: "모름 · 아직 정해지지 않았어요" },
  ],
  first_entry: [
    { value: "yes" as const, label: "프랑스로 처음 들어와요" },
    { value: "no" as const, label: "다른 EU 회원국으로 처음 들어와요" },
    { value: "unknown" as const, label: "모름 · 포워더에게 확인할게요" },
  ],
  clearance: [
    { value: "yes" as const, label: "프랑스에서 수입신고해요" },
    { value: "no" as const, label: "다른 EU 회원국에서 수입신고해요" },
    { value: "unknown" as const, label: "모름 · 수입자·신고대리인에게 확인할게요" },
  ],
};

type UnitClass = "composite" | "animal_only" | "not_modified" | "pending_plant" | "pending_character";
type State = {
  processed_yes: Part[]; animal_unknown: Part[]; processed_unknown: Part[];
  multi: boolean; packaging?: Answer; units: { unit: Unit; kind: UnitClass }[];
};
function state_of(product: ReviewProduct, answers: Answers): State {
  const state: State = { processed_yes: [], animal_unknown: [], processed_unknown: [], multi: product.parts.length > 1, units: [] };
  for (const part of product.parts) {
    const value = processed(part, answers);
    if (value === "yes") state.processed_yes.push(part);
    else if (value === "unknown_animal") state.animal_unknown.push(part);
    else if (value === "unknown") state.processed_unknown.push(part);
  }
  if (!state.processed_yes.length) return state;
  state.packaging = state.multi ? answers[fr_ids.packaging] : "yes";
  const units: Unit[] = state.packaging === "yes" ? [{ key: "whole", name: `완제품(${product.name})` }]
    // 봉지 이름: 동명 구성품은 번호를 붙인 이름(‘소스 (매운맛) 1번 봉지’)이라 봉지별 질문·결과에서 구별된다.
    : state.packaging === "no" ? state.processed_yes.map((part) => ({ key: part_no(part), name: `${part.display_name} 봉지`, part }))
    : [];
  state.units = units.map((unit) => {
    const plant = answers[fr_ids.plant(unit)];
    const character = answers[fr_ids.character(unit)];
    const kind: UnitClass = plant === "no" ? "animal_only" : plant !== "yes" ? "pending_plant"
      : character === "yes" ? "composite" : character === "no" ? "not_modified" : "pending_character";
    return { unit, kind };
  });
  return state;
}

// 운송 경로(2026-12-07). purpose: sale(EU 판매) · transit(EU 경유 제3국행) · unknown(모름) · open(아직 답 없음).
// first·clearance: fr(프랑스) · other(다른 회원국) · unknown · open. 경유면 통관(clearance)은 묻지 않는다(n/a).
//   unnamed(2026-12-07 2차·3차): ‘다른 회원국’인데 회원국을 고르지 않음(미정)·별도 확인·북아일랜드, 또는 예전 초안 글자가 회원국과 정확히 같지 않음 → 입국 장소 미확정.
// first_code: 입국 회원국 코드(국경검사 체크 키에 쓴다). transit_mode: land(육상 경유) · tranship(환적) · unknown · open · n/a.
type Place = "fr" | "other" | "unnamed" | "unknown" | "open" | "n/a";
export type FrRoute = {
  purpose: "sale" | "transit" | "unknown" | "open"; first: Place; clearance: Place; first_name: string; first_code: string | null;
  first_text: string; transit_mode: "land" | "tranship" | "unknown" | "open" | "n/a";
};
const place = (value?: Answer): Place => value === "yes" ? "fr" : value === "no" ? "other" : value === "unknown" ? "unknown" : "open";
// 입국 장소를 정하지 않은 이유(선택값 또는 예전 초안 글자)
export function unnamed_reason(text: string) {
  const raw = text.trim();
  if (!raw) return "미정 · 회원국 미선택";
  if (raw === "check") return "별도 확인 · 포워더 확인 중";
  if (northern_ireland(raw)) return "별도 확인 · 북아일랜드는 EU 회원국이 아님(영국 · 윈저 프레임워크)";
  return `미정 · ‘${raw}’은(는) 목록의 EU 회원국과 일치하지 않음 · 목록에서 다시 선택`;
}
export const first_known = (route: FrRoute) => route.first === "fr" || route.first === "other";
export function fr_route(answers: Answers, texts: Texts = {}): FrRoute {
  const value = answers[fr_ids.purpose];
  const purpose = value === "yes" ? "sale" : value === "no" ? "transit" : value === "unknown" ? "unknown" : "open";
  const routed = purpose === "sale" || purpose === "transit";
  const first_text = texts[fr_ids.first_entry_state]?.trim() ?? "";
  const state = eu_state_of(first_text);
  let first = routed ? place(answers[fr_ids.first_entry]) : "n/a";
  if (first === "other" && (!state || state.code === "fr")) first = state?.code === "fr" ? "fr" : "unnamed";
  const clearance = purpose === "sale" ? place(answers[fr_ids.clearance]) : "n/a";
  const first_name = first === "fr" ? "프랑스" : first === "other" ? state!.name
    : first === "unnamed" ? `최초 입국 회원국(${unnamed_reason(first_text)})` : "최초 입국 회원국(미정)";
  const first_code = first === "fr" ? "fr" : first === "other" ? state!.code : null;
  const mode = answers[fr_ids.transit_mode];
  const transit_mode = purpose !== "transit" ? "n/a" : mode === "yes" ? "land" : mode === "no" ? "tranship" : mode === "unknown" ? "unknown" : "open";
  return { purpose, first, clearance, first_name, first_code, first_text, transit_mode };
}

// 상온 보관 가능 단위인지(질문을 고를 때는 글자 입력을 볼 수 없어 ‘품질 목적 관리’도 상온 쪽으로 묻는다. 판정은 temp_check가 최저온도로 정한다)
const shelf_answer = (value?: Answer) => value === "no" || value === "managed";

// 프랑스 전용 질문
export function fr_review_questions(product: ReviewProduct, base: Question[], answers: Answers): Question[] {
  const by_id = new Map(base.map((question) => [question.id, question]));
  const part_ids = new Set(product.parts.map((part) => part.question_id));
  const questions = base.filter((question) => !part_ids.has(question.id));
  for (const part of product.parts) {
    const animal = by_id.get(part.question_id);
    if (animal) questions.push(animal);
    if (animal_answer(part, answers) === "yes") {
      const recorded = part.animal === "yes" ? `제품 관리에서 ‘동물성 원료 있음’(${field_note(part.animal_field)})으로 확인된 구성품이에요. ` : "";
      questions.push({
        id: fr_ids.processed(part), ...part_label(part.label, "가공 동물성 원료 · 프랑스(EU)"),
        title: `${part.label}의 동물성 원료가 가공 동물성 제품(유제품·난가공품·육가공품·수산가공품 등)인가요?`,
        help: `${recorded}원료 명세서에서 우유·치즈·버터·분유, 계란 가공품, 햄·육수·고기 분말, 어묵·젓갈 같은 가공 동물성 원료가 있는지 확인하세요. 같은 공장 교차오염(‘함유 가능’ 표시)만 있으면 원료가 아니에요(Q&A 1.21).`,
        options: options.processed,
      });
    }
  }
  const state = state_of(product, answers);
  const route = fr_route(answers);
  if (state.processed_yes.length && state.multi) {
    questions.push({
      id: fr_ids.packaging, label: "수입 시점의 제품 구성·포장 형태 · 프랑스(EU)",
      title: "수입할 때 구성품이 한 제품 안에 섞여 있나요, 아니면 구성품마다 따로 포장돼 있나요?",
      help: `구성품: ${product.parts.map((part) => part.display_name).join(", ")}. 한 상자에 함께 들어 있다는 것만으로 섞였다고 보지 않아요. 제품 사양서나 포장 도면에서 확인하세요.`,
      options: options.packaging,
    });
  }
  // 운송 경로(2026-12-07 2차: 경로에 따라 묻는 질문(CN·첨가물·통관지 등)보다 먼저): 모든 프랑스 제품에 묻는다(세관 신고·ENS·EORI 판정에 쓴다).
  // 필요한 질문만 이어서 연다. 그래서 빈 검토에서 ‘다음’으로 진행해도 경유 화물에는 CN 질문이 한 번도 나오지 않는다.
  questions.push({
    id: fr_ids.purpose, label: "EU 판매·경유 · 프랑스(EU)",
    title: "이 화물은 EU에서 판매하나요, 아니면 EU를 경유해 제3국으로 가나요?",
    help: "수입자와의 계약이나 운송 계획에서 확인하세요. 프랑스 직접 판매든 다른 회원국으로 들어와 프랑스에서 판매하든 ‘EU에서 판매’예요.",
    options: options.purpose,
  });
  if (route.purpose === "sale" || route.purpose === "transit") questions.push({
    id: fr_ids.first_entry, label: "EU 최초 입국 회원국 · 프랑스(EU)",
    title: "이 화물이 EU에 처음 도착하는 회원국은 어디인가요?",
    help: "선하증권(B/L)·항공화물운송장(AWB)의 양하항·도착 공항이나 포워더의 운송 계획으로 확인하세요. 국경검사(BCP)·반입 사전신고(ENS)가 이 회원국 기준이에요.",
    options: options.first_entry,
    inputs: [{ id: fr_ids.first_entry_state, label: "최초 입국 회원국", when: ["no"], choices: first_entry_choices,
      help: "목록에서 EU 회원국을 골라 주세요. 아직 모르면 ‘미정’, 포워더 확인이 필요하면 ‘별도 확인’을 고르세요. 북아일랜드는 EU 회원국이 아니라 별도 확인으로 둬요." }],
  });
  if (route.purpose === "transit") questions.push({
    id: fr_ids.transit_mode, label: "경유 방식 · 프랑스(EU)",
    title: "EU 안에서 육로·철도로 다른 국경까지 옮기나요, 아니면 같은 항구·공항에서 다른 배·비행기로 옮겨 싣나요?",
    help: "포워더의 운송 계획으로 확인하세요. 육상 경유는 입국 BCP 검사와 CHED-P 사전 제출이 필요하고, 같은 항구·공항 안의 환적은 환적 BCP에 요건을 확인해야 해요.",
    options: options.transit_mode,
  });
  if (route.purpose === "sale") questions.push({
    id: fr_ids.clearance, label: "수입통관 회원국 · 프랑스(EU)",
    title: "EU 수입신고(자유유통 반출)는 어느 회원국에서 하나요?",
    help: "현지 수입자·신고대리인과 확인하세요. 네덜란드로 들어와 네덜란드에서 통관한 뒤 프랑스로 옮기면 ‘다른 회원국’이에요.",
    options: options.clearance,
  });
  const storage = product.storage?.value ? `제품 관리 보관 조건은 ‘${product.storage.value}’(${field_note(product.storage)})이고 참고값이에요. ` : "";
  const hs = product.hs6 ? `참고값: 제품 관리 HS 6자리 ${product.hs6}(확인됨). CN 8자리 판단 근거로는 쓰지 않아요. ` : `참고값: 제품 관리 HS 6자리 ${hs6_state_label(product.hs)}. HS 등록·확인 여부와 관계없이 CN 8자리와 대조 근거를 직접 입력할 수 있어요. `;
  for (const { unit, kind } of state.units) {
    const where = unit.key === "whole" ? "한 제품 안에" : `${unit.name} 안에`;
    questions.push({
      id: fr_ids.plant(unit), ...unit_label(unit, "식물성 원료 동반 · 프랑스(EU)"),
      title: `${where} 가공 동물성 원료와 함께 식물성 원료(곡류·채소·과일·식물성 유지 등)도 들어 있나요?`,
      help: "원재료 표시나 배합표에서 확인하세요.", options: options.plant,
    });
    if (kind === "pending_plant" || kind === "animal_only") continue;
    questions.push({
      id: fr_ids.character(unit), ...unit_label(unit, "분류(주된 특성 변경) · 프랑스(EU)"),
      title: `${unit.name}에서 식물성 원료가 가공 동물성 제품의 주된 특성을 바꾸나요?`,
      help: "제품 사양서·배합표·제조공정에서 확인하세요. 식물성 원료가 동물성 제품에 맛·특성을 더하거나 제조에 필요한 정도면 그 동물성 제품(예: 유제품)으로 분류돼요. 근거가 부족하면 ‘모름’을 고르세요.",
      options: options.character,
    });
    if (kind !== "composite") continue;
    questions.push({
      id: fr_ids.temp(unit), ...unit_label(unit, "보관·온도 관리 · 프랑스(EU)"),
      title: `${unit.name}은(는) 제조 방식상 상온에서 운송·보관할 수 없나요?`,
      help: `${storage}제조사의 보관 조건과 공정 자료로 답하세요. 식품 안전 때문에 냉장·냉동이 필요하면 첫 번째, 상온 보관이 가능한데 품질·기술 목적으로만 냉장 등 온도 관리를 한다면 세 번째 선택지를 고르고 실제 최저 운송·보관 온도를 적어 주세요(Q&A 1.11: 0°C 미만으로 내려가지 않을 때만 상온 제품 요건).`,
      options: options.temp,
      inputs: [{ id: fr_ids.min_temp(unit), label: "실제 운송·보관 최저온도(°C)", placeholder: "예: 4, 0, -1", when: ["managed"],
        help: "운송 계약·보관 지침에 적힌 가장 낮은 온도를 숫자로 적어 주세요. 확인되지 않았으면 비워 두세요." }],
    });
    // 경유(제3국행)는 EU 반입 요건(제20조 CN 범위)을 보지 않으므로 CN을 묻지 않는다(Q&A 1.22).
    if (route.purpose !== "transit") questions.push({
      id: fr_ids.cn(unit), ...unit_label(unit, "적용 품목 범위(CN) · 프랑스(EU)"),
      title: `${unit.name}의 CN 코드가 위임규정 (EU) 2022/2292 제20조의 CN 목록에 해당하나요?`,
      help: `${hs}범위를 고르고 실제로 확인한 EU CN 8자리와 대조 근거를 적어 주세요. 한국 수출 신고용 HSK 10자리는 EU CN이 아니에요. 앱이 CN 앞자리를 제20조 목록과 대조해 고른 범위와 어긋나면 판정 대기로 남아요. 입력했던 코드를 바꾸거나 근거를 지우면 범위 선택이 비워져 다시 대조해야 해요.`,
      options: options.cn,
      inputs: [
        { id: fr_ids.cn_code(unit), label: `${unit.name}의 EU CN 8자리`, placeholder: "예: 19019099",
          help: "공백·점은 지워도 돼요. 앞자리 0은 그대로 남아요. 한국 HSK 10자리의 앞 8자리를 그대로 옮기지 말고 TARIC·RITA에서 확인하세요." },
        { id: fr_ids.cn_basis(unit), label: "대조 근거", placeholder: "예: 위임규정 (EU) 2022/2292 제20조 CN 목록 대조, 통관 대리인 확인서(날짜)",
          help: "대조한 문서·조항이나 수입자·통관 대리인의 확인 자료를 적어 주세요." },
      ],
    });
    if (route.purpose !== "transit") questions.push({
      id: fr_ids.cn_exists(unit), ...unit_label(unit, "CN 코드 유효성 · 프랑스(EU)"),
      title: `${unit.name}에 입력한 CN 8자리가 수입 연도 EU CN에 실제로 있는 코드인가요?`,
      help: "숫자 8자리 형식이 맞아도 EU CN에 없는 코드일 수 있어요. TARIC·RITA에서 수입 예정 연도 기준으로 조회하고 결과를 고르세요. 앱은 2026년 EU CN 목록만 갖고 있어 목록에 없는 코드나 다른 해의 수입은 판정 대기로 남아요. 코드를 바꾸면 이 답도 비워져요.",
      options: options.cn_exists,
    });
    if (!shelf_answer(answers[fr_ids.temp(unit)])) continue;
    questions.push({
      id: fr_ids.meat(unit), ...unit_label(unit, "육제품·초유 제품 포함 · 프랑스(EU)"),
      title: `${unit.name}의 가공 동물성 원료에 육제품이나 초유 제품이 있나요?`,
      help: "원료 명세서로 확인하세요. 정제 동물성 지방(라드·우지)은 육제품이에요. 육류 유래가 젤라틴·콜라겐·고도정제품뿐이면 두 번째를 고르세요. 동물 유래 원료가 비타민 D3뿐이면 두 번째·세 번째 어느 쪽이어도 다음 질문에서 같게 판정해요.",
      options: options.meat,
    });
    // 경유는 육제품 여부만 본다(TRANSIT-COMP). 판매·경로 미정은 첨가물·비타민 D3만인지 → (젤라틴 등이면) 반추동물 뼈 유래 → 젤라틴 캡슐만인지 순서로 묻는다.
    const meat = answers[fr_ids.meat(unit)];
    if (route.purpose === "transit" || (meat !== "managed" && meat !== "no")) continue;
    const dairy = confirmed_dairy(unit, state.processed_yes);
    if (!dairy) questions.push({
      id: fr_ids.minor(unit), ...unit_label(unit, "첨가물·비타민 D3만 포함 · 프랑스(EU)"),
      title: `${unit.name}의 가공 동물성 원료가 식품첨가물·향료·효소 또는 비타민 D3뿐인가요?`,
      help: "예: 동물 유래 유화제·향료나 비타민 D3만 들어 있는 경우. 우유·치즈·분유·계란 가공품, 젤라틴·콜라겐 원료·캡슐이 들어 있으면 ‘아니에요’를 고르세요.",
      options: options.minor,
    });
    if (meat !== "managed" || (!dairy && answers[fr_ids.minor(unit)] !== "no")) continue;
    questions.push({
      id: fr_ids.bone(unit), ...unit_label(unit, "젤라틴·콜라겐 유래 · 프랑스(EU)"),
      title: `${unit.name}의 젤라틴·콜라겐이 반추동물(소·양 등) 뼈에서 유래했나요?`,
      help: "젤라틴·콜라겐 공급처의 원료 규격서·원산지 자료로 확인하세요. 젤라틴·콜라겐 없이 다른 고도정제품만 있으면 ‘아니에요’를 고르세요.",
      options: options.bone,
    });
    const bone = answers[fr_ids.bone(unit)];
    if (dairy) continue;
    if (bone === "no") questions.push({
      id: fr_ids.capsule(unit), ...unit_label(unit, "젤라틴 캡슐만 포함 · 프랑스(EU)"),
      title: `${unit.name}의 가공 동물성 원료가 젤라틴 캡슐(껍질)뿐인가요?`,
      help: "예: 식물성 내용물을 젤라틴 캡슐에 담은 제품. 젤라틴·콜라겐을 원료로 섞었거나(젤리·소스 등) 유제품 등 다른 가공 동물성 원료가 있으면 ‘아니에요’를 고르세요.",
      options: options.capsule,
    });
    if (bone === "yes" || (bone === "no" && answers[fr_ids.capsule(unit)] === "no")) {
      questions.push({
        id: fr_ids.residue(unit), ...unit_label(unit, "젤라틴 외 직접 배합 원료 · 프랑스(EU)"),
        title: `${unit.name}에 젤라틴·콜라겐·고도정제품 외에 다른 가공 동물성 원료도 넣었나요?`,
        help: "배합표·원료 명세서에서 확인하세요. 우유나 난가공품을 실제로 넣은 경우를 포함하며, 같은 공장 또는 생산라인의 알레르기 주의 표시는 제외해요.",
        options: options.residue,
      });
    }
  }
  return questions;
}

// id: ③ ‘준비 완료’ 체크의 안정적인 식별자(ready_checks.ts). 서류명에는 대상 봉지 이름이 붙어 바뀔 수 있다.
// targets: 서류가 다루는 판정 단위(part_identity.ts ready_targets). 완제품 단위는 whole|, 봉지 단위는 bag|를 붙여 같은 구성품이라도
// 완제품용과 봉지용 증명서를 다른 대상으로 본다. 증명서와 원료 자료는 대상 단위가 늘거나 바뀌면 다른 서류다.
export type CompDocument = { id: string; name: string; owner: string; reference?: string; targets?: string[] };
// cn: 이 단위에 사용한 CN 코드·범위·대조 근거 한 줄(입력 전이면 미입력 표시)
// check: "certificate_type"은 상온 보관 가능 + 제20조 CN 목록 해당인데 증명서 종류를 정할 사실(육제품·젤라틴 유래 등)이 아직 없거나 충돌하는 단위.
// certificate: 이 단위에 필요한 증명(필수일 때). bcp: 국경검사 표시(증명서 면제와 따로).
export type CompCertificate = "COMP" | "사적증명서" | "TRANSIT-COMP";
export type CompUnitResult = {
  name: string; status: Applicability; note: string; cn?: string; check?: "certificate_type" | "cn_first";
  certificate?: CompCertificate; bcp?: string;
};
export const certificate_type_note = "증명서 유형 별도 확인";

// 수입 연도 EU CN에 있는 코드인지(형식과 따로, 2026-12-07 3차):
//   invalid(2026년 EU CN 목록에 없음 · 사용자가 없는 코드라고 답함) · confirmed(2026년 수입 + 조회 답 + 목록에 있음)
//   unsupported(2026년이 아닌 해의 수입 · 앱 미수록 연도) · open(미답) · unknown(미조회)
// 목록에 없는 코드는 ‘조회됐어요’로 답해도 invalid다. 연도가 2026이 아니면 목록에 있어도 확정하지 않는다(해마다 코드가 바뀐다).
function cn_existence(code: string, answer?: Answer): { state: "invalid" | "confirmed" | "unsupported" | "open" | "unknown"; why: string } {
  if (answer === "managed") return { state: "unsupported", why: `수입 연도가 ${cn_known.year}년이 아님 · 앱은 ${cn_known.year}년 EU CN 목록만 수록` };
  if (!cn_in_table(code)) return { state: "invalid", why: `${cn_known.year}년 EU CN 목록(${cn_known.source})에 없는 코드` };
  if (answer === "no") return { state: "invalid", why: `TARIC·RITA에서 조회되지 않는다고 답함(앱의 ${cn_known.year}년 목록에는 있음 · 다시 조회 필요)` };
  if (answer === "yes") return { state: "confirmed", why: `${cn_known.year}년 수입 · TARIC·RITA 조회 답 · 앱의 ${cn_known.year}년 목록에도 있음` };
  return { state: answer === "unknown" ? "unknown" : "open", why: answer === "unknown" ? "EU CN 조회 전" : "EU CN 조회 여부 미답" };
}

// 단위별 CN 확인(2026-12-07 2차): ① 숫자 8자리 형식 ② 수입 연도 EU CN에 실제로 있는 코드(cn_existence) ③ 제20조 목록 해당(앱 앞자리 대조)과
// 고른 범위·대조 근거가 모두 맞아야 완료다. 유효성을 확인할 수 없으면 목록 안·밖 어느 쪽으로도 확정하지 않는다.
function cn_check(unit: Unit, answers: Answers, texts: Texts) {
  const choice = answers[fr_ids.cn(unit)];
  const raw = texts[fr_ids.cn_code(unit)]?.trim() ?? "";
  const code = normalize_cn(raw);
  // 한국 HSK 10자리(예: 가상 값 1234.56-7890 → 1234567890)로 보이는 입력. EU CN/TARIC 뒷자리를 앱이 채우거나 앞 8자리를 쓰지 않는다.
  const hsk = !code && /^\d{10}$/.test(raw.replace(/[\s.\-]/g, ""));
  const basis = texts[fr_ids.cn_basis(unit)]?.trim() ?? "";
  const heading = code ? art20_heading(code) : null;
  const listed = code ? heading !== null : null;
  const scope_text = choice === "yes" ? "제20조 목록 해당" : choice === "no" ? "제20조 목록 밖" : choice === "unknown" ? "범위 모름" : "범위 미선택";
  const code_text = code ? `CN ${format_cn(code)}` : hsk ? `EU CN 아님(한국 HSK 10자리로 보임: ${raw})` : raw ? `CN 형식 오류(${raw})` : "CN 미입력";
  // 앱의 목록 대조 결과는 고른 범위와 어긋날 때만 줄에 덧붙인다(같으면 고른 범위가 곧 대조 결과).
  const disagree = !!code && known(choice) && (choice === "yes") !== listed;
  const app_text = disagree ? ` · 앱 대조: ${listed ? `제20조 목록 해당(${heading})` : "제20조 목록 밖"}` : "";
  const exists = code ? cn_existence(code, answers[fr_ids.cn_exists(unit)]) : null;
  const exists_text = exists ? (exists.state === "confirmed" ? ` · ${cn_known.year}년 EU CN 유효(조회 답·앱 목록)` : exists.state === "invalid" ? ` · EU CN 유효성 확인 안 됨(${exists.why})` : ` · EU CN 유효성 미확인(${exists.why})`) : "";
  const line = `${code_text}${exists_text} · ${scope_text}${app_text} · 근거: ${basis || "미입력"}`;
  const problems: string[] = [];
  if (!known(choice)) problems.push("CN 범위 판단");
  if (!code) problems.push(hsk ? "EU CN 8자리(한국 HSK 10자리 대신)" : raw ? "CN 8자리 형식(숫자 8자리)" : "CN 8자리");
  else if (exists!.state === "open" || exists!.state === "unknown") problems.push("수입 연도 EU CN 조회");
  else if (exists!.state === "unsupported") problems.push(`수입 연도 EU CN 대조(앱 미수록 연도)`);
  if (!basis) problems.push("대조 근거");
  const invalid = exists?.state === "invalid";
  const unsupported = exists?.state === "unsupported";
  const conflict = disagree;
  const complete = !problems.length && !conflict && !invalid;
  return {
    code, basis, line, complete, conflict, hsk, invalid, unsupported, exists_open: exists?.state === "open",
    scope: complete ? (listed ? "in" as const : "out" as const) : null,
    problem: invalid
      ? `CN ${format_cn(code!)}의 EU CN 유효성을 확인할 수 없음(${exists!.why})`
      : unsupported && !conflict
      ? `CN ${format_cn(code!)}: ${exists!.why} · 그 해 EU CN에 있는 코드인지 앱이 대조할 수 없음`
      : conflict
      ? `CN ${format_cn(code!)}는 앱의 제20조 목록 대조에서 ${listed ? "목록 해당" : "목록 밖"}인데 ‘${choice === "yes" ? "목록 해당" : "목록 밖"}’으로 답해 서로 어긋남`
      : complete ? null : `적용 품목 범위(CN) 확인 미완료 · ${problems.join("·")} 입력 필요`,
  };
}

// 단위별 온도: 품질·기술 목적 온도 관리는 실제 최저온도가 0°C 이상(0°C 포함)일 때만 상온 제품 경로(Q&A 1.11).
function temp_check(unit: Unit, answers: Answers, texts: Texts):
  { kind: "non_shelf" | "shelf" | "pending"; note: string; task: string } {
  const choice = answers[fr_ids.temp(unit)];
  if (choice === "yes") return { kind: "non_shelf", note: "상온 보관 불가", task: "" };
  if (choice === "no") return { kind: "shelf", note: "상온 보관 가능", task: "" };
  if (choice === "managed") {
    const raw = texts[fr_ids.min_temp(unit)]?.trim() ?? "";
    const min = parse_min_temp(raw);
    if (min !== null && min >= 0) {
      return { kind: "shelf", note: `품질·기술 목적 온도 관리 · 최저 ${min}°C(0°C 이상) · 상온 제품 요건(Q&A 1.11)`, task: "" };
    }
    if (min !== null) {
      return { kind: "pending", note: `품질·기술 목적 온도 관리지만 최저 ${min}°C(영하) · Q&A 1.11 예외 적용 불가`,
        task: `최저 운송·보관 온도가 ${min}°C로 0°C 미만입니다. 상온 제품 예외를 적용할 수 없으니, 제조 방식상 상온 운송·보관이 가능한지와 영하로 관리하는 이유를 제조사·포워더 자료로 확인하세요.` };
    }
    return { kind: "pending", note: raw ? `품질·기술 목적 온도 관리 · 최저온도 형식 오류(${raw})` : "품질·기술 목적 온도 관리 · 최저 운송·보관 온도 미확인",
      task: "운송 계약·보관 지침에서 실제 최저 운송·보관 온도(°C)를 확인해 입력하세요. 0°C 이상일 때만 상온 제품 요건을 적용합니다(Q&A 1.11)." };
  }
  return { kind: "pending", note: "상온 보관 가능 여부 확인 필요",
    task: "보관 조건과 공정 자료로 제조 방식상 상온 운송·보관이 불가능한지 확인하세요. 제품 관리의 보관 조건은 참고값입니다." };
}

// 상온 보관 가능 단위의 증명서 종류(2022/2292 제20~22조, Q&A 1.2·1.27·4.1·4.6·2.13·2.19, 2025/637·2026/908 요약 대조).
//   comp: 육제품·초유 제품 포함 → COMP · comp_tse: 반추동물 뼈 유래 젤라틴·콜라겐 → COMP + TSE 확인(Q&A 1.27, 999/2001)
//   private: 육제품 없음(유제품·난가공품 등) → 사적증명서 · private_gel: 비반추 젤라틴·콜라겐·고도정제품 원료 → 사적증명서(다른 직접 배합 원료의 잔류물질 요건은 별도 확인)
//   minor: 첨가물·향료·효소·비타민 D3만 → 제20조(4)(사적증명서 요구 없음). 비타민 D3는 육제품 질문에 ‘젤라틴 등뿐’·‘없음’ 어느 쪽으로 답해도 이 질문으로 온다.
//   capsule: 비반추 젤라틴 캡슐만 → 제22조 제2항 (b)(2025/637 제1조(5)) 사적증명서 면제 · pending: 판단할 사실이 비었거나 ‘모름’
type ShelfKind = { kind: "comp" | "comp_tse" | "private" | "private_gel" | "minor" | "capsule" | "pending"; note: string; need?: string; task?: FollowUp };
function shelf_kind(unit: Unit, answers: Answers, transit: boolean, dairy: boolean): ShelfKind {
  const meat = answers[fr_ids.meat(unit)];
  if (meat === "yes") return { kind: "comp", note: "육제품·초유 제품 포함" };
  if (meat === "managed" || meat === "no") {
    if (transit) return { kind: "private", note: meat === "managed" ? "육류 유래는 젤라틴·콜라겐·고도정제품뿐" : "육제품·초유 제품 없음" };
    const minor = dairy ? "no" : answers[fr_ids.minor(unit)];
    if (minor === "yes") return { kind: "minor", note: "가공 동물성 원료는 식품첨가물·향료·효소 또는 비타민 D3뿐(제20조(4))" };
    if (minor !== "no") return { kind: "pending", note: "가공 동물성 원료가 첨가물·비타민 D3뿐인지 확인 필요", need: fr_ids.minor(unit),
      task: { owner: "원료 공급처·제조사", action: `${unit.name}의 가공 동물성 원료가 식품첨가물·향료·효소 또는 비타민 D3뿐인지 원료 명세서로 확인하세요.` } };
    if (meat === "no") return { kind: "private", note: "육제품·초유 제품 없음(유제품·난가공품 등)" };
    const bone = answers[fr_ids.bone(unit)];
    if (bone === "yes") return { kind: "comp_tse", note: "반추동물 뼈 유래 젤라틴·콜라겐 포함(Q&A 1.27) · TSE 요건 별도 확인" };
    if (bone !== "no") return { kind: "pending", note: "젤라틴·콜라겐의 반추동물 뼈 유래 여부 확인 필요", need: fr_ids.bone(unit),
      task: { owner: "원료 공급처", action: `${unit.name}의 젤라틴·콜라겐이 반추동물(소·양 등) 뼈에서 유래했는지 원료 규격서로 확인하세요.` } };
    const capsule = dairy ? "no" : answers[fr_ids.capsule(unit)];
    if (capsule === "yes") return { kind: "capsule", note: `가공 동물성 원료는 반추동물 뼈 유래가 아닌 젤라틴 캡슐뿐(${capsule_clause})` };
    if (capsule === "no") return { kind: "private_gel", note: `육류 유래는 반추동물 뼈가 아닌 젤라틴·콜라겐·고도정제품뿐(캡슐 외 원료 · ${capsule_clause} 면제 아님)` };
    return { kind: "pending", note: "가공 동물성 원료가 젤라틴 캡슐뿐인지 확인 필요", need: fr_ids.capsule(unit),
      task: { owner: "원료 공급처·제조사", action: `${unit.name}의 가공 동물성 원료가 반추동물 뼈 유래가 아닌 젤라틴 캡슐(껍질)뿐인지, 젤라틴·콜라겐을 원료로 쓰거나 다른 가공 동물성 원료가 있는지 원료 명세서로 확인하세요.` } };
  }
  return { kind: "pending", note: "육제품·초유 제품 포함 여부 확인 필요", need: fr_ids.meat(unit),
    task: { owner: "원료 공급처·제조사", action: `${unit.name}의 가공 동물성 원료에 육제품(정제 동물성 지방 포함)·초유 제품이 있는지, 육류 유래가 젤라틴·콜라겐·고도정제품뿐인지 원료 명세서로 확인하세요.` } };
}

// needs: 이 판정에 실제로 부족한 입력(비어 있거나 형식이 틀린 선택 답·글자 입력 ID). 체크리스트 COMP 행의 ‘답이 필요한 질문’ 버튼이 이 입력으로 이동한다.
// owner·timing: 체크리스트 행의 담당자·준비 시점. 판정에 맞춰 정한다(관할 당국 발급은 COMP·TRANSIT-COMP 필수 단위가 있을 때만).
// ppao: 제20조 CN 목록 밖(Q&A 1.12)·제20조(4)·제22조 제2항 (b)로 이 규칙의 증명서가 필요 없지만 가공 동물성 원료 요건(853/2004 제6조(4))은 남는 단위.
// ppao_targets: 그 단위들의 체크 대상(ready_targets). 체크·증빙을 대상 봉지에 묶는다(2026-12-07 3차: 대상이 A → B로 바뀌면 다른 기록).
export type CompFinding = {
  status: Applicability; title: string; reason: string; follow_ups: FollowUp[];
  composite: string[]; documents: CompDocument[]; units: CompUnitResult[]; scope_basis: string;
  needs: string[]; owner: string; timing: string; ppao: string[]; ppao_targets: string[];
};
const owner_of = {
  COMP: "생산국 관할 당국 서명 · 수출자 신청",
  "TRANSIT-COMP": "생산국 관할 당국(공식 수의사) 서명 · 수출자 신청",
  사적증명서: "EU에 설립된 수입 식품사업자 대표 서명 · 수출자 자료 제공",
} satisfies Record<CompCertificate, string>;
export const comp_timing = {
  issue: "선적 전 발급", attestation: "선적 전 작성(배치마다)", certificate_type: "선적 전 증명서 유형 확인", cn: "선적 전 CN 코드·근거 확인",
  route: "선적 전 운송 경로 확인", other: "선적 전 확인",
} as const;
// ‘화물 책임 사업자(현지 수입자·통관 대리인)’는 한 담당 표기다. 괄호 안 역할은 같은 줄에 다시 열거하지 않는다.
export function comp_owner_list(value: string) {
  const owners = value.split(/·(?![^()]*\))/u).map((owner) => owner.trim()).filter(Boolean);
  const covered = new Set<string>();
  for (const owner of owners) {
    const cargo_roles = /^화물 책임 사업자\(([^()]+)\)$/u.exec(owner);
    if (cargo_roles) {
      for (const role of cargo_roles[1].split("·")) covered.add(role.trim());
    }
  }
  return [...new Set(owners)].filter((owner) => !covered.has(owner)).join("·") || "—";
}

function owners_of(tasks: FollowUp[]) {
  return comp_owner_list(tasks.map((task) => task.owner).join("·"));
}
// 체크리스트 행 담당자에 쓰는 짧은 이름(서류별 담당자는 owner_of)
const row_owner_of = { COMP: "수출자·생산국 관할 당국", "TRANSIT-COMP": "수출자·생산국 관할 당국", 사적증명서: "현지 수입자·수출자" } satisfies Record<CompCertificate, string>;

// 국경검사 표시. 증명서와 따로 본다(Q&A 4.3·4.8·5.1·5.3). 2021/630 면제는 자동으로 정하지 않는다.
function bcp_of(route: FrRoute, certificate: CompCertificate, code: string | null) {
  const where = route.first === "fr" || route.first === "other" ? `${route.first_name} 입국 BCP` : "최초 입국 회원국 BCP(입국지 미정 · 포워더 확인)";
  if (certificate === "TRANSIT-COMP") return `${where}에서 경유 화물 검사 · CHED-P 사전 제출(육상 경유)`;
  if (certificate === "COMP") return `${where} 검사 필요(면제 없음)`;
  const candidate = code && r630_candidates.headings.some((heading) => code.startsWith(heading));
  return candidate
    ? `${where} 검사가 원칙 · CN이 2021/630 면제 후보 품목군이라 부속서 조건을 충족하면 목적지·자유유통 반출지 등에서 검사(면제는 앱이 정하지 않음 · 현지 수입자 대조)`
    : `${where} 검사(2021/630 면제 목록 해당 시에만 목적지 검사 · 현지 수입자 대조)`;
}

// 국경검사 서류 ID는 입국 회원국마다 다르다(2026-12-07 2차): 프랑스 → 네덜란드로 바꾸면 프랑스 BCP 준비 체크·첨부가 네덜란드 BCP로 따라가지 않는다.
// 입국지가 정해지지 않았으면 _open(체크해도 입국지가 정해지면 다른 서류). COMP·사적증명서·원료 자료처럼 입국지와 무관한 서류 ID는 그대로다.
const place_key = (route: FrRoute) => route.first_code ?? "open";
const bcp_place = (route: FrRoute) => first_known(route) ? `${route.first_name} 입국 BCP` : "최초 입국 BCP(미정)";
type ResidueChecks = { targets: string[]; dairy_units: string[] };
function documents(product: ReviewProduct, by_cert: Map<CompCertificate, { names: string[]; targets: string[] }>, route: FrRoute,
  entry_targets: string[], residue: ResidueChecks, bcp_lines: string[], tse: string[], tse_targets: string[]): CompDocument[] {
  const made_in = product.made_in?.status === "confirmed" && product.made_in.usable && product.made_in.value
    ? `제조국 참고값 · ${product.made_in.value} (생산국 관할 당국 확인 필요)` : undefined;
  const docs: CompDocument[] = [];
  const comp = by_cert.get("COMP");
  if (comp) docs.push({ id: "comp_certificate", name: `EU 공식 증명서 COMP (이행규정 (EU) 2020/2235 부속서 III 제50장) · ${comp.names.join(", ")}`, owner: owner_of.COMP, reference: made_in, targets: comp.targets });
  const attest = by_cert.get("사적증명서");
  if (attest) docs.push({ id: "private_attestation", name: `사적증명서 (이행규정 (EU) 2020/2235 부속서 V, 배치마다) · ${attest.names.join(", ")}`, owner: owner_of.사적증명서, targets: attest.targets });
  const transit = by_cert.get("TRANSIT-COMP");
  if (transit) docs.push({ id: "transit_comp", name: `경유 동물위생 증명서 TRANSIT-COMP (이행규정 (EU) 2020/2235 부속서 III 제52장) · ${transit.names.join(", ")}`, owner: owner_of["TRANSIT-COMP"], reference: made_in, targets: transit.targets });
  if (entry_targets.length) docs.push({ id: "comp_origin", name: "가공 동물성 원료가 EU 승인 시설에서 생산되고 EU 수출이 허용된 국가산임을 보여 주는 자료", owner: "원료 공급처·제조사", targets: entry_targets });
  // TSE 확인 자료는 반추동물 뼈 유래로 답한 단위에 묶는다(체크·증빙이 대상 봉지가 바뀌면 따라가지 않게).
  if (tse.length) docs.push({ id: "comp_tse", name: `반추동물 뼈 유래 젤라틴·콜라겐의 TSE 요건(규정 (EC) 999/2001) 확인 자료 · ${tse.join(", ")} (COMP와 별도 확인)`, owner: "원료 공급처·생산국 관할 당국", targets: tse_targets });
  if (residue.targets.length) {
    const dairy = residue.dairy_units.length ? ` · 유제품(우유) — ${residue.dairy_units.join(", ")}` : "";
    docs.push({ id: "comp_residue", name: `생산국의 EU 승인 잔류물질 관리계획 또는 이행규정 (EU) 2021/405 부속서 -I 등재 확인${dairy}`,
      owner: "수출자", ...(dairy ? { targets: residue.targets } : {}) });
  }
  if (bcp_lines.length) docs.push({ id: `comp_bcp_${place_key(route)}`, name: `EU 국경검사소(BCP) 검사 대비 · 증명서에 CN 코드 기재(Q&A 4.31) · ${[...new Set(bcp_lines)].join(" / ")}`, owner: first_known(route) ? "현지 수입자" : "현지 수입자·포워더" });
  // 입국지별 CHED-P는 실제 검사받을 완제품·봉지에 묶는다. 판매용 COMP와 육상 경유는 각각 해당 증명서의 대상이다.
  if (comp) docs.push({ id: `comp_chedp_${place_key(route)}`, name: `TRACES 사전통지 · CHED-P(공통 보건 반입 서류) · ${bcp_place(route)} · 화물 도착 전 · ${comp.names.join(", ")}`,
    owner: "화물 책임 사업자(현지 수입자·통관 대리인)", targets: comp.targets });
  if (transit && route.transit_mode === "land") docs.push({ id: `transit_bcp_${place_key(route)}`,
    name: `경유 화물 국경검사·CHED-P 사전 제출 · ${bcp_place(route)} → 출국 BCP까지 경유 이동`, owner: "화물 책임 사업자(포워더·운송인)", targets: transit.targets });
  return docs;
}

const route_text = (route: FrRoute) => route.purpose === "sale"
  ? `EU 판매 · 최초 입국 ${first_known(route) ? route.first_name : "미정"} · 수입통관 ${route.clearance === "fr" ? "프랑스" : route.clearance === "other" ? "다른 회원국" : "미정"}`
  : route.purpose === "transit" ? `EU 경유 제3국행(${route.transit_mode === "land" ? "육상 경유" : route.transit_mode === "tranship" ? "환적" : "경유 방식 미정"}) · 최초 입국 ${first_known(route) ? route.first_name : "미정"}` : "EU 판매·경유 미정";

export function fr_comp_finding(product: ReviewProduct, answers: Answers, texts: Texts = {}): CompFinding {
  // 제품 관리 HS 6자리는 참고값으로만 쓴다. CN 판단 근거는 단위별 입력(코드·대조 근거)이다.
  const scope_basis = product.hs6 ? `HS 6자리 참고값 ${product.hs6}(제품 관리 확인됨)` : `HS 6자리 참고값 없음(제품 관리 ${hs6_state_label(product.hs)})`;
  const needs: string[] = [];
  // 비어 있는 선택 답만 부족한 입력으로 본다(‘모름’처럼 답한 질문은 남은 확인 사항으로 안내한다).
  const need_answer = (id: string) => { if (!answers[id] && !needs.includes(id)) needs.push(id); };
  const need_text = (id: string) => { if (!needs.includes(id)) needs.push(id); };
  const none = { composite: [], documents: [], units: [], scope_basis, needs, owner: "—", timing: "—", ppao: [] as string[], ppao_targets: [] as string[] };
  if (!product.parts.length) {
    return { ...none, status: "판정 대기", title: "구성품 정보 필요", reason: "등록된 구성품이 없어 복합식품 여부를 판단할 수 없습니다.",
      owner: "제품 담당자", timing: comp_timing.other,
      follow_ups: [{ owner: "제품 담당자", action: "제품 관리에 구성품과 원료 확인 상태를 등록하세요." }] };
  }
  const state = state_of(product, answers);
  const route = fr_route(answers, texts);
  const scope_note = "이 결과는 복합식품 반입 증명 규칙에 대한 것이며, 다른 위생·검사 요건은 각 항목에서 따로 판단합니다.";
  const part_reasons: string[] = [];
  const part_tasks: FollowUp[] = [];
  for (const part of state.animal_unknown) need_answer(part.question_id);
  for (const part of state.processed_unknown) need_answer(fr_ids.processed(part));
  if (state.animal_unknown.length) {
    part_reasons.push(`${state.animal_unknown.map((part) => `${part.display_name}(동물성 원료 ${field_note(part.animal_field)})`).join(", ")}은(는) 동물성 원료 유무가 확인되지 않았습니다.`);
    part_tasks.push({ owner: "원료 공급처", action: `${state.animal_unknown.map((part) => part.display_name).join(", ")}에 동물성 원료가 있다면 가공 동물성 제품(유제품·난가공품·육가공품 등)인지도 원료 명세서로 확인하세요.` });
  }
  if (state.processed_unknown.length) {
    const names = state.processed_unknown.map((part) => part.display_name).join(", ");
    part_reasons.push(`${names}은(는) 동물성 원료가 있지만 가공 동물성 제품인지 확인되지 않았습니다.`);
    part_tasks.push({ owner: "원료 공급처", action: `${names}의 동물성 원료가 가공 동물성 제품인지 원료 명세서로 확인하세요.` });
  }

  if (!state.processed_yes.length) {
    if (part_tasks.length) {
      return { ...none, status: "판정 대기", title: "가공 동물성 원료 사용 여부 확인 필요", follow_ups: part_tasks,
        owner: owners_of(part_tasks), timing: comp_timing.other,
        reason: `${part_reasons.join(" ")} 가공 동물성 원료가 있으면 수입 시점의 포장 형태, 분류(주된 특성 변경), 상온 보관 가능 여부, 적용 품목 범위(CN), 운송 경로도 확인해야 필요한 증명서가 정해집니다.` };
    }
    return { ...none, status: "해당 없음", title: "가공 동물성 원료 없음 · 이 규칙 범위 밖", follow_ups: [],
      reason: `모든 구성품에서 가공 동물성 원료가 없음을 확인해 복합식품 반입 증명 규칙은 적용되지 않습니다. 같은 공장 교차오염(‘함유 가능’ 표시)만으로는 복합식품이 아닙니다(Q&A 1.21). ${scope_note}` };
  }

  const tasks: FollowUp[] = [];
  const pending: string[] = [];
  // 준비 시점에 쓸 대기 종류
  const waits = new Set<"cn" | "type" | "route" | "other">();
  if (part_tasks.length) waits.add("other");
  if (state.multi && !known(state.packaging)) {
    need_answer(fr_ids.packaging);
    waits.add("other");
    pending.push("포장 형태");
    tasks.push({ owner: "제조사·수출자", action: "제품 사양서·포장 도면에서 수입 시점의 구성품 포장 형태(한 제품으로 섞임/구성품별 별도 포장)를 확인하세요." });
  }
  const transit = route.purpose === "transit";
  const units: CompUnitResult[] = [];
  const by_cert = new Map<CompCertificate, { names: string[]; targets: string[] }>();
  const entry_targets: string[] = [];
  const bcp_lines: string[] = [];
  const ppao: string[] = [];
  const ppao_targets: string[] = [];
  const tse: string[] = [];
  const tse_targets: string[] = [];
  const residue: ResidueChecks = { targets: [], dairy_units: [] };
  const outs = new Set<string>();
  // 경로를 몰라 판정을 미룬 단위가 판매·경유 각각에서 받을 결과(사용자에게 무엇을 확인해야 하는지 보여 준다)
  const route_waits: string[] = [];
  const targets_of = (unit: Unit) => unit.part ? ready_targets(product, [unit.part], "bag") : ready_targets(product, state.processed_yes, "whole");
  const add_ppao = (unit: Unit) => { ppao.push(unit.name); ppao_targets.push(...targets_of(unit)); };
  const require = (unit: Unit, certificate: CompCertificate, note: string, cn?: string, code: string | null = null, entry = true) => {
    const ids = targets_of(unit);
    const slot = by_cert.get(certificate) ?? { names: [], targets: [] };
    slot.names.push(unit.name); slot.targets.push(...ids);
    by_cert.set(certificate, slot);
    if (entry) entry_targets.push(...ids);
    const bcp = bcp_of(route, certificate, code);
    bcp_lines.push(bcp);
    units.push({ name: unit.name, status: "필수", certificate, bcp, note: `${note} · ${certificate} · ${bcp}`, ...(cn ? { cn } : {}) });
  };
  for (const { unit, kind } of state.units) {
    if (kind === "pending_plant") {
      need_answer(fr_ids.plant(unit));
      waits.add("other");
      units.push({ name: unit.name, status: "판정 대기", note: "식물성 원료 동반 여부 확인 필요" });
      tasks.push({ owner: "제조사", action: `${unit.name}의 원재료 표시에서 식물성 원료가 가공 동물성 원료와 함께 들어 있는지 확인하세요.` });
      continue;
    }
    if (kind === "pending_character") {
      need_answer(fr_ids.character(unit));
      waits.add("other");
      units.push({ name: unit.name, status: "판정 대기", note: "분류 근거 부족 · 식물성 원료가 주된 특성을 바꾸는지 확인 필요" });
      tasks.push({ owner: "제조사·현지 수입자", action: `${unit.name}의 제품 사양서·배합표·제조공정으로 식물성 원료가 가공 동물성 제품의 주된 특성을 바꾸는지 확인하세요. 의심되면 BCP에 제출할 제품 자료를 준비하세요(Q&A 1.16).` });
      continue;
    }
    if (kind === "animal_only" || kind === "not_modified") {
      outs.add("animal");
      units.push({ name: unit.name, status: "해당 없음", note: kind === "animal_only" ? "동물성 제품만 있음 · 복합식품 아님" : "동물성 제품으로 분류(주된 특성 유지) · 복합식품 아님" });
      tasks.push({ owner: "현지 수입자", action: `${unit.name}은(는) 복합식품이 아닌 동물성 제품(예: 유제품)으로 답했습니다. 해당 동물성 제품의 EU 반입 요건을 따로 확인하세요(Q&A 1.16·1.20).` });
      continue;
    }
    const temp = temp_check(unit, answers, texts);
    const missing: string[] = [];
    // 온도 확인이 부족하면(선택이 비었거나, 품질 목적 관리인데 최저온도가 비었거나 형식이 틀림) 그 입력을 묻는다. 영하로 입력한 경우는 판단 문제라 입력 부족이 아니다.
    const temp_pending = () => {
      if (temp.kind !== "pending") return;
      waits.add("other");
      need_answer(fr_ids.temp(unit));
      if (answers[fr_ids.temp(unit)] === "managed" && parse_min_temp(texts[fr_ids.min_temp(unit)]?.trim() ?? "") === null) need_text(fr_ids.min_temp(unit));
      missing.push(temp.note);
      tasks.push({ owner: "제조사·포워더", action: `${unit.name}: ${temp.task}` });
    };
    const dairy = temp.kind === "shelf" && !transit && confirmed_dairy(unit, state.processed_yes);
    const shelf = temp.kind === "shelf" ? shelf_kind(unit, answers, transit, dairy) : null;
    // 증명서 종류를 정할 사실(육제품·젤라틴 유래·첨가물만)이 비었거나 ‘모름’.
    const shelf_pending = () => {
      if (shelf?.kind !== "pending") return;
      waits.add("type");
      if (shelf.need) need_answer(shelf.need);
      missing.push(`${temp.note} · ${shelf.note}`);
      if (shelf.task) tasks.push(shelf.task);
    };

    // EU 경유 제3국행(Q&A 1.22·4.22): EU 반입 요건(CN·사적증명서)은 적용하지 않는다. 비상온 또는 육제품·초유 포함 상온이면 TRANSIT-COMP.
    if (transit) {
      temp_pending();
      shelf_pending();
      if (missing.length) { units.push({ name: unit.name, status: "판정 대기", note: `EU 경유 제3국행 · ${missing.join(" · ")}` }); continue; }
      if (temp.kind === "non_shelf" || shelf?.kind === "comp") {
        const why = temp.kind === "non_shelf" ? temp.note : shelf!.note;
        // 육상 경유만 TRANSIT-COMP·입국 BCP 검사·CHED-P로 확정한다. 환적·경유 방식 미정은 판정 대기(환적 요건은 앱이 정하지 않는다).
        if (route.transit_mode === "land") { require(unit, "TRANSIT-COMP", `EU 경유 제3국행(육상 경유) · ${why}`, undefined, null, false); continue; }
        waits.add("route");
        if (route.transit_mode === "tranship") {
          units.push({ name: unit.name, status: "판정 대기", note: `EU 경유 제3국행(같은 항구·공항 환적) · ${why} · 환적 화물의 증명서·BCP 통지·검사 요건 확인 필요` });
          tasks.push({ owner: "포워더·운송인", action: `${unit.name}: 같은 항구·공항에서 환적한다고 답했습니다. 환적 BCP 관할기관에 TRANSIT-COMP 필요 여부, 도착 통지·CHED-P 제출과 검사 요건, 최대 체류 기간을 확인하세요(위임규정 (EU) 2019/2124, 원문 미대조). 육상으로 EU를 통과하면 TRANSIT-COMP와 입국 BCP 검사가 필요합니다.` });
        } else {
          need_answer(fr_ids.transit_mode);
          units.push({ name: unit.name, status: "판정 대기", note: `EU 경유 제3국행 · ${why} · 경유 방식(육상 경유·환적) 미정` });
          tasks.push({ owner: "포워더·운송인", action: `${unit.name}: EU 안에서 육로·철도로 다른 국경까지 옮기는지(육상 경유: TRANSIT-COMP·입국 BCP 검사·CHED-P), 같은 항구·공항에서 환적하는지 운송 계획으로 확정하세요.` });
        }
      } else {
        outs.add("transit");
        units.push({ name: unit.name, status: "해당 없음", note: `EU 경유 제3국행 · ${temp.note} · ${shelf!.note} · EU 반입 증명·TRANSIT-COMP 모두 요구 없음(Q&A 1.22·4.22)` });
      }
      continue;
    }

    // EU 판매(또는 경로 미정): CN 확인(형식·제20조 목록·답·근거 일치)
    const cn = cn_check(unit, answers, texts);
    // 제20조 CN 목록 밖이 코드·답·근거로 확인됨: 2022/2292 복합식품 증명은 아니지만 가공 동물성 원료 요건(853/2004 제6조(4))은 남는다(Q&A 1.12).
    // 판매면 온도·원료 종류와 관계없다. 경로 미정이면 경유(TRANSIT-COMP, CN과 무관)일 수 있는 단위(비상온·온도 미확인·육제품 포함 또는 미확인)는 경로를 먼저 확인한다.
    const transit_risk = temp.kind !== "shelf" || shelf?.kind === "comp" || shelf?.kind === "pending";
    if (cn.scope === "out" && (route.purpose === "sale" || !transit_risk)) {
      outs.add("cn");
      add_ppao(unit);
      units.push({ name: unit.name, status: "해당 없음", note: "제20조 CN 목록 밖 · 복합식품 증명 대상 아님 · 가공 동물성 원료 요건(853/2004 제6조(4))은 별도 항목", cn: cn.line });
      tasks.push({ owner: "현지 수입자", action: `${unit.name}은(는) CN ${format_cn(cn.code!)}로 제20조 목록 밖임을 확인했습니다(근거: ${cn.basis}). 포함된 가공 동물성 원료가 규정 (EC) 853/2004 제6조(4)의 요건을 충족하는지 확인하세요(Q&A 1.12).` });
      continue;
    }
    temp_pending();
    if (!cn.complete) {
      waits.add("cn");
      need_answer(fr_ids.cn(unit));
      if (!cn.code || cn.invalid) need_text(fr_ids.cn_code(unit));
      if (cn.invalid && answers[fr_ids.cn_exists(unit)] === "no") need_text(fr_ids.cn_exists(unit));
      if (cn.exists_open) need_answer(fr_ids.cn_exists(unit));
      if (!cn.basis) need_text(fr_ids.cn_basis(unit));
      if (cn.conflict) need_text(fr_ids.cn(unit));
      missing.push(cn.problem!);
      tasks.push(cn.invalid
        ? { owner: "현지 수입자·통관 대리인", action: `${unit.name}: ${cn.problem}. TARIC·RITA에서 수입 예정 연도의 EU CN 8자리를 다시 조회해 이 식품에 해당하는 코드로 고치고, 제20조 목록과 대조하세요. ‘조회됐어요’·범위 답·근거만으로는 목록 안·밖을 확정하지 않습니다.` }
        : cn.unsupported && !cn.conflict
        ? { owner: "현지 수입자·통관 대리인", action: `${unit.name}: ${cn.problem}. 수입하는 해의 EU CN(예: 2027년은 이행규정 (EU) 2026/2163)으로 TARIC·RITA에서 코드를 조회하고 제20조 목록과 대조해 증명서 요건을 직접 확인하세요. 앱은 그 해 목록이 수록될 때까지 판정 대기로 둡니다.` }
        : cn.conflict
        ? { owner: "현지 수입자·통관 대리인", action: `${unit.name}: ${cn.problem}. TARIC·RITA 또는 품목분류 사전심사(RTC/BTI)로 EU CN 8자리를 확정하고, 그 코드가 위임규정 (EU) 2022/2292 제20조 목록에 있는지 다시 대조해 범위·근거를 고치세요. 앱은 어느 한쪽을 따르지 않습니다.` }
        : { owner: "현지 수입자·통관 대리인", action: `${unit.name}의 EU CN 8자리를 확정해 수입 연도 EU CN(TARIC·RITA)에 있는 코드인지 조회하고, 위임규정 (EU) 2022/2292 제20조 CN 목록과 대조해 확인한 코드와 대조 근거를 입력하세요.${temp.kind === "shelf" ? " 목록에 해당하면 상온 복합식품의 증명서 종류(공식 증명서·사적증명서)를, 목록 밖이면 가공 동물성 원료의 853/2004 제6조(4) 요건을 확인합니다." : ""}${cn.hsk ? " 입력한 10자리는 한국 HSK로 보여 EU CN으로 쓰지 않았습니다." : ""} 제품 관리 HS 6자리는 참고값입니다(${scope_basis}).` });
    } else {
      // CN 목록 해당이 확인된 상온 단위만 증명서 종류를 정할 사실을 묻는다(CN 먼저).
      shelf_pending();
    }
    if (route.purpose !== "sale") {
      waits.add("route");
      need_answer(fr_ids.purpose);
      const if_sale = cn.scope === "out" ? "CN 목록 밖(증명서 없음 · 853/2004 원료 요건)" : temp.kind === "non_shelf" || shelf?.kind === "comp" ? "COMP" : shelf?.kind === "comp_tse" ? "COMP + TSE 확인"
        : shelf?.kind === "private" || shelf?.kind === "private_gel" ? "사적증명서" : shelf?.kind === "minor" ? "증명서 없음(제20조(4))" : shelf?.kind === "capsule" ? `증명서 없음(${capsule_clause} 젤라틴 캡슐)` : "증명서 확인";
      const if_transit = temp.kind === "non_shelf" || shelf?.kind === "comp" ? "TRANSIT-COMP" : temp.kind === "shelf" && shelf?.kind !== "pending" ? "증명서 없음" : "증명서 확인";
      route_waits.push(`${unit.name}: EU 판매면 ${if_sale}, 경유면 ${if_transit}`);
      missing.push("EU 판매·경유 미정");
    }
    if (missing.length) {
      units.push({ name: unit.name, status: "판정 대기", note: missing.join(" · "), cn: cn.line,
        ...(temp.kind === "shelf" && cn.scope === "in" && shelf?.kind === "pending" ? { check: "certificate_type" as const } : {}),
        ...(temp.kind === "shelf" && !cn.complete ? { check: "cn_first" as const } : {}) });
      continue;
    }
    if (temp.kind === "non_shelf") { residue.targets.push(...targets_of(unit)); require(unit, "COMP", "상온 보관 불가 · 제20조 CN 목록 해당 · EU 판매", cn.line, cn.code); continue; }
    if (shelf!.kind === "comp") { residue.targets.push(...targets_of(unit)); require(unit, "COMP", `${temp.note} · ${shelf!.note} · 제20조 CN 목록 해당 · EU 판매`, cn.line, cn.code); continue; }
    if (shelf!.kind === "comp_tse" || shelf!.kind === "private_gel") {
      // C/2026/3013 5.3: 젤라틴의 예외는 다른 종·품목에서 유래한 가공 원료로 확대하지 않는다.
      const answer = dairy ? "yes" : answers[fr_ids.residue(unit)];
      if (answer === "yes") {
        residue.targets.push(...targets_of(unit));
        residue.dairy_units.push(unit.name);
      } else if (answer !== "no") {
        need_answer(fr_ids.residue(unit));
        tasks.push({ owner: "수출자·원료 공급처", action: `${unit.name}: ${answer === "managed" ? "함께 배합한 가공 동물성 원료의 종·품목" : "젤라틴 외에 직접 배합한 유제품 등 가공 동물성 원료의 유무와 품목"}을 원료 명세서로 확인하세요. 해당 품목의 생산국 잔류물질 관리계획·부속서 -I 등재 요건은 확인 대기입니다(EU 집행위 공고 C/2026/3013 5.3절).` });
      }
    }
    if (shelf!.kind === "comp_tse") {
      // COMP와 TSE 요건 확인은 다른 서류다(TSE는 원료 공급처·생산국 관할 당국 자료). 잔류물질 요건은 젤라틴·콜라겐에 없다(제20조(3)).
      tse.push(unit.name);
      tse_targets.push(...targets_of(unit));
      require(unit, "COMP", `${temp.note} · ${shelf!.note} · 제20조 CN 목록 해당 · EU 판매`, cn.line, cn.code);
      continue;
    }
    if (shelf!.kind === "private" || shelf!.kind === "private_gel") {
      if (shelf!.kind === "private") {
        residue.targets.push(...targets_of(unit));
        if (dairy) residue.dairy_units.push(unit.name);
      }
      // 2021/630 국경검사 면제 후보 품목이면: 면제돼도 사적증명서는 필요하고 국경 대신 시장 출시 때 동반한다(제22조 제2항 (a), 2026/908 제1조(1)).
      //   ‘사적증명서 필수’와 충돌하는 면제 안내를 두지 않는다(젤라틴·콜라겐 원료는 제2항 (b) 캡슐 면제가 아니다).
      const r630 = !!cn.code && r630_candidates.headings.some((heading) => cn.code!.startsWith(heading));
      if (r630) tasks.push({ owner: "현지 수입자", action: `${unit.name}: CN이 2021/630 국경검사 면제 후보 품목군입니다. 부속서 조건을 충족해 국경검사가 면제되더라도 사적증명서는 필요하고, 국경 대신 시장 출시 때 동반합니다(${exempt_attestation_clause}, 2021/630 제3조 제2항(2026/908 제1조(1))). 면제 품목인지와 사적증명서 동반 시점을 확인하세요.` });
      require(unit, "사적증명서", `${temp.note} · ${shelf!.note} · 제20조 CN 목록 해당 · EU 판매`, cn.line, cn.code);
      continue;
    }
    if (shelf!.kind === "capsule") {
      // 제22조 제2항 (b)(2025/637 제1조(5)): 비반추 젤라틴 캡슐만 → 사적증명서 불요. 가공 동물성 원료 요건은 남는다.
      outs.add("capsule");
      add_ppao(unit);
      units.push({ name: unit.name, status: "해당 없음", note: `${temp.note} · ${shelf!.note} · 사적증명서 면제(${capsule_clause}) · 가공 동물성 원료 요건(853/2004 제6조(4))은 별도 항목`, cn: cn.line });
      continue;
    }
    // 제20조(4): 사적증명서·제3국·잔류물질 요건 없음. 가공 동물성 원료 요건은 남는다(Q&A 2.13·2.19).
    outs.add("minor");
    add_ppao(unit);
    units.push({ name: unit.name, status: "해당 없음", note: `${temp.note} · ${shelf!.note} · 사적증명서 요구 없음 · 가공 동물성 원료 요건(853/2004 제6조(4))은 별도 항목`, cn: cn.line });
  }
  if (route_waits.length) {
    tasks.push({ owner: "현지 수입자·수출 담당자", action: `이 화물을 EU에서 판매하는지, EU를 경유해 제3국으로 보내는지 계약·운송 계획으로 확정하세요. ${route_waits.join("; ")}.` });
  }
  tasks.push(...part_tasks);
  const required = units.filter((unit) => unit.status === "필수");
  const unit_pending = units.some((unit) => unit.status === "판정 대기");
  const certs = [...by_cert.keys()];
  const timing = [
    by_cert.has("COMP") || by_cert.has("TRANSIT-COMP") ? comp_timing.issue : null,
    by_cert.has("사적증명서") ? comp_timing.attestation : null,
    waits.has("type") ? comp_timing.certificate_type : null,
    waits.has("cn") ? comp_timing.cn : null,
    waits.has("route") ? comp_timing.route : null,
    waits.has("other") ? comp_timing.other : null,
  ].filter(Boolean).join(" · ");
  const bcp_unknown = required.length && !first_known(route);
  if (bcp_unknown) tasks.push({ owner: "포워더·현지 수입자", action: route.first === "unnamed"
    ? `‘다른 EU 회원국’으로 답했지만 입국 회원국이 정해지지 않았습니다(${unnamed_reason(route.first_text)}). EU에 처음 도착하는 회원국(양하항·도착 공항)을 목록에서 골라 국경검사(BCP) 장소와 반입 사전신고(ENS) 기준을 정하세요.`
    : "EU 최초 입국 회원국(양하항·도착 공항)을 확정해 국경검사(BCP) 장소와 반입 사전신고(ENS) 기준을 정하세요." });

  if (required.length) {
    const title = certs.map((cert) => cert === "COMP" ? "EU 공식 증명서(COMP) 준비" : cert === "사적증명서" ? "사적증명서(부속서 V) 준비" : "TRANSIT-COMP 준비").join(" · ");
    const follow: FollowUp[] = [];
    if (by_cert.has("COMP")) follow.push({ owner: "수출자", action: `${by_cert.get("COMP")!.names.join(", ")}에 대해 생산국 관할 당국에 EU 공식 증명서(COMP) 발급을 신청하고, 가공 동물성 원료의 EU 승인 시설·허용 국가 자료를 준비하세요.` });
    if (tse.length) follow.push({ owner: "원료 공급처·생산국 관할 당국", action: `${tse.join(", ")}: 반추동물 뼈 유래 젤라틴·콜라겐의 TSE 요건(규정 (EC) 999/2001, 원산국 BSE 위험 등급·원료 조건)을 COMP와 별도로 확인하세요. 증명서 문안에 넣을 수 있는지는 생산국 관할 당국에 확인하세요.` });
    if (by_cert.has("사적증명서")) follow.push({ owner: "현지 수입자·수출자", action: `${by_cert.get("사적증명서")!.names.join(", ")}의 사적증명서(부속서 V)를 EU에 설립된 수입 식품사업자 대표가 배치마다 작성·서명합니다(Q&A 4.2·4.16·4.24). 수출자는 원료 목록·승인 시설 번호·처리 정보를 제공하세요.` });
    if (by_cert.has("TRANSIT-COMP")) follow.push({ owner: "수출자", action: `${by_cert.get("TRANSIT-COMP")!.names.join(", ")}에 대해 생산국 관할 당국에 경유 동물위생 증명서(TRANSIT-COMP, 제52장) 발급을 신청하세요.` });
    if (route.purpose === "sale") {
      follow.push({ owner: "현지 수입자", action: `국경검사 준비: ${[...new Set(bcp_lines)].join(" / ")}.` });
      const inspected = by_cert.get("COMP");
      if (inspected) follow.push({ owner: "화물 책임 사업자(현지 수입자·통관 대리인)", action: `${inspected.names.join(", ")}: ${bcp_place(route)}에 TRACES로 CHED-P 1부를 작성해 화물 도착 전에 사전통지하세요(규정 (EU) 2017/625 제56조, 사전통지 기한은 이행규정 (EU) 2019/1013 · 원문 미대조).${first_known(route) ? "" : " 입국 BCP가 정해지지 않아 통지할 BCP부터 확정해야 합니다."}` });
      const unsettled = by_cert.get("사적증명서");
      if (unsettled) follow.push({ owner: "현지 수입자", action: `${unsettled.names.join(", ")}: 국경검사 면제(2021/630) 여부를 앱이 정하지 않아 CHED-P 사전통지를 필수로 두지 않았습니다. 면제 품목이 아니면 ${bcp_place(route)}에 TRACES CHED-P로 도착 전 사전통지하세요.` });
    } else if (transit && route.transit_mode === "land" && by_cert.has("TRANSIT-COMP")) {
      follow.push({ owner: "화물 책임 사업자(포워더·운송인)", action: `육상 경유: ${bcp_place(route)}에 CHED-P를 도착 전에 제출하고 경유 화물 검사를 받은 뒤 출국 BCP까지 봉인 상태로 이동하세요.` });
    }
    return { needs, timing, ppao, ppao_targets, owner: owners_of([...certs.map((cert) => ({ owner: row_owner_of[cert], action: "" })), ...follow, ...tasks]),
      status: "필수", title, composite: required.map((unit) => unit.name),
      documents: documents(product, by_cert, route, entry_targets, residue, transit ? [] : bcp_lines, tse, tse_targets), units, scope_basis,
      reason: `${required.map((unit) => `${unit.name}: ${unit.note}${unit.cn ? ` (${unit.cn})` : ""}`).join("; ")}. 경로: ${route_text(route)}. ${transit ? "EU를 경유만 하는 화물은 EU 반입 요건 대신 비상온 또는 육제품·초유 포함 복합식품에 TRANSIT-COMP가 필요합니다(Q&A 1.22·4.22)." : "EU에서 판매하면 최초 입국 회원국·통관 회원국과 관계없이 같은 증명서 요건이고, 국경검사 장소만 경로에 따라 달라집니다(Q&A 4.3·4.28)."} 증명서 발급·서명 여부는 실제 증명서로만 확인합니다.${units.length > required.length ? " 다른 판정 단위의 결과는 아래 단위별 판정을 보세요." : ""}${part_reasons.length ? ` ${part_reasons.join(" ")}` : ""}`,
      follow_ups: [...follow, ...tasks],
    };
  }
  if (pending.length || unit_pending || part_tasks.length) {
    const missing = [...pending, ...units.filter((unit) => unit.status === "판정 대기").map((unit) => `${unit.name}: ${unit.note}`)];
    const only_type = units.every((unit) => unit.status !== "판정 대기" || unit.check === "certificate_type") && !pending.length && !part_reasons.length;
    // 관할 당국 발급 지시가 없으므로 담당자에 관할 당국을 넣지 않는다(남은 확인 사항의 담당자만).
    return { ...none, units, ppao, ppao_targets, status: "판정 대기", owner: owners_of(tasks), timing,
      title: pending.length ? `${pending.join("·")} 확인 필요`
        : only_type ? `상온 보관 가능 · 제20조 CN 목록 해당 · ${certificate_type_note}`
        : route_waits.length && units.filter((unit) => unit.status === "판정 대기").every((unit) => unit.note === "EU 판매·경유 미정") ? "EU 판매·경유 확인 필요"
        : units.find((unit) => unit.status === "판정 대기")?.note ?? "구성품 확인 필요",
      reason: `${[...part_reasons, ...missing.map((item) => `${item}.`)].join(" ")} 확인되면 필요한 증명서가 정해집니다.${route_waits.length ? ` 경로별 결과: ${route_waits.join("; ")}.` : ""}`, follow_ups: tasks };
  }
  const title = outs.size === 1 && outs.has("cn") ? "CN 목록 밖 · 가공 동물성 원료 요건(853/2004 제6조(4)) 확인"
    : outs.size === 1 && outs.has("animal") ? "복합식품 아님 · 동물성 제품 요건 별도 확인"
    : outs.size === 1 && outs.has("transit") ? "EU 경유 제3국행 · 이 화물에 필요한 복합식품 증명 없음"
    : outs.size === 1 && outs.has("minor") ? "첨가물·비타민 D3만 포함(제20조(4)) · 가공 동물성 원료 요건 확인"
    : outs.size === 1 && outs.has("capsule") ? `비반추 젤라틴 캡슐만 포함(${capsule_clause}) · 사적증명서 면제 · 가공 동물성 원료 요건 확인`
    : "이 규칙 범위 밖 · 단위별 별도 요건 확인";
  return { ...none, units, ppao, ppao_targets, status: "해당 없음", title, follow_ups: tasks,
    reason: `${units.map((unit) => `${unit.name}: ${unit.note}`).join(". ")}. 그래서 이 화물에 복합식품 반입 증명(COMP·사적증명서·TRANSIT-COMP)은 필요하지 않습니다. ${scope_note}` };
}
