// 2026-12-12 최유진(담당자 결정: 공식 자료 주소를 한곳에 모음): 라벨 탭이 쓰는 공식 자료 주소를 이 파일 한 곳에만 둔다.
// 쓰는 곳:
//  - 화면 근거 링크: basis_links.ts
//  - 출처 목록: law_confirm.ts, regulatory_evidence.ts, regulatory_review.ts
//  - 월 1회 자동 확인: law_watch.ts, law_watch_fr.ts, server 폴더의 서버 연결 파일(Légifrance 인증 주소)
// 사이트 주소가 바뀌면 이 파일만 고친다. 다른 파일에는 https:// 주소를 직접 쓰지 않는다(tests/source_urls_1212.test.mjs가 확인).
// 모두 누구나 열 수 있는 공개 주소다. 키·비밀번호는 서버 환경변수(.env)에만 둔다.

// ── EUR-Lex(EU 법령)
// 주소 모양 세 가지:
//  - html: 본문만 열린다. 조항 위치(#art_9, #anx_V)로 바로 연결할 수 있어 화면 근거 링크에 쓴다.
//  - txt: 문서 페이지. 조항 요약 출처에 쓴다.
//  - all: 판 목록("All consolidated versions")까지 보인다. 사람이 새 통합본을 확인할 때 쓴다.
const eurlex = 'https://eur-lex.europa.eu/legal-content/EN';
export const eurlex_html = (uri: string) => `${eurlex}/TXT/HTML/?uri=${uri}`;
export const eurlex_txt = (uri: string) => `${eurlex}/TXT/?uri=${uri}`;
export const eurlex_all = (uri: string) => `${eurlex}/ALL/?uri=${uri}`;

// 라벨 규칙을 대조한 문서 번호(CELEX, 관보 번호).
export const eu_doc = {
  eu_1169: 'CELEX:32011R1169',
  eu_1169_consolidated: 'CELEX:02011R1169-20250401', // 라벨 규칙 기준 통합본
  eu_89_108: 'CELEX:31989L0108',
  eu_1333: 'CELEX:32008R1333',
  eu_1333_colour_review: 'CELEX:02008R1333-20260818', // 2026-12-14 색소 경고·예외를 직접 대조한 부속서 V 판본
  eu_1924: 'CELEX:32006R1924',
  eu_828: 'CELEX:32014R0828',
  eu_2018_775: 'CELEX:32018R0775',
  eu_2018_848: 'CELEX:32018R0848',
  eu_2018_848_consolidated: 'CELEX:02018R0848-20250325',
  eu_2011_91: 'CELEX:32011L0091',
  ec_qa: 'OJ:C:2018:196:FULL', // 집행위 1169/2011 적용 Q&A 고시 2018/C 196/01(관보 호 전체)
  ec_allergen: 'CELEX:52017XC1213(01)',
  ec_quid: 'CELEX:52017XC1121(01)',
  ec_origin: 'CELEX:52020XC0131(01)',
} as const;

// ── Légifrance(프랑스 소비법)
// 2026-12-12 Légifrance API 목차로 확인: 제2절(표시와 라벨)이 R412-2~R412-10·D412-7-1, R412-18은 제4절이라 조항 주소로 연다.
export const legifrance_ids = {
  consumer_code: 'LEGITEXT000006069565',
  label_section: 'LEGISCTA000032807816',
  r412_18: 'LEGIARTI000042662555',
} as const;
const legifrance = 'https://www.legifrance.gouv.fr/codes';

export const source_urls = {
  // FR
  fr_consumer_code_label_section: `${legifrance}/section_lc/${legifrance_ids.consumer_code}/${legifrance_ids.label_section}/`,
  fr_r412_18: `${legifrance}/article_lc/${legifrance_ids.r412_18}`,
  dgccrf_labelling: 'https://www.economie.gouv.fr/dgccrf/les-fiches-pratiques/etiquetage-des-denrees-alimentaires-les-regles-connaitre',
  ec_guidance_page: 'https://food.ec.europa.eu/food-safety/labelling-and-nutrition/food-information-consumers-legislation/guidance-documents_en',
  // 영양 표시 허용오차·반올림 지침(집행위 안내 문서 페이지의 PDF). 영양표 반올림(nutrition_label.ts)이 따르는 Table 4가 있다.
  ec_tolerance_guidance: 'https://food.ec.europa.eu/document/download/3eb7952a-43b8-4c6a-8091-349ea707a9a7_en?filename=labelling_nutrition-vitamins_minerals-guidance_tolerances_1212_en.pdf',
  // SG
  sg_food_regulations: 'https://sso.agc.gov.sg/SL/SFA1973-RG1',
  sfa_labelling_page: 'https://www.sfa.gov.sg/regulatory-standards-frameworks-guidelines/food-labelling-packaging-guidelines/labelling-requirements-for-food',
  sfa_consultation_page: 'https://www.sfa.gov.sg/public-consultation/proposed-amendments-to-legislation',
  // SFA PDF. 이름은 개정 브리핑이지만 2026-12-13에 내려받아 보니 내용은 "A Guide to Food Labelling and Advertisements"(2025-11 개정판)였다.
  // SFA가 PDF를 새로 올리면 주소(asset id)가 바뀔 수 있다 → law_watch.ts가 바뀐 주소를 알린다.
  sfa_amendment_briefing: 'https://www.sfa.gov.sg/api/assets/6a989757-2d83-4ba9-8fac-9e0e543beffe',
  // 2026-12-12: 두 파일이 food-beverage(옛 주소)·food-and-beverage로 달랐다. 옛 주소는 이 주소로 넘어가서(격리 브라우저 확인) 이 주소로 맞췄다.
  hpb_nutrition_labelling: 'https://www.hpb.gov.sg/healthy-living/food-and-beverage/nutrition-labelling-and-claims/',
  ec_nutrition_claims: 'https://food.ec.europa.eu/food-safety/labelling-and-nutrition/nutrition-and-health-claims/nutrition-claims_en',
  ec_health_claims: 'https://food.ec.europa.eu/food-safety/labelling-and-nutrition/nutrition-and-health-claims/health-claims_en',
} as const;

// ── 자동 확인이 호출하는 API(공개 주소, 인증은 서버 환경변수의 키로)
export const eu_sparql_url = 'https://publications.europa.eu/webapi/rdf/sparql';
export const eu_cellar_celex_url = 'https://publications.europa.eu/resource/celex/';
export const piste = {
  sandbox: { oauth: 'https://sandbox-oauth.piste.gouv.fr/api/oauth/token', api: 'https://sandbox-api.piste.gouv.fr/dila/legifrance/lf-engine-app' },
  production: { oauth: 'https://oauth.piste.gouv.fr/api/oauth/token', api: 'https://api.piste.gouv.fr/dila/legifrance/lf-engine-app' },
} as const;
