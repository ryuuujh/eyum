import type { LabelCountry } from './label_generator';
import type { review_regulations } from './regulatory_review';
// V3-F2 보존 요약의 이식. 최신성이나 해당 품목의 법적 적합성을 보증하지 않는다.
// 2026-12-10(최유진, 2단계): 조항 요약 15개(EU 10·SG 5)를 공식 원문과 대조 — 요약 내용은 원문과 맞아 바꾸지 않았다.
//  EU: EUR-Lex CELEX:02011R1169-20250401 HTML에서 제9·13·15·18·21·22·24·25·26·30조 확인. SG: SSO 식품규정 현행본(2026-12-10)에서 5·6·8A·9·10조 확인(SG 판본 표기를 대조한 판으로 바꿈).
//  checked_at·latest_verified는 "담당자가 공식 원문을 확인한 기록"용이라 AI 대조로 채우지 않는다(3단계에서 담당자 확인 날짜·이름으로 바꿀 예정).
export const evidence_revision = 'legacy-v3f2-20261210-r2';
const catalog = {
  "fr": [
    {
      "ref": "Article 9",
      "summary_ko": "식품명, 원재료, 지정 알레르기 성분, 특정 원재료 함량, 내용량, 날짜, 보관·사용 조건, 책임사업자, 조건에 따른 원산지·사용법·알코올 도수 및 영양정보가 표시 대상이다. 관련 조항과 예외를 함께 검토해야 한다.",
      "url": "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02011R1169-20250401#art_9",
      "version": "2025-04-01",
      "institution": "EUR-Lex (유럽연합)",
      "law": "Regulation (EU) No 1169/2011",
      "checked_at": null,
      "latest_verified": false
    },
    {
      "ref": "Article 13",
      "summary_ko": "필수 정보는 눈에 잘 띄고 읽기 쉬워야 한다. 일반적으로 x-height 1.2 mm 이상, 최대 표면적 80 cm² 미만은 0.9 mm 이상이다. 식품명과 내용량 등은 동일 시야 요건도 적용된다.",
      "url": "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02011R1169-20250401#art_13",
      "version": "2025-04-01",
      "institution": "EUR-Lex (유럽연합)",
      "law": "Regulation (EU) No 1169/2011",
      "checked_at": null,
      "latest_verified": false
    },
    {
      "ref": "Article 15",
      "summary_ko": "필수 정보는 판매 회원국 소비자가 쉽게 이해하는 언어로 제공해야 하며 회원국은 EU 공식 언어를 지정할 수 있다.",
      "url": "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02011R1169-20250401#art_15",
      "version": "2025-04-01",
      "institution": "EUR-Lex (유럽연합)",
      "law": "Regulation (EU) No 1169/2011",
      "checked_at": null,
      "latest_verified": false
    },
    {
      "ref": "Article 18",
      "summary_ko": "원재료 목록에는 적절한 제목을 붙이고 제조 시 투입중량 내림차순으로 원재료를 표시한다. 세부 명칭과 예외는 관련 부속서를 따른다.",
      "url": "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02011R1169-20250401#art_18",
      "version": "2025-04-01",
      "institution": "EUR-Lex (유럽연합)",
      "law": "Regulation (EU) No 1169/2011",
      "checked_at": null,
      "latest_verified": false
    },
    {
      "ref": "Article 21",
      "summary_ko": "Annex II 지정 성분은 원재료 목록에서 명칭을 명확히 밝히고 다른 원재료와 구분되도록 강조한다. 목록이 없는 경우 contains에 해당하는 표현을 사용하며 식품명에 명확히 드러나는 경우 등 예외가 있다.",
      "url": "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02011R1169-20250401#art_21",
      "version": "2025-04-01",
      "institution": "EUR-Lex (유럽연합)",
      "law": "Regulation (EU) No 1169/2011",
      "checked_at": null,
      "latest_verified": false
    },
    {
      "ref": "Article 22",
      "summary_ko": "식품명에 등장하거나 문자·그림으로 강조되거나 식품의 특성을 구별하는 데 필수적인 원재료는 함량 표시 대상이 될 수 있다. Annex VIII의 예외와 계산 방식을 검토한다.",
      "url": "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02011R1169-20250401#art_22",
      "version": "2025-04-01",
      "institution": "EUR-Lex (유럽연합)",
      "law": "Regulation (EU) No 1169/2011",
      "checked_at": null,
      "latest_verified": false
    },
    {
      "ref": "Article 24",
      "summary_ko": "미생물학적으로 매우 부패하기 쉬워 단기간에 건강 위험이 생길 수 있는 식품에는 최소품질유지기한 대신 소비기한을 표시한다. Annex X의 날짜 표시 방법을 따른다.",
      "url": "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02011R1169-20250401#art_24",
      "version": "2025-04-01",
      "institution": "EUR-Lex (유럽연합)",
      "law": "Regulation (EU) No 1169/2011",
      "checked_at": null,
      "latest_verified": false
    },
    {
      "ref": "Article 25",
      "summary_ko": "특별한 보관 또는 사용 조건이 필요한 경우 표시하며, 필요한 경우 개봉 후 보관 조건 및 소비 기간도 표시한다.",
      "url": "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02011R1169-20250401#art_25",
      "version": "2025-04-01",
      "institution": "EUR-Lex (유럽연합)",
      "law": "Regulation (EU) No 1169/2011",
      "checked_at": null,
      "latest_verified": false
    },
    {
      "ref": "Article 26",
      "summary_ko": "원산지 미표시가 소비자를 오인하게 할 수 있는 경우와 지정 품목 등에는 원산지 표시가 필요하다. 식품 원산지와 주원재료 원산지가 다른 경우 추가 표시 요건이 적용될 수 있다.",
      "url": "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02011R1169-20250401#art_26",
      "version": "2025-04-01",
      "institution": "EUR-Lex (유럽연합)",
      "law": "Regulation (EU) No 1169/2011",
      "checked_at": null,
      "latest_verified": false
    },
    {
      "ref": "Article 30",
      "summary_ko": "기본 영양정보에는 에너지, 지방, 포화지방, 탄수화물, 당류, 단백질, 소금이 포함된다. 추가 표시와 예외는 관련 규정을 따른다.",
      "url": "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02011R1169-20250401#art_30",
      "version": "2025-04-01",
      "institution": "EUR-Lex (유럽연합)",
      "law": "Regulation (EU) No 1169/2011",
      "checked_at": null,
      "latest_verified": false
    }
  ],
  "sg": [
    {
      "ref": "Regulation 5",
      "summary_ko": "포장식품은 영어로 식품명, 원재료, 내용량, 공장·생산 로트 식별, 수입식품의 현지 수입자 등 이름·주소 및 원산지, 지정 과민반응 성분 등을 표시해야 한다. 안전한 사용에 필요한 지침 등 조건부 항목도 있다.",
      "url": "https://sso.agc.gov.sg/SL/SFA1973-RG1",
      "version": "2026-12-10 현행본",
      "institution": "Singapore Statutes Online (싱가포르 법령 사이트)",
      "law": "Food Regulations",
      "checked_at": null,
      "latest_verified": false
    },
    {
      "ref": "Regulation 6",
      "summary_ko": "구매자 앞에서 계량하거나 소매점에서 느슨하게 포장한 식품 등에는 예외가 있다. 최대 면적 10 cm² 미만 포장의 일부 항목은 별도 접근 가능한 정보 제공 조건에서 면제될 수 있다. 신선한 통과채류의 로트 예외도 있다.",
      "url": "https://sso.agc.gov.sg/SL/SFA1973-RG1",
      "version": "2026-12-10 현행본",
      "institution": "Singapore Statutes Online (싱가포르 법령 사이트)",
      "law": "Food Regulations",
      "checked_at": null,
      "latest_verified": false
    },
    {
      "ref": "Regulation 8A",
      "summary_ko": "영양 강조표시를 하는 경우 원칙적으로 규정된 영양정보 패널이 필요하다. 특정 영양소 주장 및 작은 포장에 대한 조건부 예외가 있다.",
      "url": "https://sso.agc.gov.sg/SL/SFA1973-RG1",
      "version": "2026-12-10 현행본",
      "institution": "Singapore Statutes Online (싱가포르 법령 사이트)",
      "law": "Food Regulations",
      "checked_at": null,
      "latest_verified": false
    },
    {
      "ref": "Regulation 9",
      "summary_ko": "식품의 성질·구성·원산지·효과 등에 관해 허위 또는 오인시키는 표시를 금지한다. 치료·예방 등 주장도 관련 예외를 제외하고 제한된다.",
      "url": "https://sso.agc.gov.sg/SL/SFA1973-RG1",
      "version": "2026-12-10 현행본",
      "institution": "Singapore Statutes Online (싱가포르 법령 사이트)",
      "law": "Food Regulations",
      "checked_at": null,
      "latest_verified": false
    },
    {
      "ref": "Regulation 10",
      "summary_ko": "Second Schedule 지정 포장식품에 날짜 표시가 요구되며 품목에 따라 표시 방식과 보관 지침이 달라진다. 날짜 글자 크기, 형식 및 예외를 함께 검토해야 한다.",
      "url": "https://sso.agc.gov.sg/SL/SFA1973-RG1",
      "version": "2026-12-10 현행본",
      "institution": "Singapore Statutes Online (싱가포르 법령 사이트)",
      "law": "Food Regulations",
      "checked_at": null,
      "latest_verified": false
    }
  ]
} as const;
// 12/4: 라벨 항목명 팝업(label_clauses.ts)이 같은 조항 요약을 재사용하도록 보유 조항 목록을 공개한다(내용 변경 없음).
export const clause_catalog = catalog;
// 일부 조항만 보유하므로 기존 관련 조항 전체를 대체하지 않는다.
const mapping: Record<string, [string[],string[]]> = {
 A01:[['Article 9','Article 15'],['Regulation 5']], A03:[['Article 9'],['Regulation 5']],
 B02:[['Article 18'],['Regulation 5']], B04:[['Article 22'],['Regulation 5']],
 C01:[['Article 21'],['Regulation 5']], A06:[['Article 9'],['Regulation 5']],
 A08:[['Article 26'],['Regulation 5']], A09:[[],['Regulation 5','Regulation 6']],
 A10:[['Article 24'],['Regulation 10']], A11:[['Article 25'],['Regulation 5','Regulation 10']],
 E01:[['Article 9','Article 30'],['Regulation 8A']], G02:[['Article 13'],['Regulation 5','Regulation 6']],
 G04:[[],['Regulation 6']], H01:[[],['Regulation 9']],
};
export function regulatory_evidence(country: LabelCountry, review: ReturnType<typeof review_regulations>) {
 if (review.country !== country) throw new Error('규제 근거 국가 불일치');
 const checks = review.checks.map(check => {
  const refs = mapping[check.id]?.[country === 'fr' ? 0 : 1] ?? [];
  const sources = catalog[country].filter(r=>refs.includes(r.ref)).map(r=>({...r}));
  return {...check, sources, coverage: sources.length ? 'partial' as const : 'unavailable' as const,
    note:'보존 자료 기준 일부 근거 · 조항 전체 및 최신성 재확인 필요'};
 });
 return {country,pack:review.pack,source_signature:review.source_signature,revision:evidence_revision,checks};
}
