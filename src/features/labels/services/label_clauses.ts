// 12/4 박진혁(최유진 PM 요청): 라벨 미리보기 굵은 항목명을 누르면 관련 법령 조항과 한국어 요약을 작은 팝업으로 보여 준다.
// - 조항 요약은 기존 보존 자료(regulatory_evidence.ts의 clause_catalog)를 그대로 재사용한다. 새 조항·요약을 만들지 않는다.
// - 항목별 연결은 "보유 조항 요약이 그 항목을 직접 언급하는 경우"만 둔다. 근거가 부족한 항목은 연결하지 않고(팝업 없음) 아래 기록에 남겨 후속 법령 자료 보완 대상으로 둔다.
//   제조원·수출자·수입자·책임사업자를 각각 독립적인 법정 필수 항목으로 가정하지 않는다(보유 요약이 언급하는 범위만 연결).
// - 팝업에는 조항 번호와 한국어 요약만 보인다. 법령 전체 명칭·링크·판본·최신성은 내부 데이터(clause_catalog)에 그대로 남아 있고 팝업에는 넣지 않는다.
// - 연결이 있다는 것은 법령 적합성 확인이 아니다(legal_approval·print_ready는 그대로 false).
import type { LabelCountry } from './label_generator';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시 (pdf_review_document.ts와 같은 방식)
import { clause_catalog } from './regulatory_evidence.ts';

const refs: Record<LabelCountry, Record<string, string[]>> = {
  fr: {
    net_weight: ['Article 9'],
    ingredients: ['Article 18', 'Article 22'],
    allergens: ['Article 21'],
    storage: ['Article 25'],
    instructions: ['Article 25'],
    expiry_date: ['Article 24'],
    origin: ['Article 26'],
    operator: ['Article 9'],
    nutrition: ['Article 30'],
  },
  sg: {
    net_weight: ['Regulation 5'],
    ingredients: ['Regulation 5'],
    allergens: ['Regulation 5'],
    storage: ['Regulation 5', 'Regulation 10'],
    instructions: ['Regulation 5'],
    expiry_date: ['Regulation 10'],
    lot: ['Regulation 5', 'Regulation 6'],
    origin: ['Regulation 5'],
    importer: ['Regulation 5'],
    operator: ['Regulation 5'],
    nutrition: ['Regulation 8A'],
  },
};
// 근거 부족으로 연결하지 않은 항목(후속 법령 자료 보완 대상). 보유 조항 요약이 직접 언급하지 않거나 근거 조항 자체가 없다.
export const clause_gaps: Record<LabelCountry, string[]> = {
  fr: ['count', 'unit_quantity', 'gross', 'precaution', 'production_date', 'lot', 'manufacturer', 'exporter', 'importer'],
  sg: ['count', 'unit_quantity', 'gross', 'precaution', 'production_date', 'manufacturer', 'exporter'],
};
export type RowClause = { ref: string; summary: string };
// 항목(줄 키)에 연결된 조항. 없으면 빈 배열(= 팝업을 열지 않는다).
export function clauses_for_row(country: LabelCountry, row_key: string): RowClause[] {
  const list = (clause_catalog as Record<LabelCountry, readonly { ref: string; summary_ko: string }[]>)[country];
  return (refs[country][row_key] ?? []).flatMap(ref => { const c = list.find(x => x.ref === ref); return c ? [{ ref: c.ref, summary: c.summary_ko }] : []; });
}
// 한 줄에 두 항목명이 합쳐 보이는 경우(수입자 / 책임사업자)는 두 항목의 조항을 중복 없이 모은다.
export function clauses_for_rows(country: LabelCountry, row_keys: string[]): RowClause[] {
  const seen = new Set<string>();
  return row_keys.flatMap(k => clauses_for_row(country, k)).filter(c => !seen.has(c.ref) && seen.add(c.ref));
}
