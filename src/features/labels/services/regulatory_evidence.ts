import type { LabelCountry } from './label_generator';
import type { review_regulations } from './regulatory_review';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { eu_doc, eurlex_txt, source_urls } from './source_urls.ts';

// 대조한 판본과 항목별 범위는 ../legal_review.md에 기록한다. 원문 대조일은 담당자의 최신성 확인일과 구분한다.
// 대조 범위나 판정 기준 변경 시 최신 항목을 맨 앞에 추가한다. 법령 공포·시행일과 앱 대조일은 별개다.
export const evidence_history = [
  { revision:'labels-evidence-20261214-r6', compared_at:'2026-12-14',
    fr:'등록 표시 함량의 원료별 누락 확인 및 공유 구성품의 완제품 기준 함량 보류',
    sg:'등록 표시 함량의 원료별 누락 확인 및 공유 구성품의 완제품 기준 함량 보류' },
  { revision:'labels-evidence-20261214-r5', compared_at:'2026-12-14',
    fr:'조리 동작·알레르기 부정·표시 함량, 등록 열량 대조와 섭취 상태별 강조 근거 확인',
    sg:'조리 동작·알레르기 부정·표시 함량, 등록 열량 대조와 판매 상태별 강조 근거 확인' },
  { revision:'labels-evidence-20261214-r4', compared_at:'2026-12-14',
    fr:'조리·보관, 표시 함량과 원산지, 포장 강조 근거, 원본 반올림과 EU 영양표 분리 검토',
    sg:'조리·보관, 표시 함량과 원산지, 포장 강조 근거, 원본 반올림과 HPB 영양표 분리 검토' },
  { revision:'labels-evidence-20261214-r3', compared_at:'2026-12-14',
    fr:'식품명, 복합원료와 알레르기, 기존 포장의 영양 강조 대조',
    sg:'식품의 실제 명칭, 원재료와 과민반응 성분, 기존 포장의 영양 강조 대조' },
  { revision:'labels-evidence-20261214-r2', compared_at:'2026-12-14',
    fr:'무첨가 배합, 해동 판매, 냉장 식품의 기한과 보관 조건',
    sg:'무첨가·무가당 배합, 기한 글자 크기, 식용 유지와 포장 음료의 영양표 조건' },
  { revision:'labels-evidence-20261214-r1', compared_at:'2026-12-14',
    fr:'필수 표시, 첨가물과 알레르기, 영양 강조 조건',
    sg:'필수 표시, 첨가물과 과민반응 성분, 영양 강조 조건' },
] as const;
export const evidence_revision = evidence_history[0].revision;
const comparison = { compared_at: evidence_history[0].compared_at, checked_at: null, latest_verified: false } as const;
const eu = (article: number, summary_ko: string) => ({
  ...comparison, ref: 'Article ' + article, summary_ko, law: 'Regulation (EU) No 1169/2011',
  url: eurlex_txt(eu_doc.eu_1169_consolidated) + '#art_' + article, version: '2025-04-01', institution: 'EUR-Lex (유럽연합)',
});
const fr = (ref: string, summary_ko: string) => ({
  ...comparison, ref, summary_ko, law: 'Code de la consommation', institution: 'Légifrance (프랑스)',
  url: source_urls.fr_consumer_code_label_section, version: '2016-07-01',
});
const sg = (reg: string, summary_ko: string) => ({
  ...comparison, ref: 'Regulation ' + reg, summary_ko, law: 'Food Regulations',
  url: source_urls.sg_food_regulations, version: '2026-01-30 시행 통합본', institution: 'Singapore Statutes Online (싱가포르 법령 사이트)',
});

export const clause_catalog = {
  fr: [
    eu(9, '식품명, 원재료, 지정 알레르기 성분, 특정 원재료 함량, 내용량, 날짜, 보관·사용 조건, 책임사업자, 조건에 따른 원산지·사용법·알코올 도수 및 영양정보가 표시 대상이다. 관련 조항과 예외를 함께 검토해야 한다.'),
    eu(7, '성질·조성·원산지·효과 등을 오인시켜서는 안 된다. 질병 예방·치료 표현은 특별 규정에 따른 예외를 별도 확인한다.'),
    eu(8, '판매 명의 사업자 또는 해당 사업자가 EU에 설립되지 않은 경우 EU 수입자가 정보 제공 책임을 진다. 제7항의 유통 단계에서는 서류로 정보를 제공하더라도 식품명·기한·특별 보관 및 사용 조건·책임사업자 정보는 외부 포장에도 표시한다.'),
    eu(13, '필수 정보는 눈에 잘 띄고 읽기 쉬워야 한다. 일반적으로 x-height 1.2 mm 이상, 최대 면 80 cm² 미만은 0.9 mm 이상이다. 식품명·순내용량과 해당 알코올 도수는 동일 시야에 표시한다. 제6항 예외를 확인한다.'),
    eu(15, '판매 회원국 소비자가 쉽게 이해하는 언어로 표시한다. 회원국은 EU 공식 언어를 지정할 수 있다.'),
    fr('R412-7', '프랑스에서 판매하는 식품에는 프랑스어로 표시한다. 다른 언어를 함께 표시할 수 있다.'),
    eu(16, '최대 면 10 cm² 미만은 식품명·알레르기·순내용량·기한 등을 남기고 원재료 목록은 다른 방식 또는 요청 시 제공한다. 부속서 V의 최대 면 25 cm² 미만 등 영양표 면제는 별도 의무가 있는지 함께 확인한다.'),
    eu(17, '법정 명칭, 없으면 통상 명칭, 그마저 없으면 실제 성질을 설명하는 명칭을 쓴다. 상표만으로 대신할 수 없다. 냉동 후 해동 상태로 판매할 때는 부속서 VI A 2항의 해동 표시 및 제외 조건을 확인한다.'),
    eu(18, '원재료 목록에는 적절한 제목을 붙이고 제조 시 투입중량 내림차순으로 원재료를 표시한다. 첨가물의 기능명과 명칭 또는 E번호, 복합 원재료와 예외는 부속서 VII에 따른다.'),
    eu(21, '부속서 II 지정 성분은 원재료 목록에서 명칭을 명확히 밝히고 다른 원재료와 구분되도록 강조한다. 목록이 없으면 contains에 해당하는 표현을 사용한다. 식품명에 명확히 드러나는 경우 등 예외를 확인한다.'),
    eu(22, '식품명에 등장하거나 문자·그림으로 강조되거나 식품의 특성을 구별하는 데 필수적인 원재료는 함량 표시 대상이 될 수 있다. 부속서 VIII의 예외와 계산 방식을 확인한다.'),
    eu(23, '액체는 부피, 기타 식품은 질량으로 순내용량을 표시한다. 부속서 IX에서 액체 매질 속 고형물의 물 뺀 중량과 다중포장 조건을 확인한다.'),
    eu(24, '미생물학적으로 매우 부패하기 쉬워 단기간에 건강 위험이 생길 수 있는 식품에는 최소품질유지기한 대신 소비기한을 표시한다. 부속서 X의 날짜 표시 방법을 따른다.'),
    eu(25, '특별한 보관 또는 사용 조건이 필요한 경우 표시하며, 필요한 경우 개봉 후 보관 조건 및 소비 기간도 표시한다.'),
    eu(26, '원산지 미표시가 소비자를 오인하게 할 수 있는 경우와 지정 품목 등에는 원산지 표시가 필요하다. 식품 원산지와 주원재료 원산지가 다른 경우 추가 표시 요건을 확인한다.'),
    eu(27, '사용 설명은 식품을 적절히 사용할 수 있도록 작성한다. 제9조 제1항 (j)에 따라 설명 없이는 적절한 사용이 어려운지 확인한다.'),
    eu(30, '기본 영양정보에는 에너지, 지방, 포화지방, 탄수화물, 당류, 단백질, 소금이 포함된다. 추가 표시와 예외는 관련 규정을 따른다.'),
    eu(31, '에너지는 부속서 XIV의 영양소별 계수로 계산한다. 원칙적으로 판매 상태의 식품을 기준으로 하며 조리 후 기준으로 제공하려면 충분히 구체적인 조리법 등이 필요하다.'),
    eu(32, '제공량 단위 추가 표기와 구분해 부속서 XV의 단위로 100 g 또는 100 mL당 에너지와 영양소를 표시한다.'),
    fr('R412-3~6', '로트는 다른 표시와 명확히 구분되지 않으면 L을 앞에 붙인다. 기한에 일과 월이 그 순서로 명시되면 별도 로트를 생략할 수 있다.'),
    { ...comparison, ref: 'Directive 2011/91/EU Art. 2–5', summary_ko: '최대 면 10 cm² 미만 등 적용 제외와 기한의 일·월 표시로 생략하는 조건을 구분한다.',
      law: 'Directive 2011/91/EU', institution: 'EUR-Lex (유럽연합)', version: '2011-12-13 원문', url: eurlex_txt(eu_doc.eu_2011_91) },
  ],
  sg: [
    sg('5', '포장식품은 영어로 식품명, 원재료, 내용량, 공장과 생산 로트 식별 표시, 지정 과민반응 성분 등을 표시한다. 수입식품에는 현지 수입자·유통업자·대리인 중 해당 주체의 이름·주소와 원산지임을 알 수 있는 국가 표시가 필요하다. 오사용 시 안전하지 않거나 식용에 부적합해지면 취급 지침을 표시한다.'),
    sg('6', '최대 면 10 cm² 미만 포장에서 구매 전 종이 또는 전자 자료로 해당 정보를 제공하면 5(4)의 일부 항목을 생략할 수 있다. 식품명·내용량·수입자 및 원산지는 이 예외에 포함되지 않는다. 신선하고 온전하며 껍질을 벗기지 않은 과일·채소에는 별도 로트 예외가 있다.'),
    sg('7', '제5조대로 표시할 수 있는 포장으로 판매되지 않는 식품은 판매 직전 보관 용기에 제5조 제4항 (a)·(b)·(d)·(e)의 정보를 게시한다.'),
    sg('8A', '영양 강조 시 열량·단백질·탄수화물·지방 및 강조한 영양소의 양을 표시한다. 염분·나트륨·칼륨만 강조하는 경우와 전체 표면적 100 cm² 미만이면서 지정 대체 정보를 표시한 경우에는 별도 조건을 확인한다.'),
    sg('9', '성질·구성·원산지·효과 등에 관한 허위 또는 오인 표시를 금지한다. 질병 예방·치료 등 주장은 제9A·9B조의 허용 조건을 확인한다.'),
    sg('9B', '에너지·단백질 공급원 주장, 조리 예시, 순수 및 유기농 문구에는 별도 조건이 있다. 유기농 표기는 제5항의 검사·인증 체계에 따른 인증이 필요하다.'),
    sg('10', '제2부속표 지정 식품의 기한 표시 글자는 원칙적으로 3 mm 이상이다. 일·월·년 순서면 숫자 월과 4자리 또는 뒤 2자리 연도를 쓸 수 있다. 보관 조건에 따라 유효성이 달라지면 보관법도 표시한다. 품목별 생략·특례를 확인한다.'),
    sg('79', '판매용으로 미리 포장한 식용 유지의 영양표에는 기본 4종과 트랜스지방 및 강조한 영양소를 표시한다.'),
    sg('184A', '음료 형태와 희석·조제 방식 및 적용 제외를 검토한다. 알코올 함량과 특수용도 식품의 조건을 확인하고 제184B조의 등급 적용 대상을 구분한다.'),
    sg('184C', '제184B조 적용 포장 음료의 영양표에는 기본 4종과 총당류·포화지방 등이 필요하다. 탄수화물이나 지방이 없는 경우의 예외와 희석·재구성 음료 조건을 따로 확인한다.'),
    sg('184D', '대상 포장 음료는 C·D 등급일 때 포장 앞면에 등급 표시가 필요하다. 묶음 포장과 낱개 판매 여부에 따른 조건을 대조한다.'),
  ],
} as const;

// 목록과 연결된 조항만 반환한다. 요약이 존재해도 전체 적합성을 뜻하지 않는다.
const mapping: Record<string, [string[],string[]]> = {
 A01:[['Article 9','Article 15','R412-7','Article 17'],['Regulation 5']], A03:[['Article 9','Article 23'],['Regulation 5']],
 B02:[['Article 18'],['Regulation 5']], B04:[['Article 18','Article 22'],['Regulation 5']],
 C01:[['Article 21'],['Regulation 5']], A06:[['Article 8','Article 9'],['Regulation 5']],
 A08:[['Article 26'],['Regulation 5']], A09:[['R412-3~6','Directive 2011/91/EU Art. 2–5'],['Regulation 5','Regulation 6']],
 A10:[['Article 24'],['Regulation 10']], A11:[['Article 9','Article 25','Article 27'],['Regulation 5','Regulation 10']],
 E01:[['Article 9','Article 16','Article 30','Article 31','Article 32'],['Regulation 8A','Regulation 79','Regulation 184A','Regulation 184C','Regulation 184D']],
 G02:[['Article 13','Article 16'],['Regulation 5','Regulation 6','Regulation 10']],
 G04:[['Article 8','Article 16'],['Regulation 6','Regulation 7']], H01:[['Article 7'],['Regulation 9','Regulation 9B']],
};
export function regulatory_evidence(country: LabelCountry, review: ReturnType<typeof review_regulations>) {
 if (review.country !== country) throw new Error('규제 근거 국가 불일치');
 const checks = review.checks.map(check => {
  const refs = mapping[check.id]?.[country === 'fr' ? 0 : 1] ?? [];
  const sources = clause_catalog[country].filter(r=>refs.includes(r.ref)).map(r=>({...r}));
  return {...check, sources, coverage: sources.length ? 'partial' as const : 'unavailable' as const,
    note:sources.length ? '2026-12-14 원문 일부 대조 · 담당자 최신성 확인 및 제품별 검토 필요' : '조항 근거 미연결 · 공식 원문 확인 필요'};
 });
 return {country,pack:review.pack,source_signature:review.source_signature,revision:evidence_revision,checks};
}
