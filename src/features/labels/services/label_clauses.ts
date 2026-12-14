// 12/4 박진혁(최유진 PM 요청): 라벨 미리보기 굵은 항목명을 누르면 관련 법령 조항과 한국어 요약을 작은 팝업으로 보여 준다.
// - 조항 요약은 기존 보존 자료(regulatory_evidence.ts의 clause_catalog)를 그대로 재사용한다. 새 조항·요약을 만들지 않는다.
// - 항목별 연결은 "보유 조항 요약이 그 항목을 직접 언급하는 경우"만 둔다. 근거가 부족한 항목은 연결하지 않고(팝업 없음) 아래 기록에 남겨 후속 법령 자료 보완 대상으로 둔다.
//   제조원·수출자·수입자·책임사업자를 각각 독립적인 법정 필수 항목으로 가정하지 않는다(보유 요약이 언급하는 범위만 연결).
// - 팝업에는 조항 번호와 한국어 요약만 보인다. 법령 전체 명칭·링크·판본·최신성은 내부 데이터(clause_catalog)에 그대로 남아 있고 팝업에는 넣지 않는다.
// - 연결이 있다는 것은 법령 적합성 확인이 아니다(legal_approval·print_ready는 그대로 false).
import type { LabelCountry } from './label_generator';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { clause_catalog } from './regulatory_evidence.ts';

const refs: Record<LabelCountry, Record<string, string[]>> = {
  fr: {
    net_weight: ['Article 9', 'Article 23'],
    ingredients: ['Article 18', 'Article 22'],
    allergens: ['Article 21'],
    storage: ['Article 25'],
    instructions: ['Article 25', 'Article 27'],
    lot: ['R412-3~6', 'Directive 2011/91/EU Art. 2–5'],
    expiry_date: ['Article 24'],
    origin: ['Article 26'],
    operator: ['Article 9'],
    nutrition: ['Article 30', 'Article 31', 'Article 32'],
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
    nutrition: ['Regulation 8A', 'Regulation 79', 'Regulation 184C'],
  },
};
// 근거 부족으로 연결하지 않은 항목(후속 법령 자료 보완 대상). 보유 조항 요약이 직접 언급하지 않거나 근거 조항 자체가 없다.
export const clause_gaps: Record<LabelCountry, string[]> = {
  fr: ['count', 'unit_quantity', 'gross', 'precaution', 'production_date', 'manufacturer', 'exporter', 'importer'],
  sg: ['count', 'unit_quantity', 'gross', 'precaution', 'production_date', 'manufacturer', 'exporter'],
};
export type RowClause = { ref: string; summary: string };
// 2026-12-12(담당자 요청): 필수 표시 사항 전체를 나열하는 포괄 조항
// (SG 식품규정 Regulation 5, FR EU 1169/2011 Article 9)은 줄마다 반복하지 않고 라벨 제목(제품명) 줄 [확인] 창 맨 위에 한 번만 보인다
// (같은 날 담당자 요청). 출처 링크는 [출처↗](basis_links).
// 줄 연결(refs)은 기록으로 남기고, 줄 팝업에서만 뺀다. 포괄 조항만 연결된 줄은 줄 팝업이 없다.
export const sheet_clause_refs: Record<LabelCountry, string[]> = { fr: ['Article 9'], sg: ['Regulation 5'] };
// 2026-12-12(FR 출처 정리 §101): FR 제품명 [확인] 맨 위에 핵심 묶음(법령 · 집행위 해설 · DGCCRF 요약)을 한 번에 보인다.
export const sheet_clause_basis: Record<LabelCountry, string> = { fr: 'EU 1169/2011 제9조 · 집행위 Q&A 고시 · DGCCRF 표시 안내', sg: '싱가포르 식품규정 5' };
function clause_of(country: LabelCountry, ref: string): RowClause[] {
  const list = (clause_catalog as Record<LabelCountry, readonly { ref: string; summary_ko: string }[]>)[country];
  const c = list.find(x => x.ref === ref);
  return c ? [{ ref: c.ref, summary: c.summary_ko }] : [];
}
export function sheet_clauses(country: LabelCountry): RowClause[] {
  return sheet_clause_refs[country].flatMap(ref => clause_of(country, ref));
}
// 항목(줄 키)에 연결된 조항. 없으면 빈 배열(= 팝업을 열지 않는다).
export function clauses_for_row(country: LabelCountry, row_key: string): RowClause[] {
  return (refs[country][row_key] ?? []).filter(ref => !sheet_clause_refs[country].includes(ref)).flatMap(ref => clause_of(country, ref));
}
// 한 줄에 두 항목명이 합쳐 보이는 경우(수입자 / 책임사업자)는 두 항목의 조항을 중복 없이 모은다.
export function clauses_for_rows(country: LabelCountry, row_keys: string[]): RowClause[] {
  const seen = new Set<string>();
  return row_keys.flatMap(k => clauses_for_row(country, k)).filter(c => !seen.has(c.ref) && seen.add(c.ref));
}
