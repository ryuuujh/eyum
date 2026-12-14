# FR·SG 식품명과 원산지 표시 검토

2026-12-14에 일반 포장 가공식품에 적용하는 규칙을 대조했다. 관련 구현은 [food_law.ts](services/food_law.ts)와 [회귀시험](tests/food_law.test.mjs)에서 확인할 수 있다. 아래 원문 확인 일자는 담당자가 개별 제품의 적합성을 승인한 날짜와 구분한다.

## 프랑스

| 검토 대상 | 표시 조건 | 앱 처리 및 담당자 확인 |
|---|---|---|
| 식품명 | [EU 1169/2011 제17조](https://eur-lex.europa.eu/legal-content/EN/TXT/PDF/?uri=CELEX%3A02011R1169-20250401#page=14)에 따라 법정 명칭을 우선하고, 없으면 관용 명칭이나 적절한 설명형 명칭을 쓴다. 상표만으로는 대체할 수 없다. | 임시 문구와 숫자 단독 표시를 막는다. 일부 음차명과 상표 기호가 있는 단일 이름은 설명 표시를 확인한다. 현지 통용성과 품목별 법정 명칭은 담당자가 판단한다. |
| 함량 표시(QUID) | [제22조](https://eur-lex.europa.eu/legal-content/EN/TXT/PDF/?uri=CELEX%3A02011R1169-20250401#page=17)와 [부속서 VIII](https://eur-lex.europa.eu/legal-content/EN/TXT/PDF/?uri=CELEX%3A02011R1169-20250401#page=52)는 명칭·그림 등으로 강조한 원료의 양을 식품명 안이나 바로 옆 또는 원재료 목록의 해당 원료와 연결해 표시하도록 한다. | 개별포장 식품명에 나온 쌀·치즈 등 일부 원료 옆에 비율이 보이지 않으면 근거를 요청한다. 소량 향미용 등 예외, 건조 중 수분 손실에 따른 중량 표시, 그림, 실제 배합비는 별도 확인한다. |
| 원산지 | [제2조 제2항(q)](https://eur-lex.europa.eu/legal-content/EN/TXT/PDF/?uri=CELEX%3A02011R1169-20250401#page=5)와 [제26조](https://eur-lex.europa.eu/legal-content/EN/TXT/PDF/?uri=CELEX%3A02011R1169-20250401#page=19)는 완제품 원산지 및 주원료 표시 요건을 구분한다. 주원료는 50% 초과 또는 소비자가 통상 명칭과 연결하고 대부분 함량 표시가 필요한 원료다. | 완제품 원산지와 제조국이 다르거나 판별되지 않으면 근거를 확인한다. 원산지 표시 시 주원료의 원산지가 다르면 그 원산지를 밝히거나 다름을 표시한다. 단어로 표시한 경우 [2018/775 제2·3조](https://eur-lex.europa.eu/eli/reg_impl/2018/775/oj?locale=en)에 따라 같은 시야와 x-height 75% 이상 등 실물 조건도 확인한다. 제조국·사업자 주소만으로 원산지를 확정하지 않는다. |
| 현지 사업자 및 고형량 | [제8·9조](https://eur-lex.europa.eu/legal-content/EN/TXT/PDF/?uri=CELEX%3A02011R1169-20250401#page=8)의 판매 명의자 또는 EU 수입자와 [부속서 IX 5항](https://eur-lex.europa.eu/legal-content/EN/TXT/PDF/?uri=CELEX%3A02011R1169-20250401#page=53)의 고형량 표시 범위를 검토한다. | 현지 사업자 주소 끝에 식별되는 EU 밖 국가가 있으면 입력을 보류한다. 제조원 주소는 별개다. 개별포장 식품명에 시럽·소금물·식초가 나오면 액체가 부수적인지와 고형량 표시를 확인한다. |

## 싱가포르

- [Food Regulations 제5조 제4항(a)·(e)](https://sso.agc.gov.sg/SL/SFA1973-RG1?ProvIds=pr5-)와 [2025년 개정문](https://sso.agc.gov.sg/SL-Supp/S92-2025)을 대조했다. 일반 명칭이 없을 때 식품의 실체를 알 수 있는 설명이 필요하다. 수입식품은 현지 수입자·유통업자·대리인의 이름과 주소를 표시한다. 우편함·번호·연락처만 있는 주소나 명백히 다른 국가의 주소를 막는다. 실제 사업장 존재나 역할은 자동 판정할 수 없다.
- 2026년 1월 30일부터 원산지임을 알리는 표현을 국가명에 붙인다. [SFA 공식 답변 6쪽](https://www.sfa.gov.sg/docs/default-source/public-consultation/responses-to-feedback-from-consultation-food-regs-labelling-requirements-05022025.pdf#page=6)은 여러 표현을 인정한다. 화면에 이미 ‘Country of origin’ 제목이 붙어 있으면 값에 국가명만 있어도 된다. 저장본 제목이 모호하면 값에 원산지를 명시한다.
- 제품 관리에서 가져온 제조국과 실제 원산지를 대조할 때 [SFA 라벨 가이드 31쪽](https://www.sfa.gov.sg/docs/default-source/food-manufacturing-and-storage/a-guide-to-food-labelling-and-advertisements.pdf#page=31)의 최종 취급 기록과 [싱가포르에서 단순 포장한 경우의 안내](https://www.sfa.gov.sg/food-safety-tips/food-risk-concerns/understanding-food-nutrition-labels-before-purchase)를 확인한다. 포장 장소만으로 원산지를 확정하지 않는다.

## 소형 포장과 면제의 한계

- 프랑스는 [제13·16조](https://eur-lex.europa.eu/legal-content/EN/TXT/PDF/?uri=CELEX%3A02011R1169-20250401#page=12)의 최대면 80 cm² 미만 글자 높이 완화와 10 cm² 미만 제한된 표시 범위, [부속서 V 18항](https://eur-lex.europa.eu/legal-content/EN/TXT/PDF/?uri=CELEX%3A02011R1169-20250401#page=42)의 25 cm² 미만 영양표 예외가 서로 다르다. 10 cm² 미만이라도 식품명·알레르기·순내용량·기한은 남으며 원재료 목록은 다른 방식이나 요청 시 제공한다. 개별 규정의 추가 의무도 확인한다.
- 싱가포르는 [제6조 제4항](https://sso.agc.gov.sg/SL/SFA1973-RG1?ProvIds=pr6-)의 최대면 10 cm² 미만과 별도 문서·웹 등 정보 제공 조건을 함께 검토한다. 면제 목록에 원산지와 현지 사업자는 없다. [제8A조 제2·4항](https://sso.agc.gov.sg/SL/SFA1973-RG1?ProvIds=pr8A-)의 특정 소금·나트륨·칼륨 강조와 전체 표면적 100 cm² 미만의 영양소량 또는 해당 에너지 표시 조건은 각각 별도 검토 대상이다.
- 앱이 가진 스티커 가로·세로와 포장의 최대면·전체면은 별개다. 면제에 필요한 자료가 없어 이 기준으로 자동 생략하지 않는다. 특수식품이나 소형 포장의 별도 양식은 담당자 확인이 필요하다.
