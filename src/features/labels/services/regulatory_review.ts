import type { map_product } from '../adapters/product_mapper';
import type { LabelCountry, LabelPack } from './label_generator';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { eu_doc, eurlex_txt, source_urls } from './source_urls.ts';
// 일반 표시 검토만 지원한다. 품목별 의무, 예외, 법적 승인 및 최신성 자동 판정은 하지 않는다.
// 2026-12-14 판본 대조 범위와 예외는 ../legal_review.md에 기록한다.
//  SG 5(4)(e)는 현지 수입자 이름·주소와 원산지를 한 항목에서 함께 요구한다(A06·A08 모두 맞음). 8A=영양정보 패널(영양 강조 시), 184C=Nutri-Grade 음료 영양정보, 10=기한 표시(Second Schedule)는 원문에 있음.
export const regulation_sources = {
  fr: eurlex_txt(eu_doc.eu_1169_consolidated),
  sg: source_urls.sfa_labelling_page,
};
export type ReviewStatus = 'input_present' | 'input_needed' | 'review';
export function review_regulations(product: ReturnType<typeof map_product>, country: LabelCountry, pack: LabelPack) {
  const fr = country === 'fr';
  const checks: { id: string; topic: string; status: ReviewStatus; reason: string; reference: string }[] = [];
  const add = (id: string, topic: string, status: ReviewStatus, reason: string, eu: string, sg: string) => checks.push({id,topic,status,reason,reference:fr?eu:sg});
  const has_text = (key: string) => product.fields.some(f=>f.key===key && f.status==='confirmed' && f.usable && typeof f.raw==='string' && f.raw.trim().length>0);
  const outer = pack==='outer';
  add('A01','표시 언어 및 식품명',has_text('product.name_en')?'input_present':'input_needed','등록 명칭과 실제 현지어 법정 식품명은 별도 검토','Art. 9, 15, 17; Code de la consommation R412-7','Reg. 5(2), 5(4)(a)');
  add('A03','순내용량',!outer && product.net_content.confirmed!==null?'review':'input_needed',outer?'외박스 용도·입수량·순량 검증 필요':'확인된 순량과 등록값 일치 및 표시 단위 확인 필요','Art. 9, 23; Annex IX','Reg. 5(4)(d)');
  add('B02','원재료·복합 원재료',product.components.length>0 && product.components.every(c=>c.ingredients_confirmed && c.ingredients.length>0)?'input_present':'input_needed','실제 투입 순서·하위 성분·현지어·표시 예외 검토','Art. 18–20; Annex VII','Reg. 5(4)(b)');
  add('B04','함량 및 첨가물','review','등록 함량의 기준, 첨가물의 품목별 허용 및 표시 조건 확인','Art. 22; Annex VII–VIII; EC 1333/2008','Reg. 5(4)(b)(vi), (c), (f), 15–28, 151A');
  add('C01','알레르기 및 교차접촉','review','등록 후보와 완전성, 예외·농도·위험 평가 확인','Art. 21, 36; Annex II','Reg. 5(4)(b)(vii), 5(4)(ea)');
  add('A06','현지 책임사업자','input_needed','대상 시장의 책임 주체 및 실제 주소 미연동','Art. 8–9','Reg. 5(4)(e)');
  add('A08','원산지','review','제조국과 법적 원산지는 별개이며 표시 의무 및 조건 확인','Art. 26; EU 2018/775','Reg. 5(4)(e)');
  add('A09','로트 및 생산분','input_needed','실제 생산분 식별 정보 미연동; 예외 별도 검토','Directive 2011/91/EU Art. 2–5; Code de la consommation R412-3~6','Reg. 5(4)(da), 6(4)–(5)');
  add('A10','기한 표시','input_needed','실제 날짜 미연동; 기한 유형 및 품목별 의무 확인','Art. 24; Annex X','Reg. 10; Second Schedule');
  add('A11','보관·사용 방법',!outer && has_text('product.storage_condition')?'input_present':'input_needed','포장별 상세 조건과 조리 문구 확인','Art. 9(1)(j), 25, 27','Reg. 5(4)(fa), 10(3)');
  add('E01','영양표','review','기준량·품목·면제·강조 문구와 영양표 적용 조건 확인','Art. 9, 16, 30–34; Annex V, XIV–XV','Reg. 8A, 79(2), 184C; Twelfth Schedule');
  add('G02','포장 및 가독성','review','라벨 부착 면적을 최대 표면적 또는 전체 표면적으로 간주하지 않음; 실제 치수·가독성 검토','Art. 13, 16','Reg. 5(3), 5(7), 6(4), 10(4)');
  add('G04','포장별 표시 범위','review',outer?'외박스의 유통 용도·판매 단위·동봉 문서 및 표시 의무 확인':'개별 판매 단위 및 소형 포장 예외 확인; 자동 생략 금지','Art. 8, 16','Reg. 6, 7');
  add('H01','강조·건강·의료 문구','review','강조 문구별 조건·비교 대상·증빙 및 오인 가능성 확인','Art. 7; EC 1924/2006','Reg. 8A, 9, 9A, 9B');
  return {country,pack,source_signature:JSON.stringify(product.source),checks,source:regulation_sources[country],legal_approval:false as const};
}
