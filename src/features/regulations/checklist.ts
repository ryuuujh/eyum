// 규제 탭 3단계 체크리스트의 시연 예시 목록. 초안(stash)에서 가져왔다.
// 국가별 공식 데이터 연동과 서류 판정은 다음 작업에서 다룬다. 출처는 수동으로 확인한 안내 페이지다.
import type { Country } from "@/lib/workspace_navigation";
import { animal_finding, conflict_note, conflict_parts, type Answers, type Applicability, type FollowUp, type ReviewProduct, type Texts } from "./screening";
import { sfa_feedback_form, sfa_meat_fat_finding, type SfaDocument } from "./sfa_meat_fat";
import { sg_processed_egg_finding, sg_uncovered_animal, type WaitKind } from "./sg_processed_egg";
import { heating_purpose_applies } from "./sg_rule_engine";
import { sg_heating_purpose, sg_rule, sg_rules_version, sg_sources } from "./sg_rules";
import { heating_basis, part_refs, unknown_target } from "./part_identity";
import { eu_composite_qna, eu_composite_source, eu_composite_table, eu_residue_source, fr_comp_finding, fr_ids, fr_route, unnamed_reason, type CompUnitResult } from "./eu_composite";

// section·note: 규칙 데이터의 출처(절·표 이름, 읽을 때의 한계). 사람이 공식 자료와 대조할 수 있게 함께 보인다.
export type Source = { name: string; url: string; checked_on: string; section?: string; note?: string };
// 규칙 데이터(sg_rules.ts)의 출처 → 체크리스트 출처
export function rule_source(id: string): Source {
  const item = sg_sources[id];
  return { name: item.title, url: item.url, checked_on: item.checked_on, section: item.section, ...(item.note ? { note: item.note } : {}) };
}
function source(name: string, url: string): Source {
  return { name, url, checked_on: "2026-11-30" };
}

const sg_customs = "https://www.customs.gov.sg/doing-business/";
const sfa = "https://www.sfa.gov.sg/food-import-export/";
const fr_customs = "https://www.douane.gouv.fr/services-en-ligne/";
const eu_customs = "https://taxation-customs.ec.europa.eu/";
const eu_food = "https://food.ec.europa.eu/horizontal-topics/";
const eu_trade = "https://trade.ec.europa.eu/access-to-markets/en/content/";
export const classification_sources: Record<Country["code"], Source> = {
  sg: source("싱가포르 세관 · HS/CA 품목 분류", sg_customs + "business-resources/hs-classification-of-goods/find-my-harmonised-system-code/"),
  fr: source("EU 집행위원회 · TARIC 품목 분류", eu_customs + "online-services/online-services-and-databases-customs/eu-customs-tariff-taric_en"),
};

const sg_permit = source("싱가포르 세관 · 수입허가", sg_customs + "import-operations/import-procedures/obtain-a-customs-import-permit/");
const sg_food = source("싱가포르 식품청 · 식품별 수입 요건", sfa + "commercial-imports/import-requirements-for-food-food-products");
const sg_clearance = source("싱가포르 세관 · 통관 서류", sg_customs + "import-operations/import-procedures/documents-for-clearance-of-goods/");
const eu_clearance = source("EU Access2Markets · 수입 절차", eu_trade + "guide-import-goods");
const eu_packing = source("EU Access2Markets · 포장명세서", eu_trade + "additional-customs-clearance-documents");
const eu_composite = source("EU 집행위원회 · 복합식품 반입 요건", eu_food + "international-affairs/eu-entry-conditions/composite-products_en");
const eu_controls = source("EU 집행위원회 · 비동물성 식품 공식 검사", eu_food + "official-controls-and-enforcement/imported-products/contact-details-bcps-and-cps-food-and-feed-non-animal-origin_en");
const fr_rita = source("프랑스 세관 · RITA", fr_customs + "tarif-douanier-communautaire-et-national-rita");

export type ChecklistRow = {
  id: string; name: string; status: Applicability; owner: string; timing: string;
  reason: string; source: Source; follow_ups?: FollowUp[];
  // 공식 규칙으로 판정한 행. 시연 예시 행과 구분해 표시한다.
  official?: boolean; official_label?: string;
  // 준비할 자료(체크리스트)와 실제 승인·발급 여부는 따로 보여준다.
  documents?: SfaDocument[]; approval?: string; approval_label?: string;
  submit?: { name: string; url: string }; more_sources?: Source[];
  // 판정 단위(완제품 또는 봉지)별 결과와 적용 품목 범위의 근거
  units?: CompUnitResult[]; scope_basis?: string;
  // 판정에 실제로 부족한 입력 ID(선택 답 또는 글자 입력). 있으면 질문 ID 규칙 대신 이것으로 ‘답이 필요한 질문’을 만든다.
  needs?: string[];
  // 판정 대기의 종류(2026-12-05). info: 제품 정보 부족 / official: 현지 수입자·SFA 확인 필요 / research: 수록 규정 범위 밖이라 추가 조사 필요.
  // 없으면 info로 본다(예전 저장 이력 포함).
  wait_kind?: WaitKind;
  // 공식 규칙 행의 규칙 ID·판본(규칙 데이터)
  rule?: { id: string; version: string; data_version: string };
  // 제품 관리 확인값 충돌 안내(PR #35 후속, 싱가포르). 구성품 이름과 충돌한 두 값. 저장 이력에는 저장 당시 그대로 남는다.
  conflicts?: string[];
};
export type ChecklistGroup = { title: string; rows: ChecklistRow[] };

// 공식 규칙 행과 시연 예시 행의 구분 안내(체크리스트 화면과 이력 ‘수출 준비 서류 목록’ PDF가 같은 문구를 쓴다).
export function official_labels(rows: Pick<ChecklistRow, "official" | "official_label">[], official_label: string | null) {
  const labels = new Set(official_label ? [official_label] : []);
  for (const row of rows) if (row.official && row.official_label) labels.add(row.official_label);
  return [...labels];
}
export function official_note(rows: Pick<ChecklistRow, "official" | "official_label">[], official_label: string | null) {
  return official_label
    ? `‘${official_labels(rows, official_label).join("’, ‘")}’ 표시가 있는 항목만 공식 자료로 판정했습니다. 나머지 서류 목록과 적용 상태는 시연 예시입니다.`
    : "서류 목록과 적용 상태는 시연 예시입니다. 국가별 공식 데이터 연동과 서류 판정은 다음 작업에서 다룹니다.";
}

// 행이 의존하는 제품 특성 질문(질문 ID 규칙). 아직 답하지 않은 질문이 있으면 체크리스트 행에 ‘답이 필요한 질문’으로 보이고 그 질문으로 이동할 수 있다.
// 기본 선적서류와 국가별 고정 절차는 질문에 의존하지 않아 답하기 전에도 그대로 판단한다.
// 프랑스 COMP 행은 질문 ID 규칙 대신 판정이 돌려준 부족한 입력(needs)을 쓴다(CN 목록 밖이면 온도·입국지를 묻지 않는 등).
const row_question_pattern: Partial<Record<string, RegExp>> = {
  animal: /^animal_/,
  sfa_meat_fat: /^(animal_|sg_meat_fat_|sg_small_amount$)/,
  sfa_processed_egg: /^(animal_|sg_egg_)/,
};
type NeedQuestion = { id: string; inputs?: { id: string; label: string }[] };
// target: 이동할 화면 요소 ID. 선택 답이면 질문 카드(q_{질문}), 글자 입력이면 그 입력란(input_{입력}).
export type RowNeed<Q> = { question: Q; input?: { id: string; label: string }; target: string };
export function row_waiting_questions<Q extends NeedQuestion>(row: Pick<ChecklistRow, "id" | "needs">, unanswered: Q[], questions: Q[] = unanswered): RowNeed<Q>[] {
  if (row.needs) {
    return row.needs.flatMap((id): RowNeed<Q>[] => {
      const question = questions.find((item) => item.id === id);
      if (question) return [{ question, target: `q_${question.id}` }];
      const owner = questions.find((item) => item.inputs?.some((input) => input.id === id));
      const input = owner?.inputs?.find((item) => item.id === id);
      return owner && input ? [{ question: owner, input, target: `input_${input.id}` }] : [];
    });
  }
  const pattern = row_question_pattern[row.id];
  return pattern ? unanswered.filter((question) => pattern.test(question.id)).map((question) => ({ question, target: `q_${question.id}` })) : [];
}

// 필터: 행 상태 또는 판정 단위(봉지) 상태가 같으면 보인다. 예: COMP 필수 행 안의 상온 봉지 ‘판정 대기’도 판정 대기 필터에 나온다.
export function row_matches(row: Pick<ChecklistRow, "status" | "units">, filter: Applicability | "전체") {
  return filter === "전체" || row.status === filter || !!row.units?.some((unit) => unit.status === filter);
}

// 체크리스트 3구분(2026-12-05, 판정 대기 종류가 있는 국가에서 쓴다): 지금 준비할 서류(필수) / 제품 정보가 부족해 판정 대기
// (info · official은 ‘현지 수입자/SFA 확인 필요’ 표시) / 수록 규정 범위 밖이라 추가 조사 필요(research). 해당 없음은 넣지 않는다.
// 결과를 찾지 못한 것을 ‘필요한 서류 없음’으로 보이지 않게, 추가 조사 행은 항상 따로 보인다.
export type ChecklistSplit = { ready: ChecklistRow[]; waiting: ChecklistRow[]; research: ChecklistRow[] };
export function checklist_split(rows: ChecklistRow[]): ChecklistSplit | null {
  if (!rows.some((row) => row.wait_kind)) return null;
  return {
    ready: rows.filter((row) => row.status === "필수"),
    waiting: rows.filter((row) => row.status === "판정 대기" && row.wait_kind !== "research"),
    research: rows.filter((row) => row.status === "판정 대기" && row.wait_kind === "research"),
  };
}

const sg_required: ChecklistRow[] = [
  { id: "ccp", name: "수입허가 (CCP)", status: "필수", owner: "현지 수입자·신고대리인", timing: "선적별",
    reason: "싱가포르로 상업용 식품을 반입하기 전에 TradeNet에서 해당 화물의 수입허가를 신청합니다.", source: sg_permit },
  { id: "uen", name: "수입자 UEN", status: "필수", owner: "현지 수입자", timing: "사업자 단위",
    reason: "수입허가를 신청하기 전에 사업자 식별번호(UEN)를 발급받고 세관 계정을 활성화합니다.", source: sg_permit },
  { id: "sfa", name: "SFA 수입자 등록·면허", status: "필수", owner: "현지 수입자", timing: "사업자 단위",
    reason: "취급 식품의 분류에 맞는 수입자 등록 또는 면허를 갖췄는지 확인합니다.",
    source: source("싱가포르 식품청 · 수입자 등록·면허", sfa + "licence-permit-registration/requirements-for-licence-permit-registration-for-import-export") },
];
// 프랑스 서류·절차(2026-12-07): 운송 경로 답(eu_composite.ts fr_route)에 따라 판정·담당자를 정한다. 경로가 미정이면 누가 무엇을 확인할지 판정 대기로 둔다.
//   - DELTA IE: 프랑스에서 수입통관(자유유통 반출)할 때만 필수. 다른 회원국 통관·EU 경유는 해당 없음(그 회원국·경유 절차를 따로 안내).
//   - ENS(ICS2): EU로 들어오거나 EU를 경유하는 모든 화물에 도착 전 신고. 최초 입국 회원국 기준. 신고자는 운송인이 원칙이고 계약에 따라 다른 경제운영자가 낼 수 있다.
//   - EORI: EU에서 세관 신고(수입·경유·ENS)를 하는 경제운영자. 판매면 수입신고인, 경유면 경유 신고인·운송인.
const delta_source = source("프랑스 세관 · DELTA IE", fr_customs + "declaration-en-douane-import-et-export-delta-ie");
const ens_source = source("EU 집행위원회 · ICS2", eu_customs + "customs/customs-security/import-control-system-2_en");
const eori_source = source("EU 집행위원회 · EORI", eu_customs + "customs/customs-procedures-import-and-export/customs-operations/economic-operators-registration-and-identification-number-eori_en");
export function fr_route_rows(answers: Answers, texts: Texts = {}): ChecklistRow[] {
  const route = fr_route(answers, texts);
  const open_needs = (id: string) => (answers[id] ? undefined : [id]);
  const first_known = route.first === "fr" || route.first === "other";
  const first = first_known ? route.first_name : route.first === "unnamed" ? route.first_name : "최초 입국 회원국 미정";
  const delta: ChecklistRow = route.purpose === "sale" && route.clearance === "fr"
    ? { id: "delta", name: "세관 수입신고 (DELTA IE)", status: "필수", owner: "현지 수입자·신고대리인", timing: "선적별", source: delta_source,
      reason: `프랑스에서 수입통관(자유유통 반출)한다고 답해 프랑스 세관 DELTA IE로 수입신고합니다(최초 입국: ${first}).` }
    : route.purpose === "sale" && route.clearance === "other"
    ? { id: "delta", name: "세관 수입신고 (DELTA IE)", status: "해당 없음", owner: "—", timing: "—", source: delta_source,
      reason: `다른 EU 회원국에서 수입통관한다고 답했습니다. 수입신고는 그 회원국 세관 시스템으로 하고, 프랑스 DELTA IE 수입신고는 쓰지 않습니다(최초 입국: ${first}).`,
      follow_ups: [{ owner: "현지 수입자·신고대리인", action: "수입통관 회원국의 세관 신고 절차와 프랑스로 옮긴 뒤의 판매 신고·유통 요건을 확인하세요." }] }
    : route.purpose === "transit"
    ? { id: "delta", name: "세관 수입신고 (DELTA IE)", status: "해당 없음", owner: "—", timing: "—", source: delta_source,
      reason: "EU를 경유해 제3국으로 간다고 답했습니다. EU 수입신고 대신 경유 절차를 따릅니다.",
      follow_ups: [{ owner: "운송인·포워더", action: "EU 경유 신고(경유 절차)와 보세 보관 조건을 확인하세요." }] }
    : route.purpose === "sale"
    ? { id: "delta", name: "세관 수입신고 (DELTA IE)", status: "판정 대기", owner: "현지 수입자·신고대리인", timing: "선적 전 확인", source: delta_source,
      reason: "EU 판매 화물이지만 수입통관 회원국이 정해지지 않았습니다. 프랑스에서 통관할 때만 DELTA IE로 수입신고합니다.",
      needs: open_needs(fr_ids.clearance),
      follow_ups: [{ owner: "현지 수입자·신고대리인", action: "수입신고(자유유통 반출)를 프랑스에서 할지 다른 회원국에서 할지 정하세요." }] }
    : { id: "delta", name: "세관 수입신고 (DELTA IE)", status: "판정 대기", owner: "현지 수입자·수출 담당자", timing: "선적 전 확인", source: delta_source,
      reason: "EU 판매인지 EU 경유인지 정해지지 않았습니다. EU 판매이고 프랑스에서 통관할 때만 DELTA IE로 수입신고합니다.",
      needs: open_needs(fr_ids.purpose),
      follow_ups: [{ owner: "현지 수입자·수출 담당자", action: "계약·운송 계획에서 EU 판매 여부와 수입통관 회원국을 확정하세요." }] };
  // ENS(2026-12-07 2차): 일반 원칙(EU로 들어오거나 경유하는 화물은 도착 전 ICS2 신고)과 면제를 나눈다. 면제(위임규정 (EU) 2015/2446 제104조의
  // 열거 화물)는 원문을 대조하지 못했고, 이 앱이 다루는 상업 식품 화물은 면제로 판정하지 않는다. 그래서 행은 늘 ‘필수’다.
  const ens_where = route.purpose === "transit"
    ? route.transit_mode === "tranship" ? " 같은 항구·공항 환적 화물도 EU에 도착하므로 대상입니다(환적 신고 방식은 포워더 확인)." : " 경유 화물도 대상입니다."
    : "";
  const ens: ChecklistRow = {
    id: "ens", name: "EU 반입 사전신고 (ENS)", status: "필수", owner: "운송인(계약에 따라 포워더 등)", timing: "선적별", source: ens_source,
    reason: `일반 원칙: EU로 들어오거나 EU를 경유하는 화물은 도착 전(항공은 적재 전 최소 정보 포함) ICS2에 ENS를 신고합니다. 기준: ${first}.${ens_where} 면제: 법령에 열거된 일부 화물(위임규정 (EU) 2015/2446 제104조, 원문 미대조)에 한하며, 이 앱은 상업 식품 화물을 면제로 판정하지 않습니다.`,
    ...(first_known ? {} : {
      needs: route.purpose === "sale" || route.purpose === "transit"
        ? (route.first === "unnamed" ? [fr_ids.first_entry_state] : open_needs(fr_ids.first_entry)) : open_needs(fr_ids.purpose),
      follow_ups: [{ owner: "포워더·운송인", action: route.first === "unnamed"
        ? `‘다른 EU 회원국’에서 입국 회원국이 정해지지 않았습니다(${unnamed_reason(route.first_text)}). EU 최초 입국 회원국(양하항·도착 공항)을 목록에서 고르고 ENS 신고자(운송인 또는 계약상 다른 운영자)를 확정하세요.`
        : "EU 최초 입국 회원국(양하항·도착 공항)과 ENS 신고자(운송인 또는 계약상 다른 운영자)를 확정하세요." }],
    }),
  };
  const eori: ChecklistRow = route.purpose === "sale"
    ? { id: "eori", name: "수입신고인 EORI", status: "필수", owner: "현지 수입자(수입신고인)·신고대리인", timing: "사업자 단위", source: eori_source,
      reason: `EU 수입통관에 쓰는 경제운영자 식별번호(EORI)입니다. EU에 설립된 사업자는 설립 회원국에서 받고, 번호 하나를 EU 전역에서 씁니다(수입통관: ${route.clearance === "fr" ? "프랑스" : route.clearance === "other" ? "다른 회원국" : "미정"}).` }
    : route.purpose === "transit"
    // 경유 신고인의 EORI는 수입신고인 EORI와 다른 행(eori_transit)이다: 판매 → 경유로 바꾸면 수입신고인 EORI 체크·첨부가 따라가지 않는다.
    ? { id: "eori_transit", name: "경유 신고인·운송인 EORI", status: "필수", owner: "운송인·포워더(경유 신고인)", timing: "사업자 단위", source: eori_source,
      reason: "EU 경유 신고·ENS를 내는 경제운영자는 EORI가 필요합니다. EU 밖 사업자는 첫 세관 절차를 하는 회원국에서 받습니다." }
    : { id: "eori", name: "EORI (신고하는 경제운영자)", status: "판정 대기", owner: "현지 수입자·포워더", timing: "사업자 단위", source: eori_source,
      reason: "EU 판매면 수입신고인, 경유면 경유 신고인·운송인이 EORI를 갖춰야 합니다. 경로가 정해지지 않아 누구의 번호가 필요한지 정하지 않았습니다.",
      needs: open_needs(fr_ids.purpose),
      follow_ups: [{ owner: "현지 수입자·포워더", action: "경로를 확정하고 세관 신고를 할 경제운영자의 EORI를 확인하세요." }] };
  return [delta, ens, eori];
}

// 기본 선적서류(CI·PL·B/L 또는 AWB). 제품 특성 답에 의존하지 않아 답하기 전에도 같은 결과다.
// 체크리스트의 ‘기본 선적서류’ 묶음과 검토 중의 ‘기본 서류 먼저 보기’가 같은 행을 쓴다.
export function basic_documents(country: Country): ChecklistRow[] {
  const fr = country.code === "fr";
  const clearance = fr ? eu_clearance : sg_clearance;
  return [
    { id: "ci", name: "상업송장 (CI)", status: "필수", owner: "수출자", timing: "선적별",
      reason: "품명·수량과 거래 금액을 기재하는 상업 수출의 기본 서류입니다.", source: clearance },
    { id: "pl", name: "포장명세서 (PL)", status: "필수", owner: "수출자", timing: "선적별",
      reason: "선적 준비를 위해 포장 단위별 수량과 중량을 정리합니다.", source: fr ? eu_packing : clearance },
    { id: "transport", name: "운송서류 (B/L 또는 AWB)", status: "필수", owner: "운송인·포워더", timing: "선적별",
      reason: "해상 운송은 선하증권(B/L), 항공 운송은 항공화물운송장(AWB)을 준비합니다.", source: clearance },
  ];
}

// 완제품의 섭취 방법은 제조 단계의 증숙과 별개다. 이 행의 '필수'는 적용 기준 대조 업무를 가리킨다.
export function sg_heating_row(product: ReviewProduct, answers: Answers): ChecklistRow | null {
  if (!heating_purpose_applies(product)) return null;
  const rule = sg_rule("sg_rte_heating")!;
  const base = {
    id: rule.id, name: rule.title, official: true, official_label: "싱가포르 식품규정",
    rule: { id: rule.id, version: rule.version, data_version: sg_rules_version },
    owner: "제조사·현지 수입자", timing: "수입 전 확인",
    source: rule_source("sg_food_reg_35"), more_sources: [rule_source("sg_food_schedule_11")],
  };
  switch (answers[sg_heating_purpose]) {
    case "no": {
      const { id, name, kind, owner, timing } = rule.documents.find((item) => item.id === "sg_rte_criteria_check")!;
      const refs = part_refs(product);
      const targets = [refs.includes(null) ? unknown_target : heating_basis(product, refs)];
      return { ...base, status: "필수",
        reason: "안전을 위한 추가 가열이 필요 없다고 답했습니다. 데우거나 물을 붓는 섭취법도 즉석섭취식품(RTE) 검토 대상이 될 수 있습니다. 완제품의 섭취 방법과 식품유형에 맞는 제11부속표 기준을 확인하세요.",
        follow_ups: [{ owner: base.owner, action: "제조사는 완제품 조리 안내와 섭취 전 처리 방법을 확인하고, 현지 수입자는 제35조의 RTE 정의와 제11부속표의 해당 미생물 기준을 대조하세요." }],
        documents: [{ id, name, kind, owner, timing, targets }],
      };
    }
    case "yes":
      return { ...base, status: "판정 대기", wait_kind: "official",
        reason: "섭취 전 안전을 위해 가열해야 한다고 답했습니다. 제35조(2)(b)는 컵라면 등을 즉석섭취식품(RTE)에 포함합니다. 떡류 구성품이나 포장 모양만으로는 완제품이 명시 품목에 해당하는지 알 수 없어 적용 기준을 확인해야 합니다.",
        follow_ups: [{ owner: base.owner, action: "제조사는 안전 가열의 목적과 조리 지침을 제시하고, 현지 수입자는 제35조의 명시 품목에 해당하는지 확인하세요. 비즉석섭취식품이면 제35조(1A)와 제11부속표 제3부에서 해당 품목 기준을 대조하세요." }],
      };
    default:
      return { ...base, status: "판정 대기", wait_kind: "info", needs: [sg_heating_purpose],
        reason: "완제품을 먹기 전 가열하는 목적이 확인되지 않았습니다. 공장 증숙 여부나 보관 온도만으로는 이 목적을 알 수 없습니다.",
        follow_ups: [{ owner: "제조사", action: "완제품 조리 지침에서 가열이 안전을 위한 필수 단계인지, 바로 먹거나 데우기·재구성만 해도 되는지 확인하세요." }],
      };
  }
}

export function build_checklist(country: Country, product: ReviewProduct, answers: Answers, texts: Texts = {}): ChecklistGroup[] {
  const fr = country.code === "fr";
  const common = basic_documents(country);
  const sg = country.code === "sg";
  const { unknown: animal_unknown, conflict: animal_conflict, ...animal } = animal_finding(product, answers, sg);
  // 싱가포르 제품 관리 확인값 충돌: 관련 행(동물성 원료·육류·유지·가공란)에 같은 안내를 붙인다. 판정 대기면 종류는 ‘제품 정보 불일치’.
  const conflicts = sg ? conflict_parts(product).map(conflict_note) : [];
  const conflict_of = (status: Applicability) => conflicts.length
    ? { conflicts, ...(status === "판정 대기" ? { wait_kind: "conflict" as const } : {}) } : {};
  // 싱가포르 판정 대기 종류: 유무를 모르는 구성품이 있으면 정보 부족(info), 모두 알면 원료 종류별 서류를 현지 수입자가 확인(official).
  const animal_wait = sg && animal.status === "판정 대기"
    ? { wait_kind: (animal_conflict ? "conflict" : animal_unknown === 0 ? "official" : "info") as WaitKind } : {};
  const additional: ChecklistRow[] = [{
    // 프랑스: 복합식품 COMP는 아래 공식 규칙 행에서만 판단한다. 이 시연 행은 그 밖의 위생 요건으로 범위를 좁혀 같은 서류에 다른 지시를 주지 않는다.
    id: "animal", name: fr ? "동물성 원료 관련 기타 위생 요건 (COMP 외)" : "동물성 원료 관련 서류·평가 자료",
    ...animal, owner: animal.status === "해당 없음" ? "—" : "공급처·현지 수입자",
    reason: fr ? `복합식품 공식 증명서(COMP)는 ‘EU 공식 증명서(COMP) 준비’ 항목에서 판단합니다. 이 항목은 그 밖의 동물성 원료 위생 요건(시연 예시)입니다. ${animal.reason}` : animal.reason,
    timing: animal.status === "해당 없음" ? "—" : "선적 전 확인", source: fr ? eu_composite : sg_food, ...animal_wait,
    ...(conflicts.length ? { conflicts } : {}),
  }];
  if (fr) {
    const comp = fr_comp_finding(product, answers, texts);
    additional.push({
      id: "eu_comp", name: "EU 복합식품 반입 증명 (COMP·사적증명서·TRANSIT-COMP)", official: true, official_label: "EU 공식 규칙",
      status: comp.status, reason: comp.reason, follow_ups: comp.follow_ups, source: eu_composite_source,
      more_sources: [eu_composite_table, eu_composite_qna, eu_residue_source],
      units: comp.units.length ? comp.units : undefined, scope_basis: comp.scope_basis,
      // 담당자·준비 시점·부족한 입력은 판정이 정한다(eu_composite.ts). 관할 당국 발급은 COMP 필수 단위가 있을 때만.
      owner: comp.owner, timing: comp.timing, needs: comp.needs,
      documents: comp.documents.length ? comp.documents : undefined,
      approval_label: "실제 발급 여부",
      approval: comp.status === "필수" ? comp.documents.some((doc) => doc.id === "comp_certificate" || doc.id === "transit_comp")
        ? "공식 증명서 · 아직 확인되지 않음 (생산국 관할 당국 발급 전)" : "사적증명서 · 아직 확인되지 않음 (수입 식품사업자 서명 전)" : undefined,
    });
    // CN 목록 밖(Q&A 1.12)·제20조(4)(Q&A 2.13·2.19)로 복합식품 증명이 필요 없어도 가공 동물성 원료 요건은 남긴다.
    // 체크·증빙은 대상 단위(봉지)에 묶은 서류 하나로 기록한다(2026-12-07 3차): 대상이 A 봉지 → B 봉지로 바뀌면 다른 기록이다.
    if (comp.ppao.length) additional.push({
      id: "eu_ppao", name: "가공 동물성 원료 요건 (규정 (EC) 853/2004 제6조(4))", status: "필수", owner: "현지 수입자(EU 수입 식품사업자)", timing: "선적 전 확인",
      documents: [{ id: "ppao_origin", name: `가공 동물성 원료의 원산지·생산 시설 자료와 853/2004 제6조(4) 대조 기록 · ${comp.ppao.join(", ")}`, owner: "현지 수입자·원료 공급처", targets: comp.ppao_targets }],
      source: eu_composite_qna,
      reason: `${comp.ppao.join(", ")}은(는) 복합식품 증명 대상이 아니지만, 들어 있는 가공 동물성 원료가 규정 (EC) 853/2004 제6조(4)(EU 반입이 허용된 국가·승인 시설 원료 등)를 충족하는지 수입 식품사업자가 확인해야 합니다(Q&A 1.12·2.19).`,
      follow_ups: [{ owner: "현지 수입자·원료 공급처", action: `${comp.ppao.join(", ")}의 가공 동물성 원료 원산지·생산 시설 자료를 받아 853/2004 제6조(4) 요건과 대조하세요.` }],
    });
  }
  if (!fr) {
    const sfa = sfa_meat_fat_finding(product, answers);
    const meat_rule = sg_rule("sg_meat_fat_small_amount")!;
    additional.push({
      id: "sfa_meat_fat", name: "SFA 평가·승인용 자료 준비 (육류·동물성 유지 포함 식품)", official: true,
      status: sfa.status, reason: sfa.reason, follow_ups: sfa.follow_ups, source: rule_source("sfa_classification_faq"),
      more_sources: [rule_source("sfa_classification_table")],
      owner: sfa.status === "해당 없음" ? "—" : "수출자·제조사·현지 수입자",
      timing: sfa.status === "해당 없음" ? "—" : "수입 전 평가 요청",
      documents: sfa.documents.length ? sfa.documents : undefined,
      approval: sfa.status === "필수" ? "SFA 승인 · 아직 확인되지 않음 (SFA 회신 전)" : undefined,
      submit: { name: "SFA Online Feedback Form (제출 창구)", url: sfa_feedback_form },
      ...(sfa.status === "판정 대기" ? { wait_kind: "info" as const } : {}),
      ...conflict_of(sfa.status),
      rule: { id: meat_rule.id, version: meat_rule.version, data_version: sg_rules_version },
    });
    const egg = sg_processed_egg_finding(product, answers);
    const egg_rule = sg_rule("sg_processed_egg")!;
    additional.push({
      id: "sfa_processed_egg", name: "가공란 승인 출처·위생증명서 (달걀 자체 형태가 든 식품)", official: true,
      status: egg.status, reason: egg.reason, follow_ups: egg.follow_ups, source: rule_source("sfa_import_eggs"),
      more_sources: ["sfa_classification_table", "sfa_overseas_accreditation", "sfa_approved_countries", "sfa_import_overview"].map(rule_source),
      owner: egg.status === "해당 없음" ? "—" : "제조사·수출국 관할 당국·현지 수입자",
      timing: egg.status === "해당 없음" ? "—" : egg.status === "필수" ? "첫 수입 전·선적별" : "선적 전 확인",
      documents: egg.documents.length ? egg.documents : undefined, approval: egg.approval, approval_label: "실제 승인·발급 여부",
      ...(egg.wait_kind ? { wait_kind: egg.wait_kind } : {}),
      ...(conflicts.length ? { conflicts } : {}),
      rule: { id: egg_rule.id, version: egg_rule.version, data_version: sg_rules_version },
    });
    const heating = sg_heating_row(product, answers);
    if (heating) additional.push(heating);
    const uncovered = sg_uncovered_animal(product, answers);
    if (uncovered.length) additional.push({
      id: "sg_uncovered_animal", name: "수록 규칙 밖 동물성 원료 · 추가 조사 필요", status: "판정 대기", wait_kind: "research",
      owner: "수출 담당자·현지 수입자", timing: "선적 전 확인", source: sg_food,
      reason: `${uncovered.join(", ")}에 동물성 원료가 있지만 육류·동물성 유지도, 달걀도 아니라고 답했습니다. 이 원료에는 별도 품목 요건을 확인해야 합니다(예: 수산물이면 Fish & Fish Products 요건, 유제품이면 가공식품 요건).`,
      follow_ups: [{ owner: "수출 담당자·현지 수입자", action: `${uncovered.join(", ")}의 동물성 원료 종류(수산물·유제품 등)를 확인하고 SFA 품목별 수입 요건에서 해당 품목을 대조하세요.` }],
    });
  }
  if (fr) additional.push({
    id: "rita", name: "통관상 원산지·수입 예정일 기준 조치", status: "판정 대기",
    owner: "현지 수입자·수출 담당자", timing: "선적 전 확인", source: fr_rita,
    reason: "RITA 조회에는 현지 품목코드, 통관상 원산지와 수입 예정일이 필요합니다. 완제품 제조국은 별도 정보입니다.",
    follow_ups: [{ owner: "현지 수입자·수출 담당자", action: "통관상 원산지와 수입 예정일을 확인해 RITA 조치를 대조하세요." }],
  });
  // 싱가포르: 수록 범위 밖의 품목 요건은 ‘추가 조사 필요’(research)로 남긴다.
  additional.push(fr ? {
    id: "inspection", name: "비동물성 식품 강화 검사 등 지정 품목 요건 (이행규정 (EU) 2019/1793 등)", status: "판정 대기", owner: "현지 수입자·수출 담당자", timing: "선적 전 확인",
    reason: "복합식품 반입 증명과 별도 항목입니다. 쌀·고춧가루 같은 비동물성 원료나 제품이 이행규정 (EU) 2019/1793 부속서(강화 검사·특별 조건)에 해당하는지는 품목(CN), 원산지, 수입 예정일에 적용되는 개정 판본으로 확인해야 하며, 앱은 그 목록을 대조하지 않았습니다.",
    source: eu_controls,
    follow_ups: [{ owner: "현지 수입자·수출 담당자", action: "제품과 비동물성 원료의 CN·원산지를 수입 예정일 기준 2019/1793 부속서 판본과 대조하세요." }],
  } : {
    id: "inspection", name: "수록 범위 밖 SFA 품목 요건 · 추가 조사 필요", status: "판정 대기", wait_kind: "research",
    owner: "현지 수입자·수출 담당자", timing: "선적 전 확인", source: sg_food,
    reason: "싱가포르 검토 범위는 소량 육류·동물성 유지 평가, 가공란 요건, 떡류 구성품이 확인된 완제품의 섭취 전 가열 목적과 미생물 기준 확인입니다. 수산물, 신선 과일·채소, 쌀, 곤충, 신규 식품, 식품첨가물, 유전자변형 식품 등의 품목별 수입 요건은 추가 조사가 필요합니다.",
    follow_ups: [{ owner: "현지 수입자·수출 담당자", action: "제품의 원료·품목을 SFA 품목별 수입 요건(수록 범위 밖 품목)과 대조하세요." }],
  });
  // 미팅 데모와 같은 순서: 추가 확인 → 기본 선적서류 → 국가별 서류·절차
  return [
    { title: "추가 확인", rows: additional },
    { title: "기본 선적서류", rows: common },
    { title: `${country.name} 서류·절차`, rows: fr ? fr_route_rows(answers, texts) : sg_required },
  ];
}
