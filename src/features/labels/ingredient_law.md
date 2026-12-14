# 프랑스·싱가포르 원재료 표시 대조

2026-12-14에 이 브랜치의 일반 포장 가공식품을 기준으로 대조했다. 자동 검사는 등록된 원재료와 하위 원재료, 첨가물 번호·기능, 최종 표시되는 식품명·원재료·경고 문구를 함께 사용한다. 함량·용도와 품목의 예외는 이름이나 번호만으로 확정하지 않는다.

| 대상 | 확인한 원문과 기준 | 프로그램에서의 처리 |
|---|---|---|
| 글루텐 함유·무함유·저감 | [EU 828/2014 부속서](https://eur-lex.europa.eu/eli/reg_impl/2014/828/oj/eng)와 [SG 250B 관련 SFA 안내](https://www.sfa.gov.sg/docs/default-source/food-manufacturing-and-storage/a-guide-to-food-labelling-and-advertisements.pdf#page=57)를 확인했다. | 함유 경고만으로 무함유 확인을 요구하지 않는다. 판매 상태 20 mg/kg 이하의 무함유와 저감 표시를 구분한다. 저감은 해당 곡물의 가공 근거와 FR 100 mg/kg 이하, SG 20 mg/kg 초과 100 mg/kg 이하를 대조한다. EU 귀리 조건과 실제 분석치는 담당자가 확인한다. |
| FR 알레르기 | [EU 1169/2011 부속서 II, 2025-04-01 통합본](https://eur-lex.europa.eu/legal-content/FR/TXT/PDF/?uri=CELEX%3A02011R1169-20250401#page=36)의 14개 분류와 유래 원료별 제외 조건. 아황산류는 섭취 상태 또는 제조자 지시대로 복원한 식품의 총 SO₂가 10 mg/kg 또는 10 mg/L **초과**일 때 대상이다. | 루핀 단서와 연체동물 명칭을 보완했다. 아황산류 단서가 있으면 시험자료를 요구한다. 대두유, 곡물 유래 포도당 시럽 등은 규격서와 가공 조건을 확인한다. 등록값을 자동 삭제하지 않는다. |
| FR 첨가물 | [제18·20·21조와 부속서 VII C](https://eur-lex.europa.eu/legal-content/FR/TXT/PDF/?uri=CELEX%3A02011R1169-20250401#page=50). 주기능 뒤에 명칭이나 E번호를 적는다. 변성전분, 이월·가공보조제의 조건과 알레르기 표시는 따로 검토한다. | 첨가물 단서가 있으면 기능과 표시명 확인을 추가한다. 허용 품목·최대 사용량은 개별 규격 검토가 필요하다. |
| FR 감미료 | [부속서 III 제2항](https://eur-lex.europa.eu/legal-content/FR/TXT/PDF/?uri=CELEX%3A02011R1169-20250401#page=38). 감미료와 첨가 당류 사용 여부에 따라 식품명 옆 문구가 달라진다. 아스파탐·아스파탐아세설팜염은 원재료 줄의 명칭 또는 E번호 표시 방식별로 경고 형식이 다르다. | 주요 감미료의 식품명 동반 문구와 두 형태의 페닐알라닌 경고를 대조한다. 첨가 폴리올 합계가 10%를 초과하는지, 해당 시 완하 작용 경고가 있는지는 담당자가 확인한다. |
| FR 색소 | [EU 1333/2008 제24조와 부속서 V, 2026-08-18 통합본](https://eur-lex.europa.eu/legal-content/FR/TXT/?uri=CELEX%3A02008R1333-20260818#anx_V). 102·104·110·122·124·129에 어린이 대상 경고를 적용한다. 일부 육제품 표식, 달걀 껍데기 표시·장식, 알코올 1.2% 초과 음료는 예외다. | 경고에 연결되지 않은 색소 번호를 모아 최종 표시와 예외 근거 확인을 요구한다. 기존 감지 서비스의 2026-11-08 기준판은 이번 대조에서 직접 열지 못해 유지했다. |
| SG 과민반응 | [Food Regulations 제5조 제4항 (b)(vii)·(ea), 2026-01-30 시행판](https://sso.agc.gov.sg/SL/SFA1973-RG1?DocDate=20250131&ProvIds=pr5-&ValidDate=20260130) 및 [SFA 표 2](https://www.sfa.gov.sg/docs/default-source/food-manufacturing-and-storage/a-guide-to-food-labelling-and-advertisements.pdf#page=21). 연체동물은 어류 항목에 포함된다. 아황산류는 이월분을 포함한 총 SO₂ 10 mg/kg **이상**이다. | 제품 원자료의 개별 명칭은 구분한다. 아황산류는 시험자료로 확인하며 밀도 정보 없이 mg/L를 mg/kg으로 바꾸지 않는다. EU 가공 예외를 SG에 일괄 적용하지 않는다. |
| SG 첨가물·추가 경고 | [제5조 제4항 (b)·(c)·(f)](https://sso.agc.gov.sg/SL/SFA1973-RG1?ProvIds=P1III-), [제151A조 제2항](https://sso.agc.gov.sg/SL/SFA1973-RG1?ProvIds=pr151A-), [SFA 제C절 제3항 표 4(a)·4(b)](https://www.sfa.gov.sg/docs/default-source/food-manufacturing-and-storage/a-guide-to-food-labelling-and-advertisements.pdf#page=46). | 타르트라진은 원재료 줄에서, 아스파탐 경고는 표시 문구에서 검사한다. 동등한 표현, 로열젤리 경고 위치, 이월 첨가물의 기술적 기능, 지정 감미료의 어린이 섭취 권고는 별도 확인한다. |

SG의 법령 조항은 SSO 공개 검색 결과에 포함된 원문과 시행판 PDF 발췌로 대조했다. 모든 조문을 한 번에 열어 본 것은 아니다. 상업명, 변형 철자, 다른 언어, 식품별 예외, 원료 배합비 및 표시 밖 포장 문구는 별도 확인 대상이다. 이 기록은 담당자 승인이나 법률 적합성 인증을 대신하지 않는다.
