// 대조를 마친 공개 결정과 담당자가 원본을 확인한 팀 기록만 후보에 연결한다.
import type { Comparison, ComparisonRow, comparison_facts } from "./hs_comparison";

export type CustomsCase =
  | { kind: "ruling"; reference: string; issuer: string; url: string; description: string; compare: string; checked_on: string }
  | { kind: "import_declaration" | "customs_clearance"; reference: string; document_on: string; checked_on: string };

const rice_cup_ruling: CustomsCase = {
  kind: "ruling", reference: "DEBTI36418/25-1", issuer: "독일 하노버 세관",
  url: "https://ec.europa.eu/taxation_customs/dds2/ebti/ebti_details.jsp?Lang=en&selectedReference=&reference=DEBTI36418/25-1&refcountry=&valstartdate=&valstartdateto=&valenddate=&valenddateto=&suppldate=&nomenc=&nomencto=&keywordsearch=&excludekeywordsearch=&descript=&orderby=0&totalRecords=1&linkVal=&viewVal=List&keywordmatchrule=OR&specialkeyword=&excludespecialkeyword=&includesinvalid=false",
  description: "떡·칠리소스·김이 따로 포장된 컵 떡볶이입니다. 세관은 수량과 용도에서 떡이 세트의 주된 특성을 결정한다고 보았습니다.",
  compare: "현재 제품도 떡이 주된 구성인지, 떡의 형태와 조리법이 결정문 속 건조 원통형 떡과 같은지 규격서로 확인하세요.",
  checked_on: "2026-12-11",
};

function valid_date(value: unknown, today: string): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value > today) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function attach_customs_cases(result: Comparison, country: "sg" | "fr", product_id: string,
  identity: ReturnType<typeof comparison_facts>["identity"], records: unknown,
  today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10)): Comparison {
  const by_code = new Map<string, CustomsCase[]>();
  const name = identity.item_name_en?.trim().toLowerCase().replace(/[\s-]+/g, " ");
  if (country === "fr" && identity.food_type === "즉석조리식품" && name &&
    ["cup totteok", "cup tteokbokki", "tteokbokki cup", "cup topokki"].includes(name) &&
    today >= rice_cup_ruling.checked_on && today <= "2028-11-23") {
    by_code.set("19019099", [rice_cup_ruling]);
  }
  const seen = new Set<string>();
  for (const record of Array.isArray(records) ? records : []) {
    if (!record || record.verified !== true || record.product_id !== product_id || record.country !== country ||
      typeof record.code !== "string" || !/^\d{8}$/.test(record.code) ||
      !["import_declaration", "customs_clearance"].includes(record.kind) ||
      typeof record.reference !== "string" || !record.reference.trim() || record.reference.length > 80 ||
      !valid_date(record.checked_on, today) || !valid_date(record.document_on, record.checked_on)) continue;
    const reference = record.reference.trim();
    const key = JSON.stringify([record.code, record.kind, reference, record.document_on]);
    if (seen.has(key)) continue;
    seen.add(key);
    const cases = by_code.get(record.code) ?? [];
    cases.push({ kind: record.kind, reference, document_on: record.document_on, checked_on: record.checked_on });
    by_code.set(record.code, cases);
  }
  return { ...result, rows: result.rows.map((row): ComparisonRow => {
    const cases = by_code.get(row.code);
    return cases ? { ...row, customs_cases: cases } : row;
  }) };
}
