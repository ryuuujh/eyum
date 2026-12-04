// 규제 탭 3단계 체크리스트의 시연 예시 목록. 초안(stash)에서 가져왔다.
// 국가별 공식 데이터 연동과 서류 판정은 다음 작업에서 다룬다. 출처는 수동으로 확인한 안내 페이지다.
import type { Country } from "@/lib/workspace_navigation";
import { animal_finding, type Answers, type Applicability, type FollowUp, type ReviewProduct, type Texts } from "./screening";
import { sfa_feedback_form, sfa_meat_fat_finding, sfa_meat_fat_source, type SfaDocument } from "./sfa_meat_fat";
import { eu_composite_qna, eu_composite_source, eu_composite_table, fr_comp_finding, type CompUnitResult } from "./eu_composite";

export type Source = { name: string; url: string; checked_on: string };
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
};
export type ChecklistGroup = { title: string; rows: ChecklistRow[] };

// 행이 의존하는 제품 특성 질문(질문 ID 규칙). 아직 답하지 않은 질문이 있으면 체크리스트 행에 ‘답이 필요한 질문’으로 보이고 그 질문으로 이동할 수 있다.
// 기본 선적서류와 국가별 고정 절차는 질문에 의존하지 않아 답하기 전에도 그대로 판단한다.
// 프랑스 COMP 행은 질문 ID 규칙 대신 판정이 돌려준 부족한 입력(needs)을 쓴다(CN 목록 밖이면 온도·입국지를 묻지 않는 등).
const row_question_pattern: Partial<Record<string, RegExp>> = {
  animal: /^animal_/,
  sfa_meat_fat: /^(animal_|sg_meat_fat_|sg_small_amount$)/,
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

const sg_required: ChecklistRow[] = [
  { id: "ccp", name: "수입허가 (CCP)", status: "필수", owner: "현지 수입자·신고대리인", timing: "선적별",
    reason: "싱가포르로 상업용 식품을 반입하기 전에 TradeNet에서 해당 화물의 수입허가를 신청합니다.", source: sg_permit },
  { id: "uen", name: "수입자 UEN", status: "필수", owner: "현지 수입자", timing: "사업자 단위",
    reason: "수입허가를 신청하기 전에 사업자 식별번호(UEN)를 발급받고 세관 계정을 활성화합니다.", source: sg_permit },
  { id: "sfa", name: "SFA 수입자 등록·면허", status: "필수", owner: "현지 수입자", timing: "사업자 단위",
    reason: "취급 식품의 분류에 맞는 수입자 등록 또는 면허를 갖췄는지 확인합니다.",
    source: source("싱가포르 식품청 · 수입자 등록·면허", sfa + "licence-permit-registration/requirements-for-licence-permit-registration-for-import-export") },
];
const fr_required: ChecklistRow[] = [
  { id: "delta", name: "세관 수입신고 (DELTA IE)", status: "필수", owner: "현지 수입자·신고대리인", timing: "선적별",
    reason: "프랑스 본토에서 상업 수입 통관하는 조건으로 수입신고를 준비합니다.",
    source: source("프랑스 세관 · DELTA IE", fr_customs + "declaration-en-douane-import-et-export-delta-ie") },
  { id: "ens", name: "EU 반입 사전신고 (ENS)", status: "필수", owner: "운송인 측", timing: "선적별",
    reason: "프랑스 본토가 EU 최초 입국지인 운송을 기준으로 도착 전 화물 보안 정보를 신고합니다.",
    source: source("EU 집행위원회 · ICS2", eu_customs + "customs/customs-security/import-control-system-2_en") },
  { id: "eori", name: "수입자 측 EORI", status: "필수", owner: "현지 수입자 측", timing: "사업자 단위",
    reason: "EU 통관에 사용하는 경제운영자 식별번호(EORI)를 확인합니다.",
    source: source("EU 집행위원회 · EORI", eu_customs + "customs/customs-procedures-import-and-export/customs-operations/economic-operators-registration-and-identification-number-eori_en") },
];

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

export function build_checklist(country: Country, product: ReviewProduct, answers: Answers, texts: Texts = {}): ChecklistGroup[] {
  const fr = country.code === "fr";
  const common = basic_documents(country);
  const animal = animal_finding(product, answers);
  const additional: ChecklistRow[] = [{
    // 프랑스: 복합식품 COMP는 아래 공식 규칙 행에서만 판단한다. 이 시연 행은 그 밖의 위생 요건으로 범위를 좁혀 같은 서류에 다른 지시를 주지 않는다.
    id: "animal", name: fr ? "동물성 원료 관련 기타 위생 요건 (COMP 외)" : "동물성 원료 관련 서류·평가 자료",
    ...animal, owner: animal.status === "해당 없음" ? "—" : "공급처·현지 수입자",
    reason: fr ? `복합식품 공식 증명서(COMP)는 ‘EU 공식 증명서(COMP) 준비’ 항목에서 판단합니다. 이 항목은 그 밖의 동물성 원료 위생 요건(시연 예시)입니다. ${animal.reason}` : animal.reason,
    timing: animal.status === "해당 없음" ? "—" : "선적 전 확인", source: fr ? eu_composite : sg_food,
  }];
  if (fr) {
    const comp = fr_comp_finding(product, answers, texts);
    additional.push({
      id: "eu_comp", name: "EU 공식 증명서(COMP) 준비 (상온 보관 불가 복합식품)", official: true, official_label: "EU 공식 규칙",
      status: comp.status, reason: comp.reason, follow_ups: comp.follow_ups, source: eu_composite_source,
      more_sources: [eu_composite_table, eu_composite_qna],
      units: comp.units.length ? comp.units : undefined, scope_basis: comp.scope_basis,
      // 담당자·준비 시점·부족한 입력은 판정이 정한다(eu_composite.ts). 관할 당국 발급은 COMP 필수 단위가 있을 때만.
      owner: comp.owner, timing: comp.timing, needs: comp.needs,
      documents: comp.documents.length ? comp.documents : undefined,
      approval_label: "실제 발급 여부",
      approval: comp.status === "필수" ? "COMP · 아직 확인되지 않음 (생산국 관할 당국 발급 전)" : undefined,
    });
  }
  if (!fr) {
    const sfa = sfa_meat_fat_finding(product, answers);
    additional.push({
      id: "sfa_meat_fat", name: "SFA 평가·승인용 자료 준비 (육류·동물성 유지 포함 식품)", official: true,
      status: sfa.status, reason: sfa.reason, follow_ups: sfa.follow_ups, source: sfa_meat_fat_source,
      owner: sfa.status === "해당 없음" ? "—" : "수출자·제조사·현지 수입자",
      timing: sfa.status === "해당 없음" ? "—" : "수입 전 평가 요청",
      documents: sfa.documents.length ? sfa.documents : undefined,
      approval: sfa.status === "필수" ? "SFA 승인 · 아직 확인되지 않음 (SFA 회신 전)" : undefined,
      submit: { name: "SFA Online Feedback Form (제출 창구)", url: sfa_feedback_form },
    });
  }
  if (fr) additional.push({
    id: "rita", name: "통관상 원산지·수입 예정일 기준 조치", status: "판정 대기",
    owner: "현지 수입자·수출 담당자", timing: "선적 전 확인", source: fr_rita,
    reason: "RITA 조회에는 현지 품목코드, 통관상 원산지와 수입 예정일이 필요합니다. 완제품 제조국은 별도 정보입니다.",
    follow_ups: [{ owner: "현지 수입자·수출 담당자", action: "통관상 원산지와 수입 예정일을 확인해 RITA 조치를 대조하세요." }],
  });
  additional.push({
    id: "inspection", name: "지정 품목의 별도 검사 요건", status: "판정 대기", owner: "현지 수입자·수출 담당자", timing: "선적 전 확인",
    reason: "현지 품목 분류, 원료 및 원산지에 적용되는 검사 조건을 공식 자료와 대조해야 합니다.",
    source: fr ? eu_controls : sg_food,
    follow_ups: [{ owner: "현지 수입자·수출 담당자", action: "제품의 품목·원료·원산지를 지정 검사 대상과 대조하세요." }],
  });
  // 미팅 데모와 같은 순서: 추가 확인 → 기본 선적서류 → 국가별 서류·절차
  return [
    { title: "추가 확인", rows: additional },
    { title: "기본 선적서류", rows: common },
    { title: `${country.name} 서류·절차`, rows: fr ? fr_required : sg_required },
  ];
}
