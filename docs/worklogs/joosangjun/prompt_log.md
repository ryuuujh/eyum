# 주상준 프롬프트 기록

작업별로 요청과 반영한 변경, 후속 지시를 적는다. [작성 방법](../../recording_rules.md)

## 2026-11-30 ~ 2026-12-01 / HOME 탭 대시보드 구현 (PR #15)

- **요청 및 개선 목적**
  - 참고 프로젝트(cursor_test)의 HOME을 E:YUM HOME 탭에 옮겨, 첫 화면에서 환율·현지 시각·업무 캘린더·다가오는 일정·특이사항 메모·알림·이어서 할 작업을 한 화면에서 확인한다.
  - HOME 파일만 수정한다(다른 탭·공통 파일은 건드리지 않음). 연결되지 않은 데이터는 지어내지 않고 '미연동'·'연결 전'으로 표시한다.
- **반영한 파일과 주요 변경**
  - `src/app/page.tsx`: 첫 화면(`/`)을 HOME 대시보드로 교체(기존 소개 문구·탭 바로가기 제거).
  - `src/app/home.module.css`: HOME 전용 스타일. 넓은 화면에서 스크롤 없이 한 화면 배치.
  - `src/app/api/home/rates/route.ts`, `src/features/home/rates_server.ts`: 한국수출입은행 매매기준율을 서버에서 받아 서버 메모리에 보관(DB 없음). 갱신 실패 시 마지막 값을 '갱신 실패'와 함께 표시하고 다시 시도.
  - `src/features/home/*`: 대시보드 배치, 환율·현지 시각 띠(+N 묶음), 월간 캘린더(일정 막대·+N·싱가포르·프랑스 공휴일 국기 표시), 일정 등록·수정(30분 단위 시간 선택, 해외 시간대), 다가오는 일정(D-day), 특이사항 메모(전체 보기·국가·업무 필터·해결 처리), 확인할 알림(제품 관리·라벨링·식품 규제 알림 주소 조회), 이어서 할 작업(미연동 표시), 국가 선택(국가 추가 검색).
  - 저장: 공용 DB 연결 전이라 일정·메모·화면 설정은 브라우저 localStorage에 저장. 저장 함수는 `home_store.ts`·`notes_store.ts`에 모아 DB 연결 시 교체 가능하게 함.
  - `src/features/home/feature_spec.md`: 기능 명세 갱신(공통 DB 저장 판단 4항목, 탭 공용 메모·알림 연동 초안, 미정 사항).
- **AI 출력에 대한 판단**
  - AI(Claude Code)가 작성한 코드는 매 단계 타입 검사·lint와 실제 브라우저 화면으로 확인한 뒤 반영했다.
  - 명세와 실제 구현이 다른 부분(환율 DB 저장, 수동 새로고침)은 실제 동작에 맞춰 명세를 고쳤다.
- **재지시·남은 질문**
  - 화면 디자인(글씨 크기, 배치, 오른쪽 칸 폭·비율 등)은 사용자 확인을 받으며 여러 차례 재지시했다.
  - 남은 질문: 일정·메모 공용 테이블 구성, 다른 팀원 일정·메모의 수정·삭제 권한, 라벨링·식품 규제 알림 주소 제공 시점.

## 2026-12-01 / PR #15 리뷰 반영 (해외 일정 수정·다가오는 일정·명세·.env.example)

- **요청 및 개선 목적 (PM 리뷰)**
  1. 해외 일정을 수정할 때 시작일을 지우면 편집 창이 닫힌다 → 날짜를 다시 입력할 수 있게.
  2. 파리 미팅이 아직 시작 전인데도 한국 날짜가 바뀌면 '다가오는 일정'에서 빠진다 → 일정의 현지 종료 시각까지 남게.
  3. 작업 기록(prompt_log.md·validation.md) 작성.
  4. 명세의 환율 'DB 저장 확인' 문구를 실제(서버 메모리 보관)에 맞게.
  5. `.env.example`에 `KOREAEXIM_API_KEY=`와 용도 추가.
- **원인**
  1. 해외 시간대 일정은 편집 창 아래에 '한국 시간 기준 시작'을 계산해 보여 주는데, 시작일이 비면 날짜 계산이 오류를 내 창 전체가 닫혔다.
  2. 다가오는 일정이 '종료 날짜 ≥ 한국 오늘 날짜'로만 걸러, 해외 현지 시각이 한국보다 늦은 일정이 한국 자정에 빠졌다.
- **반영한 파일과 주요 변경**
  - `src/features/home/event_dialogs.tsx`: 시작일·시간이 모두 입력됐을 때만 한국 시간 안내를 계산.
  - `src/features/home/home_time.ts`: `to_seoul_text`가 날짜·시간이 비거나 잘못되면 빈 문자열을 돌려줌(오류 방지). `select_upcoming`이 일정의 실제 종료 시각(시간 일정은 입력한 현지 시간대, 종일 일정은 종료일 다음 날 0시)으로 끝났는지 판단하고, 오늘·D-day는 시작 시각을 한국 날짜로 바꿔 계산.
  - `src/features/home/home_dashboard.tsx`: 다가오는 일정을 30초마다 다시 계산해 현지 시각으로 끝난 일정이 빠지게 함.
  - `src/features/home/feature_spec.md`: 환율 검증 문구를 '서버 메모리 보관'으로 수정, F5 규칙과 검증 항목 2건 추가.
  - `.env.example`: `KOREAEXIM_API_KEY=`와 용도 주석 추가. develop의 같은 파일 끝 변경(`ENABLE_ADDRESS_AI`)과 겹치지 않게 파일 위쪽에 넣음.
  - `docs/worklogs/joosangjun/prompt_log.md`, `validation.md`: 이 기록.
- **재지시·남은 질문**
  - 없음. 반영 후 PM 재확인 요청.

## 2026-12-01 ~ 2026-12-02 / CoA 등록 및 번역 탭 구현

- **요청 및 개선 목적**
  - 참고 프로젝트(cursor_test)의 CoA 기능 분석(md)을 바탕으로 'CoA 등록 및 번역' 탭을 만든다: 원본 등록 → 글자 추출 → AI 번역 → 원본과 나란히 대조·편집 → 검수 → 보관함 → Word·PDF 내보내기.
  - CoA 파일(`src/app/certificates/**`, `src/features/certificates/**`)만 수정한다. 패키지·lock·환경설정·DB·공통 UI는 바꾸지 않는다.
  - 원본은 수정하지 않는다. AI는 시험 결과를 바꾸거나 규제 적합 여부를 판단하지 않는다. '검수 완료'는 회사 내부 확인이며 공인 번역·승인이 아님을 화면과 내보낸 파일에 표시한다. 숫자·단위·비교 기호·LOT·날짜는 그대로 옮기고, 서명·직인은 다시 만들지 않는다.
- **반영한 파일과 주요 변경**
  - `src/app/certificates/page.tsx`: '기능 준비 중' 화면을 CoA 작업 화면으로 교체(공통 틀은 그대로 사용).
  - `src/app/certificates/api/extract/route.ts`, `src/features/certificates/coa_extract_server.ts`: PDF·Word·Excel·TXT/CSV에서 글자 추출(새 패키지 없이 기존 `unpdf`와 자체 ZIP 읽기 사용). 스캔본·사진은 '글자 없음'으로 표시.
  - `src/app/certificates/api/ai/route.ts`, `src/features/certificates/coa_ai_server.ts`: OpenAI 번역(키는 서버 환경변수 `OPENAI_API_KEY`에서만 읽음). 원본 양식(제목·문단·표·서명란) 블록 단위 번역, 스캔본은 원본 파일을 AI가 직접 읽어 번역. 화면에서 [취소]하면 OpenAI 호출도 함께 중단.
  - `src/features/certificates/coa_workspace.tsx`: 작업 화면(파일 정보 · 원본 언어 → 번역 언어 · AI 번역 · 지우기·다운로드·임시저장·저장), 초기 화면(끌어다 놓기·누르기로 등록), 번역 중 [취소].
  - `src/features/certificates/coa_panes.tsx`: 원본·번역본 비교 칸(PDF 폭 맞춤·확대·축소, 크게 보기 창, 번역문 편집), 대조 경고를 누르면 원문·번역문·다른 값·이유·고치는 법과 [이 경고 무시] 표시.
  - `src/features/certificates/coa_document.ts`: 번역 문서 모델과 숫자·단위·비교 기호·검출 표기·코드(LOT) 대조 규칙.
  - `src/features/certificates/coa_archive.tsx`: 보관함(검색·제품·국가·정렬, 원본·번역본 편집(이름·비고), 번역본 개수 눌러 펼치기, 열기·다운로드·삭제 아이콘).
  - `src/features/certificates/coa_new_dialog.tsx`, `coa_dialog.tsx`, `coa_storage.ts`, `coa_export.ts`, `coa_files.ts`, `coa_languages.ts`, `coa_zip.ts`, `coa.module.css`: 등록 창(제품 선택·중복 확인·원본 언어 자동 판별), 공용 확인 창(검수 완료 체크), 브라우저 저장(IndexedDB), Word 생성·PDF 인쇄, 파일 검사, 언어 목록, 스타일.
  - `src/features/certificates/feature_spec.md`: 구현 현황 표와 검증 항목 추가.
- **AI 출력에 대한 판단**
  - 사용 모델: OpenAI `OPENAI_MODEL`(비어 있으면 기본값). 번역 결과는 초안으로 두고 담당자가 대조·검수 후 저장한다.
  - 대조 규칙이 일반 단어를 잘못 잡은 사례(`4-year`를 LOT로, `écologique` 안의 `log`를 단위로)를 화면에서 발견해 규칙을 고쳤다. LOT 불일치가 수치 불일치로 한 번 더 잡히던 중복도 없앴다.
  - 등록할 때는 AI를 쓰지 않는다(원본 언어는 글자 모양 규칙으로 판별). AI 호출은 [AI 번역]을 누를 때 1번뿐이다.
- **재지시·남은 질문**
  - 화면 배치·문구·버튼은 사용자 확인을 받으며 여러 차례 재지시했다. 되돌린 시도: 보관함 목록 압축, 보관함 전체 디자인 개편, 검색칸만 남기기, 글자 원본 A4 종이 보기, 한 장 보기 버튼, 원본 칸 페이지 전체 스크롤.
  - 외부 AI 전송 동의 창은 담당자 요청으로 뺐다. 기업의 외부 AI 전송 승인 여부는 계속 '기업 확인 필요'.
  - 남은 질문: 공용 DB 저장 시점(지금은 각자 브라우저에만 저장), 로그인 후 검수자 이름, '사용 국가'를 계속 둘지(현재 번역 언어로 자동 지정), PDF를 인쇄 창 없이 바로 내려받을지(PDF 도구 추가 필요).
