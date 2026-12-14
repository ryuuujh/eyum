// 프랑스 규제 기준자료의 시드와 DB 입력 계약. 운영 화면은 조회한 판본을 검토 제품에 전달한다.
import { z } from "zod";
import { eu_cn_2026, eu_cn_2026_source } from "./eu_cn_2026";

const food_site = "https://food.ec.europa.eu/";
export const eu_composite_source = {
  name: "EU 집행위원회 · 복합식품 반입 요건", url: `${food_site}horizontal-topics/international-affairs/eu-entry-conditions/composite-products_en`, checked_on: "2026-12-01",
};
export const eu_composite_table = {
  name: "EU 집행위원회 · 복합식품 요건표(PDF)",
  url: `${food_site}document/download/46e169fa-b69c-446b-a25d-e5ebe5137933_en?filename=ia_ic_composite-prods_table-cp.pdf`, checked_on: "2026-12-01",
};
export const eu_residue_source = {
  name: "EU 집행위원회 · 복합식품 잔류물질 요건(공고 C/2026/3013 5.3절)",
  url: "https://eur-lex.europa.eu/legal-content/EN/TXT/PDF/?uri=CELEX%3A52026XC03013#page=12", checked_on: "2026-12-07",
};
export const eu_composite_qna = {
  name: "EU 집행위원회 · 복합식품 Q&A(2026-09-08판, PDF)",
  url: `${food_site}document/download/caef7035-91fc-491a-a0b2-b40dad2ec43b_en?filename=ia_ic_composite-prods_qandas.pdf`, checked_on: "2026-12-01",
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

const fr_answer_guide = {
  residue: { reason: "직접 배합한 유제품 등은 해당 품목에 대한 생산국의 잔류물질 관리계획·등재를 확인해요.", evidence: "제품 배합표·원료 명세서·공급처 회신" },
  processed: { reason: "가공 동물성 원료가 들어가면 EU 복합식품 증명서 검토를 이어가요.", evidence: "원료 명세서·공급처 회신" },
  packaging: { reason: "어떤 원료가 같은 봉지에 들어가는지에 따라 증명서를 검토할 단위가 달라져요.", evidence: "구성품별 포장 사양서·실제 포장" },
  plant: { reason: "같은 봉지에 식물성 원료도 들어가는지 확인해 복합식품 분류를 검토해요.", evidence: "해당 봉지의 원재료 표시·배합표" },
  character: { reason: "식물성 원료가 제품의 주된 특성을 바꾸는지에 따라 복합식품 분류가 달라져요.", evidence: "제품 사양서·배합표·제조사 설명" },
  temp: { reason: "보관과 운송에 필요한 온도에 따라 확인할 증명서 유형이 달라져요.", evidence: "제조사 보관 지침·운송 온도 조건" },
  cn: { reason: "이 제품의 CN 코드가 규정 목록에 있는지에 따라 확인할 요건이 달라져요.", evidence: "CN 8자리와 대조한 규정 조항·수입자 또는 통관 대리인의 확인 자료" },
  cn_exists: { reason: "형식이 맞아도 EU CN에 없는 코드면 목록 안·밖을 정할 수 없어요. 앱은 2026년 EU CN 목록만 갖고 있어요.", evidence: "수입 연도 기준 TARIC·RITA 조회 결과" },
  meat: { reason: "상온 보관 가능 복합식품은 육제품·초유 제품이 있는지에 따라 공식 증명서(COMP)와 사적증명서가 갈려요.", evidence: "원료 명세서·공급처 회신" },
  bone: { reason: "젤라틴·콜라겐이 반추동물 뼈에서 왔으면 COMP와 함께 TSE 요건을 따로 확인해요.", evidence: "젤라틴·콜라겐 원료 규격서·원산지 자료" },
  minor: { reason: "가공 동물성 원료가 첨가물·향료·효소나 비타민 D3뿐이면 사적증명서가 필요 없어요(제20조(4)).", evidence: "원료 명세서" },
  capsule: { reason: "반추동물 뼈 유래가 아닌 젤라틴 캡슐뿐이면 사적증명서가 면제돼요(2022/2292 제22조 제2항 (b)). 젤라틴·콜라겐을 원료로 쓰면 면제가 아니에요.", evidence: "캡슐 원료 규격서·배합표" },
  transit_mode: { reason: "육상 경유와 같은 항구·공항 환적은 국경검사·CHED-P 요건이 달라요.", evidence: "포워더 운송 계획" },
  purpose: { reason: "EU에서 판매하는지, EU를 경유해 제3국으로 가는지에 따라 반입 증명과 세관 신고가 달라져요.", evidence: "수입자와의 계약·운송 계획" },
  first_entry: { reason: "국경검사(BCP)와 반입 사전신고(ENS)는 EU에 처음 도착하는 회원국에서 해요.", evidence: "B/L·AWB의 양하항·도착 공항, 포워더 운송 계획" },
  clearance: { reason: "프랑스 세관 수입신고(DELTA IE)는 프랑스에서 통관할 때만 해요.", evidence: "현지 수입자·신고대리인 확인" },
} satisfies Record<keyof typeof fr_why, { reason: string; evidence: string }>;

function source(name: string, url: string) {
  return { name, url, checked_on: "2026-11-30" };
}
const fr_customs = "https://www.douane.gouv.fr/services-en-ligne/";
const eu_customs = "https://taxation-customs.ec.europa.eu/";
const eu_food = "https://food.ec.europa.eu/horizontal-topics/";
const eu_trade = "https://trade.ec.europa.eu/access-to-markets/en/content/";
const taric = source("EU 집행위원회 · TARIC 품목 분류", eu_customs + "online-services/online-services-and-databases-customs/eu-customs-tariff-taric_en");
const eu_clearance = source("EU Access2Markets · 수입 절차", eu_trade + "guide-import-goods");
const eu_packing = source("EU Access2Markets · 포장명세서", eu_trade + "additional-customs-clearance-documents");
const eu_composite = source("EU 집행위원회 · 복합식품 반입 요건", eu_food + "international-affairs/eu-entry-conditions/composite-products_en");
const eu_controls = source("EU 집행위원회 · 비동물성 식품 공식 검사", eu_food + "official-controls-and-enforcement/imported-products/contact-details-bcps-and-cps-food-and-feed-non-animal-origin_en");
const fr_rita = source("프랑스 세관 · RITA", fr_customs + "tarif-douanier-communautaire-et-national-rita");

const delta_source = source("프랑스 세관 · DELTA IE", fr_customs + "declaration-en-douane-import-et-export-delta-ie");
const ens_source = source("EU 집행위원회 · ICS2", eu_customs + "customs/customs-security/import-control-system-2_en");
const eori_source = source("EU 집행위원회 · EORI", eu_customs + "customs/customs-procedures-import-and-export/customs-operations/economic-operators-registration-and-identification-number-eori_en");

export const bundled_fr_reference = {
  schema_version: 1 as const, cn_source: eu_cn_2026_source, codes: eu_cn_2026,
  art20_cn, r630_candidates, gelatine_sources, capsule_clause, exempt_attestation_clause,
  sources: { eu_composite_source, eu_composite_table, eu_residue_source, eu_composite_qna, taric,
    eu_clearance, eu_packing, eu_composite, eu_controls, fr_rita, delta_source, ens_source, eori_source },
  unverified: eu_composite_unverified, why: fr_why, answer_guide: fr_answer_guide,
};

const nonempty = z.string().trim().min(1);
const date = z.iso.date();
const url = z.url({ protocol: /^https$/ });
const citation = z.object({ name: nonempty, url });
const source_keys = Object.keys(bundled_fr_reference.sources) as (keyof typeof bundled_fr_reference.sources)[];
const question_keys = Object.keys(fr_why) as (keyof typeof fr_why)[];
const headings = z.array(z.string().regex(/^(?:\d{4}|\d{6}|\d{8})$/)).nonempty();
const reference_schema = z.object({
  schema_version: z.literal(1),
  // These questions ask about 2026 imports; a different annual edition requires a matching questionnaire.
  cn_source: z.object({ year: z.literal(2026), regulation: nonempty, applies_from: date, file: nonempty, checked_on: date, count: z.number().int().positive() }),
  codes: z.record(z.string().regex(/^\d{4}$/), z.string().regex(/^\d{4}(?: \d{4})*$/)),
  art20_cn: z.object({ version: nonempty, checked_on: date, headings }),
  r630_candidates: z.object({ checked_on: date, headings }),
  gelatine_sources: z.object({ checked_on: date, r2025_637: nonempty, r2026_908: nonempty }),
  capsule_clause: nonempty, exempt_attestation_clause: nonempty,
  sources: z.record(z.enum(source_keys), citation.extend({ checked_on: date })),
  unverified: z.array(citation), why: z.record(z.enum(question_keys), nonempty),
  answer_guide: z.record(z.enum(question_keys), z.object({ reason: nonempty, evidence: nonempty })),
}).refine((data) => {
  let count = 0;
  for (const value of Object.values(data.codes)) {
    const suffixes = value.split(" ");
    if (new Set(suffixes).size !== suffixes.length) return false;
    count += suffixes.length;
  }
  return count === data.cn_source.count;
}, "CN 목록의 코드가 중복되거나 수록 건수가 다릅니다.");

export type FrReference = z.infer<typeof reference_schema>;

export function parse_fr_reference(value: unknown): FrReference {
  return reference_schema.parse(value);
}
