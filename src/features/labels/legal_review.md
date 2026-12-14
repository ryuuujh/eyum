# 프랑스·싱가포르 라벨 표시 조건 대조

2026-12-14 · 유정현 · 일반 포장 가공식품의 소비자 판매 단위와 물류용 외박스

r6은 원료별 등록 함량과 번역 문구의 내부 대조 기준을 보완했다. 원재료 목록에서 등록 함량이 빠지면 해당 원료의 다른 표시 위치나 생략 근거를 확인한다. 틀린 수치·분모와 여러 제품에 연결된 완제품 기준 함량은 원자료 또는 표시 문구를 바로잡아야 한다. 모든 등록 함량을 일률적인 법정 의무로 판단하지 않는다.

두 나라의 검토 항목 14개씩을 아래 판본의 관련 조항에 연결했다. 각 근거의 `compared_at`은 개발 중 원문과 대조한 날이다. `checked_at`과 `latest_verified`에는 담당자 확인이 없으므로 각각 `null`과 `false`를 유지한다. 저장 모델은 근거 연결이 있어도 `partial`로 기록한다. 실제 수출 시에는 적용일의 개정·유예, 제품별 기준과 실물 포장을 확인한다.

## 원문과 판본

- FR 기본 근거는 [EU 1169/2011 통합본, 2025-04-01](https://eur-lex.europa.eu/legal-content/EN/TXT/PDF/?uri=CELEX%3A02011R1169-20250401)과 [프랑스 소비법 제2절](https://www.legifrance.gouv.fr/codes/id/LEGISCTA000032807802)이다. 소비법 R412-3~7은 2016-07-01 시행 조항을 확인했다. 로트는 [EU 2011/91/EU 제2~5조](https://eur-lex.europa.eu/legal-content/EN/TXT/PDF/?uri=CELEX%3A32011L0091#page=2)와 대조했다.
- SG 기본 근거는 [SSO Food Regulations](https://sso.agc.gov.sg/SL/SFA1973-RG1)이다. [2026-01-30 시행 통합본 PDF](https://sso.agc.gov.sg/SL/SFA1973-RG1?DocDate=20250131&ValidDate=20260501&ViewType=Pdf&_=20260909190019#page=16)의 제5~10A조와 제79·151A·184C·250B조 관련 부분을 확인했다. PDF의 조회 기준일은 2026-05-01이다. 대조일 현재까지 후속 개정이 전혀 없다는 뜻은 아니다.
- [SFA 표시·광고 가이드 2025년 11월판](https://www.sfa.gov.sg/docs/default-source/food-manufacturing-and-storage/a-guide-to-food-labelling-and-advertisements.pdf#page=1)과 [HPB 영양표시·강조 안내](https://www.hpb.gov.sg/healthy-living/food-and-beverage/nutrition-labelling-and-claims/)는 세부 적용에 참고한다. 기존 SFA 브리핑 주소는 자료명이 바뀐 이력이 있어 직접 확인할 때 문서명과 개정일을 대조한다.

## 항목별 적용과 예외

표의 FR 조항은 별도 표기가 없으면 EU 1169/2011, SG 조항은 Food Regulations다. 항목명 뒤의 영문은 `output_checks.ts`의 선택값이다. 실제 제품에 적용되는지 담당자가 확인할 사항을 포함한다.

| 검토 항목 | FR | SG |
|---|---|---|
| A01 식품명과 언어 · `food_name` | 제9·15·17조와 부속서 VI, 소비법 R412-7. 프랑스어로 법정명, 통상명, 설명명 순으로 확인한다. 상표만으로 대신할 수 없다. | 5(2)·5(4)(a). 영어 통상명 또는 적합한 통상명이 없으면 본질을 설명하는 명칭이 필요하다. |
| A03 순내용량 · `sg_drained_weight` | 제23조·부속서 IX. 물기를 뺀 중량, 다중 포장 예외도 검토한다. | 5(4)(d). 액체는 부피, 고체는 질량, 반고체·점성은 둘 중 하나를 쓴다. 지정 액체 매질은 전체 순중량과 물을 뺀 중량을 구분한다. |
| B02 원재료 · `fr_ingredient_names` `sg_ingredient_names` `compound_ingredients` `sg_added_water` | 제18~21조·부속서 VII. 투입 중량순을 기준으로 예외를 확인한다. 복합 원료가 2% 미만이어도 일괄 생략할 수 없다. | 5(4)(b). 구체명과 하위 구성 성분을 확인한다. 첨가한 물은 (iv)의 예외를 검토한다. 5% 미만 조건은 액체 식품은 부피, 점성 식품은 중량 기준이다. |
| B04 함량과 첨가물 · `fr_quid` `additive_statements` | 제22조·부속서 III·VII·VIII. 명칭·그림·특성에 따른 함량 표시와 예외, 감미료·폴리올과 [지정 색소 추가 문구](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A32008R1333)를 확인한다. | 5(4)(b)(vi)·(c)·(f), 151A(2). 이행 첨가물의 기능, 타르트라진·아스파탐과 로열젤리 경고를 구분한다. 각 첨가물의 허용 식품군과 한도는 별도 검토한다. |
| C01 알레르기 · `fr_allergen_emphasis` `sg_allergen_list` | 제21·36조·부속서 II. 직접 함유 성분은 원재료 목록에서 명확히 강조한다. 아황산류는 섭취 기준 총 SO₂ 10 mg/kg 또는 10 mg/L 초과다. | 5(4)(ea)·(b)(vii). 아황산류는 10 mg/kg 이상이다. SFA 가이드 표 2는 연체동물을 어류 범주에 포함한다. 혼입 가능성은 실제 교차접촉 위험과 대조한다. |
| A06 책임사업자 | 제8·9조. 판매 명의 사업자의 EU 설립 여부와 EU 수입자의 책임을 구분한다. | 5(4)(e). 현지 수입자·유통업자·대리인 가운데 해당 주체의 명칭과 주소가 필요하다. 우체국 주소만으로 불충분하다. |
| A08 원산지 · `fr_primary_origin` | 제26조와 [시행규칙 2018/775 제2·3조](https://eur-lex.europa.eu/eli/reg_impl/2018/775/2019-06-09/eng/pdf#page=3). 원산지가 표시되고 주원료 원산지가 다르면 주원료 산지 또는 차이 문구의 표시·동일 시야·크기 등을 확인한다. | 5(4)(e)(iii). A06과 같은 조항이다. 국가명이 식품의 원산지라는 사실을 표현해야 한다. 사업자 주소만으로 대체하지 않는다. |
| A09 로트 · `sg_lot_printed` | 소비법 R412-3~6. 다른 표시와 명확히 구분되지 않으면 L을 앞에 붙인다. 기한에 일·월이 순서대로 명시되면 생략할 수 있다. | 5(4)(da)·6(4)~(5). 제조공장과 생산 로트 모두 추적 가능해야 한다. 이미 포장에 인쇄됐는지 확인한다. 신선·온전·미박피 과채류 예외를 일반 가공식품에 적용하지 않는다. |
| A10 기한 · `fr_date_ddm` `fr_date_dlc` `sg_date_mark` `sg_date_standard` | 제24조·부속서 X. 미생물학상 위험과 기한 유형, 보관 지침, 날짜 생략 범위를 확인한다. | 10(1)~(8)과 제2부속표. 일·월·년 순서라면 숫자 월과 4자리 연도를 쓸 수 있다. 품목별 생략과 3 mm 대상은 별개다. |
| A11 보관·사용법 · `na_storage` `na_instructions` | 제9(1)(j)·25·27조. 적절한 사용에 필요한 설명과 개봉 후 조건을 확인한다. | 5(4)(fa)·10(3)·10A(c). 잘못 취급하면 안전·적합성이 달라지는지, 기한이 보관 조건에 의존하는지 확인한다. |
| E01 영양표 · `sg_nip_duty_yes` `sg_nip_duty_none` `sg_nip_not_required` | 제16·30~34조·부속서 V·XIV·XV. 최대 면 25 cm² 미만 등 면제와 강조에 따른 별도 의무를 대조한다. | 8A(1)~(4)·79(2)·184C·제12부속표. 염분·나트륨·칼륨만을 강조하는 예외와 전체 표면적 100 cm² 미만이면서 대체 정보를 표시하는 예외를 구분한다. 식용 유지·음료의 개별 의무는 별도로 확인한다. |
| G02 가독성 | 제13조·부속서 IV. 식품명·내용량 및 해당 알코올 도수의 동일 시야, x-height, [프랑스 정량 표시 숫자 높이](https://www.legifrance.gouv.fr/loda/article_lc/LEGIARTI000006277050)를 각각 확인한다. | 5(3)·5(7)·10(4). 일반 가독성과 특정 표시 높이를 구분한다. 기한 표시 대상의 3 mm 및 작은 포장 예외는 실물로 확인한다. |
| G04 포장별 범위 | 제8(7)·16조. 외박스 유통 단계와 서류 동봉 여부를 확인한다. 최대 면 10 cm² 미만의 일부 표시 예외와 영양표 예외는 별개다. | 6(4)·7. 최대 면 10 cm² 미만과 구매 전 종이·전자 대체정보 제공을 모두 충족해야 일부 항목을 생략한다. 식품명·순량·현지 사업자 및 원산지는 남긴다. |
| H01 강조·건강 표현 · `fr_prohibited_claims` `sg_prohibited_claims` | 제7조 및 [EU 영양 강조별 조건](https://food.ec.europa.eu/food-safety/labelling-and-nutrition/nutrition-and-health-claims/nutrition-claims_en). 오인, 질병 관련 표현, 비교 기준, 승인 문구와 증빙을 검토한다. | 8A·9·9A·9B. 단백질 공급원 등은 열량비 외에 1일 섭취량·그중 단백질량과 영양표 등 별도 요건을 확인한다. |

### 조건부 항목의 세부 범위

- `sg_claim_basic`은 기본 4종이다. `sg_claim_sugar`, `sg_claim_sat_fat`, `sg_claim_trans_fat`, `sg_claim_cholesterol`, `sg_claim_sodium`, `sg_claim_fibre`는 해당 수치의 표시와 문구 허용 조건을 따로 검토한다. [HPB 가이드 30쪽](https://isomer-user-content.by.gov.sg/484/52300722-8fa4-41aa-a3b3-4bed2258b59c/a-guide-to-nutrition-labelling-for-food-products-%28aug24%29-%283%29.pdf#page=30)은 일반 식품과 식사형 제품의 무당류 판정 단위를 구분한다.
- `sg_claim_beverage`는 184B·184C의 대상 음료인지, 탄수화물·지방이 없는 경우의 당류·포화지방 예외와 재구성 조건을 확인한다. `sg_claim_other`는 지원하지 않는 추가 표시를 별도 검토한다.
- `organic_terms`는 [EU 2018/848 제30조](https://eur-lex.europa.eu/legal-content/EN/TXT/PDF/?uri=CELEX%3A02018R0848-20250325#page=38) 또는 SG 9B(5)의 인증·표시 범위를 적용한다. SG 제9조와 9B조를 구분한다.
- `gluten_free_claim`은 [EU 828/2014 부속서](https://eur-lex.europa.eu/eli/reg_impl/2014/828/oj) 또는 SG 250B를 확인한다. 판매 상태의 20 mg/kg 이하 조건 외에 곡류 가공과 귀리 오염 방지 등 개별 요건을 검토한다.
- `fr_quick_frozen`은 [89/108/EEC 제8조](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A31989L0108)와 부속서 VI를 확인한다. 냉동 보관 정보만으로 급속냉동 공정을 확정하지 않는다.

### 2026-12-14 대조 이력

r5에서는 조리 방법, 미함유 문구와 기존 포장까지 원문 대조 범위를 넓혔다. [SFA 표시 가이드 36쪽](https://www.sfa.gov.sg/docs/default-source/food-manufacturing-and-storage/a-guide-to-food-labelling-and-advertisements.pdf#page=36)은 잘못된 취급으로 안전성이나 적합성이 손상되는 경우의 필수 지시와 선택적인 조리 안내를 구분한다. [EU 1169/2011 제22조·부속서 VIII](https://eur-lex.europa.eu/legal-content/EN/TXT/PDF/?uri=CELEX%3A02011R1169-20250401#page=17)의 원료 함량 표시 적용 여부와 예외는 실제 식품명, 포장과 함께 확인한다. 새 입력값은 이미 표시된 원료의 함량과 분모다. 공유 구성품은 다른 완제품에도 연결될 수 있어 제품마다 동일한 기준이 적용되는지 확인한다.

영양 강조는 [EU 1924/2006 제5조 제3항](https://eur-lex.europa.eu/eli/reg/2006/1924/oj/eng/pdf#page=7)과 [집행위 영양 강조 조건](https://food.ec.europa.eu/food-safety/labelling-and-nutrition/nutrition-and-health-claims/nutrition-claims_en)을 따른다. 프랑스에서는 제조사 지시대로 섭취할 고형식에 물만 더하고 영양소 손실 없이 한 포장을 모두 섭취하는 경우에 한해 조리 후 실측 중량으로 강조 판단용 수치를 환산한다. 그 밖의 조제 방식은 별도 확인한다. 판매 상태의 영양표는 유지한다. 싱가포르 일반 식품의 강조 판단은 판매 상태 자료를 쓰며, 개별 제품의 조제 후 표시 조건은 [HPB 안내서 3.2절](https://isomer-user-content.by.gov.sg/484/52300722-8fa4-41aa-a3b3-4bed2258b59c/a-guide-to-nutrition-labelling-for-food-products-%28aug24%29-%283%29.pdf#page=5)과 제품별 요건을 대조한다.

등록 열량과 영양소 환산값의 차이가 같은 100 g 또는 100 mL 기준에서 20 kcal와 등록값의 12%를 모두 넘으면 원자료 검토를 위해 보류한다. 이 수치는 제품 관리와 맞춘 내부 검토 기준이며 법정 허용 오차로 사용할 수 없다. 0과 양수의 모순, 강조 판정 역전은 크기와 무관하게 재검토한다. 입력한 증빙의 진위와 최종 표시의 적합성은 담당자가 확인한다.

초기 대조판 r1에서 두 나라의 필수 표시와 강조 조건을 연결했다. r2에서 아래 표의 항목을 추가 대조했다. 버전은 앱의 판정 기준을 가리킨다. 원문 개정 여부와 담당자의 법령 검토는 따로 확인한다.

r4에서는 조리·보관 동작, 구성품명, 원료별 표시 함량·기준과 원산지를 등록 정보와 비교한다. 동의어와 문맥을 모두 판별하지 못하므로 담당자가 원문과 최종 번역을 함께 검토한다. 기존 포장에 남는 비건·미함유 문구는 원료와 공급자 자료에 대조하고 유기농 표시의 법적 조건은 [EU 2018/848 제30·32조](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32018R0848)와 [싱가포르 식품규정 제9B조](https://sso.agc.gov.sg/SL/SFA1973-RG1?ProvIds=pr9B-)에서 확인한다. 문구를 가리는 경우에도 변경 판본과 필수 표시의 가시성을 별도 확인한다.

기존 포장의 열량·나트륨에 쓰인 5 또는 10 단위는 원자료의 반올림을 재현할 때만 선택할 수 있다. 이 단위에 법적 허용차의 의미는 없다. 판본과 근거를 남기고 담당자가 확인해야 하며, 수출용 표시와 강조 조건 계산에는 이 단위를 적용하지 않는다. 판매국 기준은 [EU 반올림 안내 표 4](https://food.ec.europa.eu/document/download/3eb7952a-43b8-4c6a-8091-349ea707a9a7_en?filename=labelling_nutrition-vitamins_minerals-guidance_tolerances_1212_en.pdf#page=15)와 [HPB 영양표시 안내](https://www.hpb.gov.sg/healthy-living/food-and-beverage/nutrition-labelling-and-claims/)를 참조한다. 화면의 필요 높이는 인쇄 전 예상치다. 분리 부착은 실제 면적과 배치, 표시 시야와 실물 글자 크기를 다시 확인한다.

r3에서는 [EU 1169/2011 제17·18·21조](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02011R1169-20250401)와 [싱가포르 식품규정 제5조 제4항](https://sso.agc.gov.sg/SL/SFA1973-RG1?DocDate=20250131&ProvIds=pr5-&ValidDate=20260130)을 기준으로 식품명과 구성품별 원료·알레르기를 대조한다. 식품명 후보는 담당자가 현지 명칭을 확인한 후 적용한다. 기존 포장에서 보이는 저열량 약칭도 [EU 영양 강조 조건](https://food.ec.europa.eu/food-safety/labelling-and-nutrition/nutrition-and-health-claims/nutrition-claims_en)과 [HPB 영양표시 가이드](https://isomer-user-content.by.gov.sg/484/52300722-8fa4-41aa-a3b3-4bed2258b59c/a-guide-to-nutrition-labelling-for-food-products-%28aug24%29-%283%29.pdf#page=26)에 따른 검토에 포함한다. 조리 문구 비교와 반올림 가능성 분류는 원자료 오류를 찾기 위한 내부 검사다.

| 적용 범위 | 원문과 검토 방식 |
| --- | --- |
| 양국 무첨가 | [EU 1924/2006의 강조 조건](https://food.ec.europa.eu/food-safety/labelling-and-nutrition/nutrition-and-health-claims/nutrition-claims_en)과 [HPB 부록 I](https://www.hpb.gov.sg/docs/default-source/pdf/a-guide-to-nutrition-labelling-for-food-products-june-2024.pdf?sfvrsn=94443e91_2#page=30)에 따라 첨가 당류·소금과 등록된 하위 원료도 비교한다. SG의 무가당은 감미료·당알코올을 추가 검토한다. 다른 식품의 감미 목적, 공정과 자연 유래 당류 안내는 담당자가 검토한다. |
| FR 해동 판매·보관 | [EU 1169/2011 부속서 VI A 2항](https://eur-lex.europa.eu/legal-content/EN/TXT/PDF/?uri=CELEX%3A02011R1169-20250401#page=43)에서 해동 판매의 명칭과 제외 조건을 확인한다. [제24·25조](https://eur-lex.europa.eu/legal-content/EN/TXT/PDF/?uri=CELEX%3A02011R1169-20250401#page=18)와 부속서 X에 따라 보관 방법과 기한의 근거를 대조한다. 냉장 여부만으로 기한 종류를 정하지 않는다. |
| SG 기한·식용 유지 | [식품규정 10](https://sso.agc.gov.sg/SL/SFA1973-RG1?ProvIds=pr10-)과 [제2부속표](https://sso.agc.gov.sg/SL/SFA1973-RG1?ProvIds=Sc2-)에 해당하는 냉장 가공품 등에서 일반 기한 크기를 선택하면 검토한다. [79(2)](https://sso.agc.gov.sg/SL/SFA1973-RG1?ProvIds=pr79-)의 대상은 완제품 식용 유지다. 원료에 기름이 있다는 이유만으로 적용하지 않는다. |
| SG 포장 음료 | [184A](https://sso.agc.gov.sg/SL/SFA1973-RG1?ProvIds=pr184A-)의 정의·제외, 184B의 적용 대상과 [184C](https://sso.agc.gov.sg/SL/SFA1973-RG1?ProvIds=pr184C-)의 영양표, [184D](https://sso.agc.gov.sg/SL/SFA1973-RG1?ProvIds=pr184D-)의 표시 조건을 구분한다. 대상 음료는 당류·포화지방을 요구하는 보수적인 양식을 사용하며 조제 기준, 등급과 앞면 표시는 담당자가 확인한다. |

화면에서 선택하는 추가 검토와 원문 링크는 출력 대상에서 제외한다. 제조일이나 기간이 없어 기한을 계산하지 못한 경우, 시험성적서를 직접 입력한 경우의 생산분별 재확인은 앱의 운영 기준이다. 입력한 분석값과 계산값의 차이 자체를 법 위반으로 판정하지 않는다.

### 검토 화면과 변경 검토 범위

근거 요약은 FR 21건, SG 11건이다. 한 조항을 여러 항목에 사용할 수 있다. 출력 전 선택지는 조건부 확인을 합쳐 FR 15개, SG 27개다. 법령 변경 검토에는 [영양·건강 강조](nutrition_claims.md), [식품명·원산지와 사업자](food_law.md), [알레르기·글루텐 저감과 첨가물](ingredient_law.md), 제품 유형·보관 조건의 고정 제목과 근거를 더해 FR 19개, SG 31개를 연결한다. 제품별 수치나 개인 입력은 법령 변경 검토에 보내지 않는다. 이 개수는 감시 중인 원문 수나 법령 충족률을 뜻하지 않는다.

### 남은 확인

포장 전체의 그림·상표와 스티커 배치, 분석·인증서 진위, 원산지 실질 판정, 허용 첨가물의 식품별 사용량, 특수식품·영유아식, 포장재 분리배출 의무는 별도 확인한다. 사용자 입력 면적은 제품 전체 표면적이나 가장 큰 면의 면적으로 간주하지 않는다. 별도 증빙이 필요한 예외는 자동 승인하지 않는다. 법령 변경 알림의 출처 수와 이 문서에서 대조한 조항 수는 다르며 SSO 개정은 담당자가 직접 확인한다.
