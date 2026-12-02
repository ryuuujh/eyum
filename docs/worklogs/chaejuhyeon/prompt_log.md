# 채주현 프롬프트 기록

작업별로 요청과 반영한 변경, 후속 지시를 적는다. [작성 방법](../../recording_rules.md)

## 2026-11-26 / 제품 등록·관리 기능 명세 초안 작성

- **요청:** 저장소 연결 후 기능 명세서부터 작성.
- **반영 파일:** `src/features/products/feature_spec.md` (팀 양식 1~7장 채움). 이전 작업 폴더에서 정한 등록 흐름 · 칸 구성 · 확인 상태 규칙 · 민감정보 처리 · 다른 탭 연결 통로 · 부속물품 옵션 구조(합의 중)를 옮겨 적음.
- **판단:** 코드는 아직 이 저장소에 넣지 않아서 검증 칸은 모두 "미검증"으로 적고, 이전 작업 폴더에서 확인한 결과는 괄호로 구분함.
- **남은 질문:** 7장 미정 사항 참고.

## 2026-11-27 / 기능 명세 초안 보완

- **요청:** 기능 명세를 확정해 PR 올리기 전에 먼저 커밋 · 푸시.
- **반영 파일:** `src/features/products/feature_spec.md` — 다른 탭은 DB 대신 연결 통로를 쓴다는 결정(11/26) 반영, 영문 주소 미처리 표시, 7장 미정 사항 갱신(옵션 구조 세부 · 부속물품 기본 단가 · 혜윰 확인 항목).
- **남은 질문:** 7장 미정 사항 참고.

## 2026-11-27 / 기능 명세 합의 범위 정리

- **요청:** PR 전에 채주현이 결정할 필요 없는 부분만 정리.
- **반영 파일:** `src/features/products/feature_spec.md` — 5장에서 합의 안 된 2줄(부속물품 → 서류 탭, 나라별 제조사 표기 의무)을 7장으로 옮김 (양식: "합의한 연결만 적는다"). 3-4장 부속물품을 11/26 합의한 옵션 구조로 바꿈.
- **판단:** 시연 범위 · 단가 · 원재료 영문명은 그대로 두고, 상태는 "초안" 유지. 디자인 색은 화면 코드를 옮길 때 별도 작업으로.

## 2026-11-27 / 제품 등록·관리 코드 저장소 이전과 accessory_option 반영

- **요청:** 11/29 부속물품 · HS 기능과 통합하기 전에 제품 등록 · 관리 기능을 팀 저장소에서 동작하게 만들기. 지금 UI는 임시 UI로 두고 디자인 세부 수정은 통합 뒤로 미룸. field_status에 accessory_option 유형 반영.
- **반영 파일**
  - 이전 작업 폴더의 제품 코드를 팀 규칙에 맞춰 옮김: 업무 로직 `src/features/products/` (파일 · 함수 · 변수 이름 snake_case), 화면 `src/app/products/`, 다른 탭 통로 `src/app/api/products/`, 공통 화면 부품 `src/components/ui/`, 공통 민감정보 처리 `src/lib/sanitize.ts`, DB `supabase/migrations/` · `supabase/seed.sql`, 시험 `tests/sanitize_test.mts`.
  - 제품 목록은 팀 공통 틀(`FeatureScreen`) 안에 넣고, 부속물품 자리(`accessory_hs_lookup.tsx`, GPT 담당)는 그대로 둠.
  - Supabase 환경변수를 팀 이름(`NEXT_PUBLIC_SUPABASE_URL` · `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`)으로 바꿈.
  - 패키지 추가: exceljs(엑셀 내려받기 · 다시 올리기) · openai(AI 자료 읽기) · unpdf(글자 PDF 읽기) · zod(AI 답 형식 검사) · server-only(서버 코드가 브라우저로 가지 않게).
  - `supabase/migrations/20261126000200_field_status.sql`, `types.ts`: entity_type에 `accessory_option` 추가 (GPT와 11/26 합의).
  - 작은 수정: 보관 조건 안내 문구에서 "상온"이 빠지던 문제, HS 코드 화면 · 엑셀 표기를 점 · 하이픈 형식으로(`hs_format.ts`), 예시 데이터의 중복 상태 줄 삭제, 영문 · 베트남 주소 지우기 규칙(`sanitize.ts`).
- **판단:** `sanitize.ts`의 공개 함수 이름(prepareForAI · findLeftovers · assertSafeForAI · isKnownCode)은 GPT 코드가 이미 쓰고 있어 이번에 바꾸지 않음. 이름 변경은 통합 때 GPT와 맞춤. Tailwind는 팀 저장소에 넣지 않아 화면이 꾸밈 없이 보이며, 11/29 UI 수정 때 팀 CSS 방식으로 바꿈.
- **남은 질문:** 패키지 추가를 유정현에게 공유, 예시 데이터의 혜윰 실제 값 처리, 기밀 업로드 방지 1~4, 원재료 영문명 칸.

## 2026-11-27 / 다른 탭 연결 보강 (수출할 제품 체크 · 빠진 칸 · 원값 · 기존 라벨 문구)

- **요청:** 다른 탭 명세(라벨 · CI·PL · 수출신고)를 점검한 뒤 ① 제품 등록 후 다른 탭으로 넘길 제품을 체크하는 기능 ② 통로에 빠진 칸 모두 추가 ③ 숫자 원값 · 기존 라벨 문구 · 개별포장/외박스 정보도 추가.
- **반영 파일**
  - DB: `20261126000100_product_core.sql`에 `products.export_selected`(기본 false)와 `product_label_texts` 표 추가, `20261126000900_save_product_rpc.sql`에 라벨 문구 저장 추가(수출 체크는 등록 · 수정 저장으로 바뀌지 않음), `seed.sql`에 당시 예시 제품의 수출 체크 · 영어 라벨 문구 5줄(주소 항목 제외).
  - 칸: `fields.ts`에 기한 종류 · 포장 크기 · 라벨 부착 면적(라벨), 교차접촉 알레르기(구성품, 라벨), HSK 10자리(서류, HS 찾기로만 채워져 할 일 제외) · 통화 · CTN 순중량 · 총중량 · 크기(서류) 추가. 여러 DB 칸을 묶은 칸(포장 크기 등)은 `COMPOSITE_FIELDS`.
  - 통로: `share.ts` — 칸마다 `raw`(계산용 원값), `packs`(개별포장 · 외박스 · 팔레트 숫자), `label_texts`; `GET /api/products?selected=1`.
  - 화면(임시 UI): 목록 "수출" 체크 열, 상세 "수출할 제품" 체크 · 기존 라벨 문구 표, 등록 · 수정 "표시 정보" 탭에 기존 라벨 문구 입력, 새 칸 아래 상태 안내.
  - 그 밖에: `form.ts` · `view.ts` · `apply_changes.ts`(묶은 칸 다시 올리기) · `data.ts` · `sample.ts` · `persist.ts` · `save.ts` · `types.ts`, 새 파일 `src/app/products/export_toggle.tsx`.
- **판단:** 수출 체크는 나라와 상관없이 제품마다 하나(제품 화면은 국가 선택 없음, 11/25 결정). 라벨 문구는 원문 보관용이라 확인 상태를 두지 않음. 새 칸이 할 일에 들어가서 제품마다 할 일 개수가 늘어남.
- **남은 질문:** 나라별로 다른 제품을 고를 필요가 있는지(서류 담당), 유니패스 HS 표기 형식(서류 담당), 라벨 문구 항목 구분이 라벨 명세와 맞는지(라벨 담당).

## 2026-11-27 / 라벨 담당 요청 반영 (영문 원재료명 · 제조일/기한 · 외박스 라벨 면적 · 영양 원본)

- **요청:** 라벨 담당(박진혁) 회신 — ① 영문 원재료명(선택, 하위 원료 포함) ② 제조사 표기 의무는 규제 담당과 확인 후 라벨 탭이 경고 ③ 라벨 문구 date를 제조일 · 기한으로 구분 ④ 구성품 봉 수 전달 여부, 외박스 라벨 부착 면적 ⑤ 영양 항목명 · 단위 · 원본 기준량과 계산값 구분. 라벨 탭 응답 예시(가상 데이터) 요청.
- **반영 파일:** `20261126000100_product_core.sql`(component_ingredients.name_en, products.outer_label_w_mm · outer_label_h_mm, 라벨 문구 item_key production_date · expiry_date), `20261126000900_save_product_rpc.sql`, `types.ts`, `fields.ts`(outer_label_size 선택 칸), `form.ts`(원재료 줄 " / 영문명" 읽기 · 쓰기, 영문명만 바뀌면 상태 유지), `share.ts`(ingredients[].name_en, components[].nutrition 원본, nutrition_items, packs.outer.label_area_mm), `sample.ts`, `product_form.tsx`.
- **판단:** 봉 수는 이미 `components[].quantity`로 넘어감. 제조사 표기 의무는 제품 탭에서 바꿀 것 없음. 영양 반올림 · 표시 단위는 라벨 탭 몫.
- **남은 질문:** 없음. 가상 예시 JSON은 프로젝트 파일 `label-sample/`에 둠(저장소에는 넣지 않음).

## 2026-11-27 / 화면 흐름 눌러 보기 · HS 찾기 연결 준비 (11/28 일 당겨서)

- **요청:** 남은 우리 할 일 진행.
- **반영 파일:** `src/features/products/hs_picker_input.ts`(새 파일: 제품 → HsCodePicker 입력 만들기, 기존 HS는 existing_classification으로), `share.ts` 주석(영양 계산값은 소수 둘째 자리까지만 정리, 국가별 반올림 전).
- **판단:** HsCodePicker는 GPT 파일이라 아직 화면에 붙이지 않음(11/29). 직접 적은 HS는 검토 이력이 없어 existing_classification의 확정일 · 확정자 · 검토 ID가 비어 있을 수 있음 → GPT 계약(필수 문자열)과 맞지 않아 GPT에게 확인 요청.
- **UI 의견(11/29 일괄 수정 때):** 등록 · 수정 · 상세 화면이 팀 공통 틀 밖(사이드바 없음), AI 키가 없을 때 "저장 전 확인할 내용 0개"가 같이 보여 헷갈림, 요청 목록 미리보기에 정리 전 값(usd)이 보임(저장은 USD), 할 일 요약 문장에 "0개"가 그대로 나옴, 기존 라벨 문구가 많아지면 언어별로 묶어 보기.

## 2026-11-27 / 부속물품 · HS 찾기를 한 브랜치로 합치고 화면 연결

- **요청:** GPT가 하던 부속물품 · HS 찾기도 모두 Claude가 가져와 `feature/products` 하나에서 작업. 이어서 ① PC 로컬 DB 다시 점검 ② 부속물품 화면 연결 ③ 공식 HS 코드표 ④ 통로 칸 이름 맞추기.
- **반영 파일**
  - GPT v4 통합본 그대로: `src/app/api/accessories/*`, `src/components/hs/*`, `src/features/accessories/`(document_fields · document_routes · export_selection_checkbox · option_hs_panel), `src/lib/hs/*`, 마이그레이션 0300 · 0400 · 0600 · 0700 · 0800 · 1000 · 1100, `supabase/local_only/accessory_document_permissions.sql`, `tests/verify_team_options.sql`. 설명 `src/features/accessories/feature_notes.md`.
  - 새로 만든 것: 마이그레이션 `20261127000100_accessory_action.sql`(DB 함수 `accessory_action` — GPT 로컬 시안 어댑터를 옮기고 영문명 · 설명 · 서류용 칸 · 띄어쓰기 단위 검색을 더함, `food_hs_action` — 식품 HS 검색 · 확정), `supabase/local_only/accessory_screen_permissions.sql`, `src/features/accessories/data.ts` · `actions.ts` · `components/accessory_list.tsx` · `components/hs_picker_client.tsx`, 화면 `/products/accessories/new` · `/products/accessories/[id]`, 제품 목록 아래 부속물품 목록(자리 표시 `accessory_hs_lookup` 대신), 제품 상세 "HS 코드 찾기"(`src/features/products/hs_actions.ts`), `hs_picker_input.ts`는 공용 계약 타입 사용.
- **판단:** 부속물품 화면과 통로는 로그인 전까지 로컬 Supabase + 비운영 모드에서만 켜짐(GPT 안전장치 유지). 팀 DB에서는 새 DB 함수 권한을 열지 않음. 부속물품 검색에 검색어 칸을 넣고, 이름 전체가 안 맞으면 띄어쓰기 단위 낱말로도 찾음.
- **남은 질문:** 공식 HS 코드표 원본 파일 위치(채주현 확인 중), 예시 데이터는 유정현이 가상 제품으로 교체 예정(A안, 11/27 결정).

## 2026-11-27 / 공식 HS 코드표 넣기 · 서류 통로 맞추기

- **요청:** 남은 3번(공식 HS 코드표) · 4번(제품 · 부속물품 통로 칸 맞추기).
- **반영 파일:** `scripts/build_hs_official_sql.py`(관세청 엑셀 2개 → HS 코드표 SQL, 같은 파일이면 건너뜀. 만든 SQL은 약 20MB라 Git 제외), `src/features/products/share.ts`(상세 · 목록에 item_type 'food' · item_id), `src/features/accessories/document_fields.ts`(item_type 'accessory' · item_id · name_ko · option_name · for · external · summary · packs — 제품과 같은 모양), `src/features/accessories/feature_notes.md`(칸 이름 대응표).
- **판단:** 칸 이름 자체는 바꾸지 않고(이미 쓰는 곳 보호) 공통 머리 · packs로 맞춤. 식품 HS 검색은 글자 일치만이라 "떡" → 떡갈잎 · 떡밥만 나옴 → 별칭 사전 또는 AI 검색어(GPT 설계, OpenAI 승인 필요) 결정 대기.

## 2026-11-27 / 공식 HS 데이터 반자동 갱신 연결 준비

- **요청:** GPT가 설계 중인 공식 HS 데이터 반자동 갱신(관세청 HSK 주 1회 · 표준품명 월 1회 메타데이터 확인 → 알림 → 담당자가 새 파일 올림 → 검증 · 비교 → 승인 → 영향 품목만 재검토)을 지금 코드에 잇기. GPT가 줄 핵심 기능(변경 확인 · 파일 검증 · 비교 · 버전 적용)은 중복 개발하지 말고 연결 구조만 준비.
- **반영 파일:** 마이그레이션 `20261127000200_hs_data_update_links.sql`(알림 표 `hs_data_notices` + `record_hs_data_notice` · `resolve_hs_data_notice`, HS를 쓰는 품목 `hs_items_in_use`, 바뀐 부호 → 영향 품목 `hs_items_affected`, 재검토 전환 `mark_hs_item_for_review` · `mark_hs_items_for_review`, 화면용 `hs_data_action`), `supabase/local_only/hs_data_screen_permissions.sql`, `scripts/build_hs_official_sql.py`(`--stage-only`: 새 버전을 켜지 않고 넣기만, 빈 영문명 정리를 새 버전에만), `src/features/products/hs_data.ts` · `hs_data_actions.ts` · `hs_data_banner.tsx`, 화면 `/products/hs_data`(임시), 제품 목록 위 알림 줄.
- **판단:** 서비스 공통 알림 기능은 아직 없음(검색 결과 없음) → 공통 알림을 새로 만들지 않고 HS 전용 알림 표만 둠. 나중에 공통 알림이 생기면 옮기기 쉽게 종류 · 메시지 · 상세 · 읽음 · 처리 칸을 나눔. 검토 이력이 없는 직접 입력 HS도 영향 품목에 넣고, 이 경우 field_status만 재검토 필요로 바꿈. 확정 HS 값 · 확정자 · 확정일 · 이력은 바꾸지 않음. 식품은 제품 단위, 부속물품은 옵션 단위, 보관한 것은 제외.
- **남은 질문:** GPT에 요청할 인터페이스는 프로젝트 파일 `hs-update/GPT요청_반자동갱신_연결.md`.
- **추가(채주현):** 알림을 홈 탭에서도 보이게 → 홈이 DB를 직접 읽지 않고 받아 가는 통로 `GET /api/products/notices(?all=1)`(`src/features/products/notice_passage.ts`). 응답 모양 `{ available, unresolved, notices: [{ id, source_tab, kind, title, message, detected_at, state: unread|read|resolved, link }] }` — 다른 탭 알림도 같은 모양이면 홈이 한 번에 모음. 공통 알림 기능은 만들지 않음, 홈 화면 연결은 홈 담당.

## 2026-11-27 / GPT 반자동 갱신 코드 합치기

- **요청:** GPT가 보낸 반자동 갱신 코드(확인 기록 · 업로드 검증 · 비교 · 승인)를 넣고, GPT가 요청한 최신 파일(0200 연결부 · `--stage-only` 스크립트 · `/products/hs_data` 화면과 안전장치 모듈) 보내기.
- **반영 파일(GPT):** 마이그레이션 `20261127000300_hs_data_refresh.sql`(`hs_data_checks` · `hs_data_approvals` · `compare_hs_data_versions` · `approve_hs_data_update`), `scripts/hs_metadata_check.py` · `hs_stage_upload.py` · `hs_refresh_service.py`(서버 작업자, psycopg 3 · openpyxl, 환경 변수 `HS_REFRESH_DATABASE_URL`), `tests/test_hs_metadata_check.py`.
- **Claude가 고친 것:** ① 알림 문구를 한국어로(화면에 그대로 나옴) ② `hs_data_approvals.notice_id`에 알림 표 외래키 ③ 추가된 부호도 재검토 후보에 넣음 — 6자리만 확정한 품목은 그 아래 새 10자리가 생기면 다시 골라야 할 수 있어서(실제 판단은 `hs_items_affected`가 함, 10자리 확정 품목은 영향 없음) ④ `build_hs_official_sql.py`도 HSK에 없는 표준품명 부호가 있으면 건너뛰지 않고 전체 중단(업로드 검증과 같은 규칙).
- **판단:** 화면의 업로드 · 비교 · 승인 버튼은 아직 안 붙임. 작업자가 Python이라 Next 서버에서 어떻게 부를지(로컬 프로세스 / 별도 작업 서비스)와 로그인 뒤 승인 권한이 정해져야 함. 정기 실행은 하루 한 번 `python scripts/hs_metadata_check.py`(배포 서버 미정).
- **추가(채주현):** 파이썬 실행 때 생기는 `scripts/__pycache__` 때문에 pull이 막힘 → 스크립트 4개 맨 위에 `sys.dont_write_bytecode = True`(폴더를 만들지 않음) + `.gitignore`에 `__pycache__/` · `*.pyc` 3줄 추가(공통 파일이라 PR에 적음).

## 2026-11-27 / HS 데이터 갱신 화면 연결

- **요청:** `/products/hs_data`에 수동 확인 → 공식 엑셀 올리기 → 바뀐 내용 · 영향 품목 → 승인 연결, 독립 DB로 화면 전체 흐름 시험(같은 파일 = 변경 없음, 승인 실패 시 기존 버전 유지, 표준품명만 · HSK만 변경). 그다음 정기 실행. 팀 DB와 승인 공개는 권한 확정 뒤.
- **반영 파일:** `scripts/hs_refresh_cli.py`(Next 서버가 부르는 입구, JSON 입출력, 올린 파일 이름을 버전 정보에 기록), `src/features/products/hs_refresh.ts`(작업자 실행 · 안전장치 · 비교 결과 해시 · 오류 한국어), `src/app/products/hs_data/upload/route.ts`(엑셀 받기 — 서버 액션 1MB 제한 때문에 일반 요청 처리기, 임시 폴더 처리 후 삭제), `hs_data_actions.ts`(지금 확인 · 승인), `page.tsx`(확인 · 갱신 칸, 비교 상자, 승인 기록), `scripts/run_hs_check.ps1` · `register_hs_check_task.ps1`(정기 확인 스크립트).
- **판단:** 승인 직전에 다시 비교해 화면에서 본 결과와 다르면 막음. 갱신 기능은 로컬 Supabase + 비운영 + `HS_REFRESH_DATABASE_URL`일 때만 켜짐(권한 정해지면 권한 검사로 교체). 작업자에게는 필요한 환경 변수만 넘김(AI 키 안 넘김). 정기 확인은 하루 한 번 실행하고 간격(HSK 7일 · 표준품명 한 달)은 DB가 판단.
- **채주현 결정:** PC 작업 스케줄러에는 등록하지 않음. 스크립트만 두고 배포 서버가 정해지면 그쪽 정기 실행으로.

## 2026-11-27 / 기밀 업로드 방지 · 탭 마무리 1차

- **요청:** 기밀 업로드 방지는 "금지 자료 목록(이런 내용은 올리지 마세요, 마스킹 테이프로 가리세요)" + 강사님 제안 "기밀값은 AI 전송 전에 가린 뒤 결과를 받으면 원래 값으로 복원". 그다음 남은 일 1번(우리 쪽 마무리)부터.
- **반영 파일:** `src/lib/sanitize.ts`(`maskForAI` · `restoreMasks` · `checkMasks`, 가린 표시는 남은 흔적 검사에서 제외), `src/features/products/extract.ts`(AI 지시문, 내부 칸도 칸 목록에 넣되 지금 값은 안 보여 줌, 답을 되돌리기), `save.ts`(1단계에서 가리기, 2단계에 표시표 전달), `import_request.ts`(`restored` 표시, 통화 대문자), `src/app/products/[code]/import/import_request_form.tsx`(금지 자료 안내, 되돌린 값 표시, AI를 못 불렀을 때 0개 표 대신 안내만), `src/features/products/doc_keys.ts`(신규) · `share.ts` · `src/features/accessories/document_fields.ts`(서류 탭 공통 칸 이름 `doc_key`, 부속물품 CTN 크기 한 칸), `detail_tabs.tsx`(할 일 요약에 0개 문장 빼기), `fields.ts`(보관 조건 힌트), `[code]/page.tsx`(라벨 문구 언어별), `tests/sanitize_test.mts`, 명세 · `feature_notes.md`.
- **판단:** 가리기 대상은 "내부만" 정보(주소 · 연락처 · 단가 · 사업자번호)만. 배합비는 "받지 않음"이라 되돌리지 않고 지움. 원래 값 표(masks)는 사용자 화면 ↔ 우리 서버 사이에서만 오가고 AI로 안 감. 단가 같은 내부 칸은 가린 표시에서 되돌린 값만 받아 AI가 값을 지어내지 못하게 함. 근거 문장은 확인 메모로 저장되므로 가린 표시 그대로 둠. 부속물품 HS 찾기(`prepareForAI`)는 주소 · 단가가 필요 없어 지금처럼 지우기만.
- **남은 점:** 실제 AI 호출은 OpenAI 결제 뒤(채주현이 먼저 결제 예정). 스캔본 · 사진은 계속 받지 않음.

## 2026-11-28 / UI 1차 수정 (캔버스 제안대로)

- **요청:** 화면마다 캡처한 UI 정리 캔버스의 "고치는 방향(제안)"대로 먼저 한 번 다 고치고, 그다음 채주현이 화면별로 방향을 정함.
- **반영 파일:** `src/components/ui/ui.module.css`(신규) · `scripts/build_products_ui_css.py`(신규) · `src/components/ui/index.tsx`(`cx`, 탭 빈 칸 배지, 구역 개수 배지, 제목 정리) · `products_screen.tsx`(신규, 팀 틀 + 우리 탭 모양) · `file_pick.tsx`(신규, 한국어 파일 고르기), 제품 · 부속물품 · HS 화면 파일(`src/app/products/**`, `product_form.tsx`, `accessory_list.tsx`, `hs_data_banner.tsx`), `src/components/hs/hs_code_picker.tsx`(모양 입힘, 중복 제목 "HS코드 탐색" 뺌).
- **판단:** 팀 저장소엔 Tailwind가 없어서 화면이 꾸밈 없는 HTML로 보였음. 패키지를 새로 넣지 않고(공통 package.json 안 건드림), 화면 코드의 클래스 이름은 그대로 두고 `cx()`가 CSS 모듈(`ui.module.css`) 클래스로 바꿈. 색은 팀 CSS 변수(`--color_primary` 진녹색 등)를 쓰고, 파란색(#2f5bd3) 이름은 `primary`로 바꿈. 새 클래스 이름을 쓰면 `python scripts/build_products_ui_css.py`로 CSS를 다시 만듦. 기본 모양 초기화는 `.scope` 안에서만 적용해 다른 탭에 영향 없음.
- **화면별:** 모든 화면을 팀 틀(사이드바 · 국가 선택 · 제목 카드) 안으로, 탭 빈 칸 수 · 구역 개수는 동그란 배지, 단위(g · kg · 개)는 입력칸 안 오른쪽, CTN · 팔레트 크기는 가로 × 세로 × 높이 칸, "맞아요"는 노란 상자, 내려받기 메뉴는 떠 있는 상자, 파일 고르기 한국어 버튼, 글 붙여넣기 칸 넓게, 부속물품 관리 코드가 UUID면 앞 8자리만(전체는 마우스 올리면), HS 제목 하나로.
- **남은 점:** 채주현이 화면별로 고칠 방향을 정하면 이어서. seed · sample(유정현 교체 예정)은 건드리지 않음.

## 2026-11-28 / UI 2차: 목록 · 상세 · 공식 HS 코드표 (시안 A · B · C)

- **요청:** 캔버스 시안대로. 목록은 제품 표 + 부속물품 표 한 화면, 숫자 카드 · 탭 · 채움 막대 없이 진짜 필요한 정보만, 남은 할 일 0개면 "—". 오른쪽 위에 공식 HS 코드표 버전 상자(새 버전이 있을 때만 [업데이트하기] 버튼이 나타남, 평소엔 버튼 없음). 상세는 제품 정보를 탭 없이 바로, 할 일은 남았을 때만 노란 상자(확인할 값은 [확정] / [수정]), 구역마다 [수정], 머리 버튼은 [자료 올리기] · [내려받기]만. 식품 HS 찾기는 뺌(혜윰이 준 HS를 수출 · 물류에 넣음, HS 찾기는 부속물품용). 기존 라벨 문구는 표시 정보 안에 접어 둠. HS 코드표 화면은 이모지 없이 4단계(새 버전 알림 자동 → 새 파일 올리기 직접 → 비교 자동 → 확인하고 적용 직접), 비교 결과 · 적용 후 화면.
- **반영 파일:** `src/app/products/page.tsx`(버전 상자 자리, 남은 할 일 "—" · 종류별 개수), `src/features/products/hs_data_banner.tsx`(알림 줄 → `HsVersionBox`), `hs_data.ts`(`hs_version_label`: 파일 이름의 기준일, 없으면 적용일), `src/app/products/[code]/page.tsx`, `todo_box.tsx`(신규) · `product_info.tsx`(신규, 구성품 이름을 누르면 칸 전체가 펼쳐짐), `detail_tabs.tsx`(삭제), `save.ts`(`confirm_field`: 값은 그대로 두고 그 칸만 확인됨, 기존 저장 규칙 `answer = 'confirm'` 사용), `src/app/products/hs_data/page.tsx`(단계 화면으로 다시 씀), `scripts/build_products_ui_css.py` · `src/components/ui/index.tsx`(클래스 이름의 쉼표 처리, 색 · 모양 몇 개 추가).
- **판단:** DB · 마이그레이션은 바꾸지 않음. 적용 후 화면의 "다시 확인할 HS"는 지금 DB 함수가 개수만 돌려줘서 목록 대신 개수 + 어디서 보이는지 안내(물품 목록이 필요하면 DB 함수 추가가 필요). 알림 읽음 처리 버튼은 화면에서 뺌(올리기 · 변경 없음 · 적용 때 알림이 같이 처리됨). 적용에 필요한 "적용하는 사람 · 사유"는 DB 규칙이라 남김.
- **남은 점:** 로컬 Supabase가 있어야 보이는 화면(버전 상자, HS 코드표 단계, [확정] 저장)은 채주현 PC에서 확인.

## 2026-11-28 / 할 일 3줄 접기 · 다시 확인할 HS 목록

- **요청:** 상세 할 일은 금방 끝나는 일부터 3줄만 보이고 나머지는 펼치기. 새 코드표 적용 후 "다시 확인할 HS"를 개수 대신 물품 목록으로(DB 함수 추가).
- **반영 파일:** `src/app/products/[code]/todo_box.tsx`(순서 확인 → 모아야 할 자료 → 기다리는 중, 3줄 + "나머지 N줄 더 보기"), `supabase/migrations/20261128000100_hs_review_items.sql`(신규, `hs_review_items()`: 지금 "다시 확인 필요"인 식품 · 부속물품 옵션, 상태 화면 개수와 같은 기준, 읽기만), `supabase/local_only/hs_data_screen_permissions.sql`(로컬에서만 실행 권한), `src/features/products/hs_data.ts`(`get_hs_review_items`), `src/app/products/hs_data/page.tsx`(적용 후 표: 물품 · 지금 HS · [HS 확인하러 가기]/[HS 다시 고르기]).
- **판단:** 목록은 "이번 적용으로 바뀐 것"만이 아니라 지금 다시 확인 필요인 것 전체(전에 남은 것 포함) — 화면 위 줄에 이번에 바뀐 개수를 따로 적음. 팀 DB에는 권한을 열지 않음.

## 2026-11-28 / 상세 화면 크기 줄이기 · 2열

- **요청:** 100%로 보면 화면이 너무 길어 한눈에 안 들어옴 → 전체 크기를 줄이고, 가로로 길지 않은 정보는 2열. 버전 상자 글이 줄바꿈되지 않게.
- **반영 파일:** `scripts/build_products_ui_css.py` · `ui.module.css`(우리 탭 간격 85%, 글자 한 단계 작게 — 팀 틀은 그대로, 넓은 화면용 `lg:` 추가), `product_info.tsx`(기본 정보 | 표시 정보, 영양성분 | 수출 · 물류 2열, 구성품 표 · 라벨 문구는 넓게, 반쪽 구역은 한 줄에 한 쌍), `[code]/page.tsx`(라벨 문구를 표시 정보 아래 따로 접은 상자로), `todo_box.tsx`(줄 간격), `hs_data_banner.tsx`(줄바꿈 없음).

## 2026-11-28 / 등록 · 수정 · 자료 올리기 · 내려받기 화면 정리

- **요청:** 상세 화면 정리가 끝났으니 제품 등록 · 정보 입력 · 내려받기 팝업 · 수정 · 파일 업로드 화면도 전반적으로 정리.
- **반영 파일:** `src/features/products/components/product_form.tsx`(모든 탭을 같은 4열 격자로, 빈 `<div />` 자리 채움 없앰, 기본 정보 3줄. 구성품은 접는 목록 — 머리에 이름 · 양 · 빈 칸 수, 한 번에 하나만 펼침, 처음엔 첫 구성품. 표시 정보의 기존 라벨 문구는 접어 둠. 확인 필요 체크 문구 "맞아요" → "확정"(상세와 같게), 빈 칸 아래 선택은 "비워 두는 이유"로 짧게, 숫자 옆 단위 · 통화 선택 폭 고정), `src/components/ui/index.tsx`(`Field` span 4), `src/app/products/[code]/import/import_request_form.tsx`(글 상자 12 → 8줄, "올리지 마세요" 안내는 한 줄 + 자세히), `download_menu.tsx`(버튼 "전체 내려받기" → "내려받기"), `scripts/build_products_ui_css.py` · `ui.module.css`(`flex-1` 추가 후 다시 만듦).
- **판단:** 저장 규칙 · 칸 · DB는 그대로. 식품 HS 찾기를 뺀 뒤로 HSK 10자리를 손으로 넣는 칸이 없음(저장 함수가 HSK10은 HS 찾기 확정으로만 받음) — 넣으려면 저장 함수 변경이 필요해 이번엔 안 함.

## 2026-11-28 / 입력 화면 2차 · 보관한 부속물품 보기

- **요청(채채 피드백 중 바로 고칠 것):** 숫자 칸 위아래 화살표 없애기, 구성품 펼치기 표시를 왼쪽으로, [+ 새 구성품] · [기존 구성품 불러오기]를 위로, 칸 아래 영문 표기 · 찾아볼 곳 설명과 "비워 두는 이유" 빼기, 원재료 안내를 알아보기 쉽게, 영양성분에서 시험성적서 업로드처럼 보이는 문구 빼기, 물품 보관 후 확인할 곳 만들기.
- **반영 파일:** `product_form.tsx`(빈 칸 아래 안내 없음 — 확인 필요 값의 [확정]만 남김, 원재료는 입력칸 안 예시로, 구성품 ▸/▾ 왼쪽 · 추가 버튼 위), `save.ts`(`set_wait_reason`: 값은 그대로, 고른 칸들의 답변만 저장), `[code]/todo_box.tsx`("모아야 할 자료" 줄에 [바로 못 모아요 ▾] — 비워 두는 이유는 여기서 고름), `scripts/build_products_ui_css.py` · `ui.module.css`(우리 탭 숫자 칸 화살표 숨김), `src/features/accessories/actions.ts`(물품 보관 후 `/products?archived=<id>`로), `accessory_list.tsx`(보관 안내 줄 + [되돌리기], "보관한 물품 n개" 접은 표 + [되살리기]), `src/app/products/page.tsx`(archived 값 넘김).
- **판단:** 저장 규칙 · DB는 그대로(이미 고른 답변은 폼에 남아 저장 시 유지). 새 등록 흐름(파일 먼저) · 필수 칸 표시 · 부속물품 물품명만으로 HS 추천 · 상세 다시 짜기는 시안으로 먼저 보여 주기로 함. 팀 틀의 큰 제목 상자는 공통 부품이라 유정현과 협의 필요.

## 2026-11-28 / 캔버스 결정 코드 반영: 새 등록 흐름 · 입력 화면 · 부속물품 HS · 옵션 · 삭제

- **요청:** 캔버스(D · E · F · G)에서 정한 것을 모두 코드에 반영.
- **새 제품 등록(D):** [+ 새 제품 등록] → 자료 올리기 팝업부터(끌어 놓기 · [메일 · 메모 글 붙여넣기] · 올리지 마세요 · "자료 없이 직접 입력하기"). 붙여넣기 ① 글 → ② 원래 글 | AI로 보낼 글 나란히, 오른쪽에서 고른 글을 [선택한 글 가리기]로 [직접 가림1]처럼 가림(× 로 되돌림) → ③ 읽은 값 고르기 → 칸에 채움(저장 전). 반영: `src/features/products/components/read_flow.tsx`(신규), `src/components/ui/modal.tsx`(신규, 팝업 · 삭제 확인), `save.ts`(`prepare_text` · `send_to_ai` → `prepare_material`(원래 글도 돌려줌) · `read_material`(저장 전 입력 화면 기준으로 칸을 물음)), `src/lib/sanitize.ts`(가림 표시에 `직접 가림` 추가 — 되돌리기 규칙 같음), `import_request_form.tsx`(글 모드가 같은 흐름 사용), `src/app/products/new/page.tsx`.
- **등록 · 수정 화면(D):** 칸은 2열(이름 110px · 입력 · 표시), 보이는 칸 = 꼭 필요한 칸, 선택 칸은 점선 아래 "선택 칸 n개 … 없어도 돼요"로 접음. 이번에 자료에서 읽은 값은 파란 칸 + "자료에서 읽음", 빈 칸은 노란 칸 + "비어 있음", 확인 필요 값은 "확인 필요 · 확정" 체크. 탭 옆 "빈 칸 n" / "다 채움". 구성품은 처음에 모두 펼침, ▾로 하나씩 접기 + [모두 접기]. 저장 버튼은 [저장하고 상세 보기] 하나(취소 없음, 위 ← 링크). [+ 자료 (더) 올리기]는 수정 화면에도 — 읽은 값은 저장할 때 '확인 필요' + 근거 메모. 반영: `product_form.tsx`.
- **부속물품 HS(E):** 새 부속물품은 이름만 → [HS 찾기] → 후보마다 칩 + 이유 두 줄, 오른쪽 근거 카드(누르면 새 창) → [이 HS로 등록] / [HS 보류하고 등록]. 못 찾으면 한 문장 이유 + 재질 · 용도 고르기로 다시 찾기, 그래도 없으면 "AI에게 보낼 내용"(이름 · 재질 · 용도 · 모양 크기 · 더 알릴 것) + [AI 후보 받기]. 상세는 물품 정보(이름 · 영문 · 재질 · 용도 · 설명)와 HS 한 줄만, 서류용 칸(CTN · 가액) 입력은 화면에서 뺌(DB 칸은 그대로). 반영: `supabase/migrations/20261128000200_accessory_flow.sql`(신규: `accessory_hs_candidates` 후보 + 우리가 확정한 사례, `accessory_flow` preview · register · hs · add_option · delete_item · delete_option, `accessory_register_hs` 같은 조건으로 다시 찾은 후보 안에서만 확정, `delete_product`), `supabase/local_only/accessory_screen_permissions.sql`(로컬 권한 추가), `src/features/accessories/{actions.ts, data.ts, hs_reasons.ts(신규), components/hs_finder.tsx(신규)}`, `src/app/products/accessories/{new, [id], [id]/hs(신규)}/page.tsx`. `components/hs_picker_client.tsx` 삭제(새 화면으로 대체, GPT의 `HsCodePicker`는 그대로 둠).
- **옵션(F) · 삭제(G):** 목록에서 옵션 열을 없애고 물품 줄(옵션 n개 · "옵션마다 달라요" · 가장 나쁜 상태) 아래 └ 옵션 줄(HS · 상태 · 서류 체크 · [HS 찾기]). 줄마다 테두리 있는 [+ 옵션] [삭제](마우스를 올리면 빨강). [+ 옵션] 팝업: 지금 옵션 이름(처음 나눌 때) · 새 옵션 이름 · 재질/용도 → [추가하고 HS 찾기]. 보관 기능은 화면에서 없애고 삭제 + 확인창(무엇이 지워지는지 · 되돌릴 수 없음)으로. 반영: `accessory_list.tsx`, `components/add_option_button.tsx`(신규), `src/app/products/page.tsx`(제품 줄 [삭제]), `persist.ts`(`remove_product`, 예시 데이터 모드 포함), `save.ts`(`delete_product`).
- **판단(채채 답 전이라 추천안으로 함):** 제품 삭제 시 다른 제품과 같이 쓰는 구성품은 남기고 이 제품에만 쓰인 구성품은 같이 지움. 부속물품 · 옵션 삭제 시 그 HS 확정 · 검토 기록도 같이 지움. 옵션이 하나만 남으면 이름 없는 기본 옵션으로 돌아가 목록에서 옵션 줄이 사라짐. 11/28 전에 보관한 물품 · 옵션은 목록에서 계속 숨김. 근거 카드 링크는 코드로 바로 여는 주소를 아직 확인 못 해 관세법령정보포털 · 공공데이터 첫 화면으로 염. [AI 후보 받기]는 보낼 내용 검사(단가 · 공급처 · 주소 차단)까지만 하고, 실제 AI 호출은 키 · 비용이 정해진 뒤 붙임. 저장 전 자동 임시 저장은 안 함(답 대기).
- **남은 점:** 서류용 부속물품 칸(CTN · 가액)은 서류 탭(최유진)과 어디서 넣을지 정해야 함. 새 등록에서 AI가 칸을 채우는 건 키가 있어야 확인 가능.

## 2026-11-28 / 삭제는 화면에서만 · HS 기록 계속 쌓기 · 자동 임시 저장

- **요청(채채 답):** ① 제품 삭제 시 같이 쓰는 구성품은 남기는 방향 좋음. ② 부속물품을 지워도 HS 기록은 백엔드에 계속 쌓여 다음에 찾으면 바로 나와야 함(쌓일수록 AI를 덜 쓰는 설계). ③ 화면을 나갈 때 자동 임시 저장 넣기.
- **반영 파일:** `supabase/migrations/20261128000200_accessory_flow.sql`(아직 커밋 전이라 직접 고침: `delete_item`은 물품 보관(`change_accessory_archive`), `delete_option`은 옵션 보관 + 기본 옵션 넘김, HS 확정 · 검토 기록은 지우지 않음. `reusable_accessory_hs` 뷰를 다시 만들어 보관한 물품 · 옵션의 확정 HS도 다음 검색에 "우리가 확정한 적 있어요" 후보로 나오게 — 재질 · 용도 · 형태가 같을 때만), `accessory_list.tsx` · `accessories/[id]/page.tsx`(삭제 확인창 문구: 목록 · 서류 탭에서 빠지고 HS 확정 기록은 남음), `src/features/products/components/use_form_draft.ts`(신규 훅 `useFormDraft`), `product_form.tsx`(임시 저장 안내 줄 [이어서 쓰기] [지우고 새로 쓰기], 저장 성공 시 지움).
- **판단:** 임시 저장은 이 브라우저(localStorage)에만 남김 — 서버 · AI로 가지 않음. 입력이 멈추고 0.8초 뒤, 그리고 화면을 나갈 때 저장. 새 등록은 하나(`new`), 수정은 제품 코드별. 안내에 답하기 전에는 옛 임시 저장본을 덮어쓰지 않음. 부속물품 화면은 입력이 짧아 임시 저장 안 넣음.

## 2026-11-28 / 탭 전체 점검 후 고치기 (1~12)

- **요청:** 내 탭 전체를 확인해서 어색한 부분 · 고칠 부분을 정리하고 중요한 순서대로 고치기 + 반응형(12번).
- **1. 식품 HSK 10자리 입력:** 수출 · 물류 탭에 칸 추가(점 · 하이픈 허용, 숫자 10개 · 앞 6자리 = HS6 검사, HS6가 비면 앞 6자리로 채움). `form.ts`(EXPORT_TEXT_KEYS에 hsk10, `hs_digits`), `fields.ts`(hsk10 선택 칸 → 일반 칸), `product_form.tsx`, 새 마이그레이션 `20261128000300_save_product_hsk10.sql`(save_product 다시 만듦: HS 찾기로 확정 안 한 제품은 적은 HSK10 저장 + 형식 검사).
- **2. [자료 올리기] 하나로:** 상세 · 할 일의 [자료 올리기] → 수정 화면 + 새 등록과 같은 팝업(`edit?upload=1`). 채운 요청 목록 엑셀은 내려받기 메뉴 아래 링크로, 그 화면은 탭 없이 "채운 요청 목록 올리기".
- **3.** 제품명 비면 노란 칸 + "꼭 필요".
- **4~6.** 할 일 · 목록의 "확인" → "확인 필요". 상세에서 선택 칸이 비면 회색 —. 상세 '소비기한' 칸 이름은 고른 기한 종류를 따름(없으면 '기한'). 상태 이름 '미확인'은 다른 탭 통로 · 엑셀과 같이 쓰는 팀 합의 이름이라 그대로 둠.
- **7~8. 부속물품 상세:** 재질 · 용도는 HS 찾기와 같은 목록에서 고르거나 직접 적기(datalist), 칸 이름 왼쪽(제품 수정 화면과 같은 모양).
- **9~10.** 원재료 입력칸 타자기체 글꼴 뺌. 영양성분 100g당을 못 구하면 열을 숨기고 아래 한 줄로 이유.
- **12. 반응형:** 입력 한 줄은 좁은 화면에서 이름 → 입력 → 표시 세로로, 표는 좁으면 가로로 밀어 보기(최소 폭), 상세 값은 휴대폰에서도 이름 | 값 두 열. `scripts/build_products_ui_css.py`에 `min-w-[560px]` · `min-w-[640px]` 추가.
- **남은 점:** 앱 틀(사이드바 · 큰 제목 상자)의 휴대폰 모양은 팀 공통(유정현) 몫. 휴대폰에서 목록 표는 가로로 밀어서 봄.

## 2026-11-29 / 할 일 버튼 · 내려받기 쓰임 · 엑셀 모양 · HS 근거 바로 열기

- **요청(채채, 사진 1~4):** 할 일 줄 버튼이 너무 많음, 내려받기 파일마다 어떤 용도인지 적기, 엑셀이 너무 엑셀 표 같음(색 채운 표 말고), 부속물품 HS 근거 카드가 관세청 첫 화면으로만 열림.
- **반영 파일:** `src/app/products/[code]/todo_box.tsx`(모아야 할 자료 줄은 [자료 올리기] + [다른 방법 ▾] 하나 — 직접 입력(탭별) · 바로 못 모으면 이유 고르기), `download_menu.tsx`("쓰임: 회사 보관 · 바이어 · 인증기관에 보내기" / "쓰임: 제조사 · 담당자에게 빈 자료 받기"), `src/features/products/excel.ts`(머리줄 색 채우기 · 상태 칸 색 · 합산 줄 배경 없앰 → 굵은 글자 + 진한 아래 선, 기입란 노란 칸만 유지), `src/features/accessories/hs_reasons.ts`(`evidence_links(hs6, hsk10)`: 관세법령정보포털 국내관세율 상세 0201007Q?searchVal=10자리&opnMod=P, 품목분류 국내사례 0203001S?dtrmHsSgn=0000.00-0000&srchYn=Y, HS 해설서 0202002Q(호 해설, opnMod=P), 10자리가 없으면 관세율표 목록 0201002Q?searchVal=6자리), `components/hs_finder.tsx`.
- **판단:** 주소 형식은 채주현 PC 브라우저 · curl로 공개 페이지를 열어 확인(로그인 · 입력 없음). 관세청 표준품명은 공공데이터 파일이라 코드별 주소가 없어 첫 화면 그대로. 시험용 가짜 코드 4911109000은 실제 HSK에 없음(실제는 4911.10-0000).
- **내려받기 창 항목 고르기(채채: 투박함):** 체크 목록 → 칩(누르면 켜고 끔, ✓ 표시). 정리본은 두 줄, 요청 목록 묶음은 이름이 길어 한 줄에 하나. 생성기에 `truncate` · `opacity-70` 추가.
- **나중에:** HS 후보에서 재질만 맞는 화학 · 원료 류(25~38류) 빼기 — 채채가 사례를 모아 다른 스레드에 보낼 때 다시 이야기하기로 함.

## 2026-11-30 / 리뷰 지적 3건 반영 (AI 요청의 제조원 · 외부 공유 엑셀 · 공유 DB 쓰기)

- **요청(채채, 리뷰 캡처):** ① AI 요청에 저장된 값이 같이 가서 비공개 구성품 제조원이 실릴 수 있음 ② 외부 공유 엑셀에 라벨 표시 여부가 '모름'이어도 구성품 제조원이 나옴 ③ 제품 DB 연결에 로그인 세션이 없고, delete_product가 앱 사용자 권한이 없는 hs_classifications를 지워 공유 DB에서는 삭제가 실패함.
- **① 반영:** `fields.ts` 구성품 제조원에 `hide_from_ai` 추가 → `extract.ts`가 AI에 보내는 칸 목록에서 그 칸의 "지금 값"을 뺌(자료 글에서 새 값을 찾는 건 그대로, 저장 전 확인 화면 비교도 그대로). `read_flow.tsx` 안내를 실제와 맞춤: "오른쪽 글과 칸 이름 · 지금 저장된 값을 같이 보내요. 구성품 제조원 · 단가 같은 내부 값은 보내지 않아요."
- **② 반영:** `excel.ts` 외부 공유본은 라벨 표시 여부가 '표시함'일 때만 구성품 제조원 이름을 넣음(모름 · 표시 안 함이면 가림). `share.ts` 다른 탭 통로 external도 같은 기준.
- **③ 반영:** `data.ts`에 `write_db()` — 로컬 Supabase(localhost)이고 운영 모드가 아닐 때만 쓰기 연결을 주고, 팀 공유 DB 주소면 `SharedDbWriteBlocked`로 막음(부속물품 화면과 같은 안전장치). 저장(`persist`) · 삭제(`remove_product`) · 수출 체크(`set_export_selected`) · 식품 HS 찾기(`hs_actions.ts`)가 이걸 씀. 저장은 막히면 화면에 이유를 보여 줌. 읽기는 그대로 `db()`.
- **남은 점:** 로그인이 생기면 사용자 세션을 실은 연결 + RLS로 바꾸고, 로그인 사용자 권한으로 저장 · 삭제가 되는지 격리 DB에서 확인. 그때 delete_product의 HS 기록 정리를 권한 있는 함수로 옮길지 정하기.

## 2026-11-30 / 제품 삭제 권한 오류 고치기

- **요청(리뷰, 채채 전달):** 앱과 같은 권한의 테스트 DB에서 새 제품은 저장되는데, 삭제하면 `permission denied for table hs_classifications`가 나고 제품이 남음. 고친 뒤 로컬 Supabase 제품 화면에서 새 등록 → 삭제 → 목록에서 사라짐까지 확인.
- **원인:** `delete_product`(20261128000200)가 `hs_classifications`의 식품 HS 기록을 직접 지웠는데, 그 표는 anon · authenticated 권한을 회수해 둠. 로컬은 local_only 권한 파일 때문에 되던 것.
- **반영:** 새 마이그레이션 `supabase/migrations/20261130000100_delete_product_keep_hs.sql` — `delete_product`를 다시 정의해 HS 기록은 지우지 않음(부속물품 삭제와 같은 원칙: 확정 이력 보존). product_export가 지워지면 연결만 끊김(on delete set null). 권한을 넓히지 않음(security definer 안 씀). 목록 삭제 확인창에 "HS 확인 기록은 지우지 않고 남겨 둬요." 추가.

## 2026-11-30 / 떡 구성품 공장 증숙 여부 칸

- **요청(규제 담당 회신 5번, 채채 전달):** 떡 구성품에 '공장에서 증숙했는지'를 예 · 아니오 · 미확인으로 받기. 상세 제조법은 필요 없음. 채채: 떡이 아닌 구성품에 '해당 없음'을 사용자가 고르게 하면 기준을 모를 것 → 사용자가 고르지 않게.
- **반영:** 새 마이그레이션 `20261130000200_component_steamed.sql`(components.steamed, 미확인/예/아니오, save_product 다시 만들고 steamed 저장 추가). `fields.ts` 칸 `steamed`(용도 규제, 요청 묶음 원료 정보) + `is_rice_cake()`(식품유형에 '떡'). 수정 화면 구성품 탭은 식품유형이 떡일 때만 "공장 증숙 여부" 선택칸 + 안내 문구. 할 일 · 자료 요청 목록 · 상세도 떡 구성품만(`view.ts`, `form.ts`). 다른 탭 통로(`share.ts`)는 식품유형이 있고 떡이 아닌 구성품에 `steamed`를 '해당 없음' · not_applicable · usable로 넣음(식품유형이 비면 넣지 않음). 정리본 엑셀 구성품 시트에 한 줄. 요청 목록 다시 올리기 · AI 읽기 값 '예 · 아니오' 해석(`apply_changes.ts`). 기능 명세 칸 표에 한 줄.
- **남은 점:** 규제 담당에게 통로 칸 이름(`component.<구성품>.steamed`)과 '해당 없음' 규칙 알리기.

## 2026-12-01
- **요청:** (1) 자료 읽기 확인 화면의 안내 문구를 짧게, "자동으로 가린 것 N개" 요약 표시. (2) 제품 관리 탭 위쪽 큰 제목 박스를 없애고 제목·안내·HS 코드표 칸을 한 줄로.
- **반영:** `read_flow.tsx` 문구 · 가린 개수(종류 수). `feature_screen.tsx`에 `hide_heading` 선택 속성 추가(기본 보임, 다른 탭 영향 없음), `products_screen.tsx`에서 켬, `products/page.tsx`에 작은 제목("제품 관리") 추가.
- **남은 점:** 부속물품·HS 화면도 같은 틀이라 박스가 사라짐 — 작은 제목 필요 여부 확인. `feature_screen.tsx`는 팀 공통 파일이라 PR 설명에 적기.
- **[공용] sanitize 공개 함수 snake_case 통일(채채 승인):** `src/lib/sanitize.ts`의 prepareForAI→prepare_for_ai, maskForAI→mask_for_ai, restoreMasks→restore_masks, checkMasks→check_masks, sanitizeTable→sanitize_table, findLeftovers→find_leftovers, checkClassification→check_classification, assertSafeForAI→assert_safe_for_ai. 이름만 바꿈(동작 그대로). 쓰는 곳 6개(accessories/actions.ts, products/extract.ts · save.ts · feature_spec.md, lib/hs/ai_preview.mts, tests/sanitize_test.mts) 함께 변경. 훅(useFormDraft, useAccount)은 제외. 나라별 주소 규칙은 별도 커밋으로 이어서.
- **build 경고 정리(`hs_refresh.ts`):** `execFile` 호출 첫 인자에 `/*turbopackIgnore: true*/` 주석 추가(동작 변화 없음, 프로젝트 전체 추적 경고 제거 목적).

## 2026-12-01 증숙 칸 리뷰 반영 (PR #5 검토자 지적 4건 + db_rules)
- **①** 요청 목록 다시 올리기 · AI 글에서 '미증숙'과 '증숙 여부 미확인'이 모두 '예'로 읽히던 것 → `apply_changes.ts`의 `steam_from_text()`로 분리(미증숙·비증숙·안 함 → 아니오, 미확인·모름·확인 중·보류 → 값 없음).
- **②** `share.ts`: 떡이 아닌 구성품에 '해당 없음'을 넘기려면 식품유형 상태가 '확인됨'이어야 함(보류·확인 필요·미확인이면 넘기지 않음).
- **③** `form.ts` `blank_tri`가 undefined도 빈 값으로 취급, 임시저장 불러오기(`product_form.tsx`)에서 증숙값이 없으면 '미확인'으로 채움.
- **④** 증숙 칸이 없는 옛 DB: 읽을 때 `data.ts`가 '미확인'으로 채우고, 저장할 때 `persist.ts`가 `components.steamed` 칸 유무를 확인해 없으면 그 값 · 상태를 payload에서 뺌.
- **docs/db_rules.md:** 확인 상태 목록을 한국어 5개(확인됨·확인 필요·미확인·보류·해당 없음)로 맞추고 영문 값과 짝지음.

## 2026-12-01 요청 목록 올리기 입구 · 파일 바로 읽기
- **요청(채채):** 요청 목록 엑셀 올리는 곳이 [자료 올리기]와 헷갈림 → 상세 화면에 [요청 목록 올리기] 버튼을 [내려받기] 옆에 둠. 파일을 올릴 때 확인 단계 없이 안내 문구만, 메일 · 메모 붙여넣기만 확인 화면.
- **반영:** `products/[code]/page.tsx` 버튼 추가. `import_request.ts`: 답변 칸에 목록에 없는 글(예: 미증숙)을 적어도 값으로 읽음, `looks_like_request_sheet()` 추가. `save.ts` `prepare_material`: 요청 목록 엑셀이면 `request_sheet: true`. `read_flow.tsx`: 요청 목록 엑셀을 올리면 전용 화면 안내, 파일은 가린 뒤 바로 AI로 읽음(못 가린 흔적이 남으면 확인 화면으로 돌아옴), 메일 · 메모 글은 확인 화면 유지, 안내 문구와 '자동으로 가린 것 N개' 반영.

## 2026-12-01 제조사 요청을 엑셀 대신 메일 초안으로 (기능 정리)
- **채채 결정:** 기능이 많아 헷갈리니 "제품 정보 정리본 엑셀"과 "제조사 메일 초안" 두 가지만 두고, 받은 값은 처음 올릴 때와 같은 [자료 올리기]로 읽는다.
- **반영:** 새 `app/products/[code]/mail_draft.tsx`(구성품별 번호 질문, 단가 등 내부 칸 제외, 담당자 · 날짜는 [ ] 자리, 복사). `page.tsx`에서 질문 묶음을 만들어 버튼 연결. 내려받기 메뉴는 정리본만. 제거: 자료 요청 목록 엑셀(`excel.ts` request_workbook · request_parts), 요청 목록 다시 올리기 화면(`/products/[code]/import`), `import_request.ts`(`Change` 타입만 `change.ts`로 이동), `preview_request_file`, 엑셀 알아보기(`request_sheet`). 기능 명세 해당 줄 정리.
- **남은 점:** 질문 문구를 칸 이름 그대로 쓰는 중(쉬운 질문 문장으로 다듬기), 삭제 권한이 없어 `_to_delete/` 폴더에 옮겨 둠(채주현이 지우기).

## 2026-12-01 [공용] 나라별 주소 규칙
- **요청(채채):** 주소 거르는 방식을 더 개발. 우리 탭이 AI로 읽는 자료(영양성분표 · 포장 사양 메일 · 영문 라벨)의 수입자 · 분석기관 · 메일 서명 주소가 대상(시험성적서는 CoA 탭 몫).
- **반영:** `src/lib/sanitize.ts`의 주소 규칙을 "나라 코드 → 지우기(remove) + 남은 흔적 검사(leftover)" 표(`ADDRESS_BY_COUNTRY`: KR · VN · SG · FR)로 옮김. 기본은 모든 나라 적용이라 호출부는 그대로. KR · VN 규칙은 그대로 이전. SG 보완(Blk/Block, Road · Street 등 + 번지, #12-34, Singapore 6자리), FR 보완(번지 + rue · avenue · boulevard · bd · chemin 등, 우편번호 5자리 + 도시, Cedex). 흔적 검사는 나라별로 분리. 새 나라는 표에 한 줄 더하면 됨. CI · PL 코드는 건드리지 않음.
- **동작 변경:** 싱가포르 번지 + 길 주소는 예전에는 "남은 흔적이라 AI 차단"이었으나 이제 [주소]로 가려 통과(되돌리기 가능). 이 때문에 기존 시험 2개의 기대값을 "차단 → 가리고 통과"로 바꿈.
- **메일 초안 말투 · 질문 다듬기(채채):** 딱딱한 안내를 실제 거래처 메일 말투로, 칸 이름 대신 쉬운 질문 문장으로. 새 `mail_questions.ts`(칸별 질문, 질문이 없는 칸은 메일에서 뺌), `mail_draft.tsx` 문안 교체(인사 · 부탁 · 배합비 안 적어도 된다는 말을 부드럽게).

## 2026-12-01 제조사 요청 기능 모두 제거 (채채 결정)
- **결정:** 제조사에게 보낼 메일 · 엑셀을 두지 않는다. 처음에 받는 자료를 모두 [자료 올리기]로 읽고, [내려받기]는 사내에서 제품을 관리하는 정리본 엑셀만 남긴다.
- **반영:** `mail_draft.tsx` · `mail_questions.ts`(조사 자동 선택 포함)를 `_to_delete/`로 옮기고 `page.tsx`의 메일 버튼과 질문 묶음 제거, 내려받기 안내를 "사내 관리 · 보관용 정리본"으로. 기능 명세 정리. 앞서 제거한 요청 목록 엑셀 · 올리기 화면과 함께 남은 입구는 [자료 올리기](파일 · 메일 · 메모)와 정리본 내려받기뿐.
- **외부 공유용 정리본(채채):** 공개하지 않는 값은 "외부 공유용이라 뺐어요" 문구 대신 줄 자체를 넣지 않음(`excel.ts`: 비공개 구성품 제조원 줄, 단가 줄).

## 2026-12-01 구성품 "한 봉 양" 칸이 좁아 숫자가 안 보이는 문제 수정
- **증상(채채):** 새 제품 등록 구성품의 "한 봉 양 · 봉 수" 첫 칸에 숫자를 쳐도 칸에 안 보임(구성품 이름 옆 g 표시에는 반영됨).
- **원인:** 칸이 `min-w-0 flex-1`이라 폭이 거의 0으로 줄어듦.
- **수정:** `product_form.tsx` 한 봉 양 입력 칸을 `min-w-[4.5rem] flex-1` + 줄바꿈 허용, → 최종: 한 봉 양 · 단위 · × · 봉 수를 테두리 하나인 박스 안에 함께 넣음(채채 요청)으로 변경.

## 2026-12-01 리뷰(유정현) 머지 전 요청 2건 반영
- **1. 파일도 AI 전에 확인:** `read_flow.tsx`에서 파일 업로드가 확인 화면 없이 바로 읽던 분기 제거(메일 · 메모와 같게 항상 가린 내용 확인). 안내 문구 수정. 이전 결정(파일은 바로 읽기)을 리뷰 요청으로 되돌림. 해외 전화(+84, +65, (+33), 0084-, +1) 가림 규칙을 `sanitize.ts` 전화 규칙 앞에 추가, 시험 추가.
- **2. 옛 요청 링크 종료:** `download/route.ts`에서 type이 없거나 summary가 아니면(?type=request 등) 410과 종료 안내만 보냄(내부 단가 · 비공개 제조원 정리본이 내려가지 않게).

## 2026-12-01 "단가" 말 뒤의 숫자가 안 가려지는 문제 (채채 확인)
- **증상:** 글에 "단가 ○○"라고 적혀 있는데 통화 기호·단위가 없으면 가려지지 않음(금액 규칙은 기호나 원·USD 단위가 붙은 숫자만 가림).
- **수정:** `sanitize.ts`에 금액 규칙 하나 추가: 단가 · 공급가 · 판매가 · 가격 · 원가 · unit price · price · cost 바로 뒤의 숫자(조사 은·는·이·가·콜론 허용, 달러 · 원 · USD 등 단위는 같이)를 `[금액N]`으로 가림. 말(단가)은 그대로 두고 숫자만 가리며 복원 가능. 시험 9개 추가.

## 2026-12-01 시연용 더미 자료 + 파일 업로드부터 시작하는 시연
- **요청(채채):** DB 만들기 전에 시연할 더미 데이터를 만들고, 실제 파일 업로드부터 시연하고 싶음.
- **더미 자료(가상 값):** 시연 국물떡볶이 매운맛(쌀떡 A 100 g × 2 + 분말소스 매운맛 25 g + 건더기 후레이크 5 g), 시연 컵떡볶이 치즈맛(쌀떡 A 110 g + 분말소스 치즈맛 15 g). 원료 사양서 · 영양성분표 · 포장 표시 시안 PDF, 포장 사양 엑셀 · 메일(.eml), 영문 라벨(싱가포르 수입자 주소), 통화 메모(붙여넣기용), 스캔본 PDF(거부 시연) 11개. 배합비 · 단가는 가리기 시연용 1곳씩만. 위치: `private_data/시연자료_1201/`(Git 제외).
- **채채 결정(카드):** 읽기는 "둘 다" — AI 키가 있으면 AI, 없으면 시연용 코드 읽기로 자동 전환.
- **반영:** 새 `demo_reader.ts`(시연용 코드 읽기). `extract.ts`: 칸 목록에 제품명 · 구성품 양 · 100g당 영양성분 10개 추가, AI 답에 `new_components`(자료에 처음 나온 구성품) 추가, 키 없으면 `demo_read`, .eml 머리글 풀기, 새 등록일 때 "다른 제품" 경고 조정. `apply_changes.ts`: `component:new~이름:칸` 키로 구성품 만들기(빈 첫 구성품 재사용), 영양 숫자 · 구성품 양 넣기, 포장 재질 "부위: 재질" 읽기. 기능 명세 7-1 · 7-2.
- **sanitize 고친 것(더미 자료 점검 중 발견):** '충청북도'처럼 도 이름 전체로 쓴 주소 미가림, 해외 전화 규칙이 '043-000-1234'의 뒷부분 · '(100g당)' · '(700W)'를 전화로 가림, '-001' 줄바꿈 뒤 '원재료'를 금액(원)으로 가림, '가로 180 × 세로 250'을 주소 흔적으로 보고 AI 차단.


## 2026-12-01 시연 모드 영양값 기준 확인 (리뷰 요청)
- **증상:** AI 키가 없는 시연 모드에서 "25g당 60kcal" 자료를 올리면 "100g당 60kcal"로 들어감.
- **수정:** `demo_reader.ts`에 `nutrition_basis()` 추가. 자료에 "100g당" · "100mL당" · "per 100 g"처럼 기준이 적혀 있고, 구성품 단위(g · mL)와 같을 때만 영양 칸을 자동 입력. 기준이 없거나 25g당 · 1회 제공량당 등 다르거나 한 자료에 섞여 있거나 구성품 단위와 다르면 영양 칸은 넣지 않음. 영양성분 자료 이름에는 실제 기준(100g당 / 100mL당)을 적음.

## 2026-12-01 자료 올리기: 여러 파일 한 번에 (채채 요청)
- **요청:** [자료 올리기]에서 파일이 한 번에 하나만 올라감. 여러 개 올리고 싶음. 확인 칸이 너무 작아질 수 있으니 코드로 안 잡히는 파일만 보이게 하면 어떤지 질문 → 리뷰어 요청(파일도 AI 전에 확인)과 충돌하므로 "한 줄 요약 목록 + 흔적 있는 파일은 자동 펼침 + 나머지는 눌러서 펼침"으로 정함.
- **구현:** `batch_flow.tsx`(새 파일) `BatchFlow`: 파일을 하나씩 코드로 가린 뒤 목록(파일 이름 · 자동으로 가린 것 N개 · 남은 흔적 여부), 흔적이 있거나 읽을 수 없는 파일은 자동으로 펼침, 펼치면 원래 글 | AI로 보낼 글(직접 가리기 · 되돌리기) → [모두 확인했어요, AI로 보내기] → 파일별 읽은 값 표(같은 칸이 여러 파일에 있으면 앞 파일만 미리 체크) → 칸에 채우기(파일별로 자료 이름 기록). `read_flow.tsx`: DropZone이 여러 파일(`multiple`)을 받고, 2개 이상이면 BatchFlow, 1개 · 메일 · 메모는 기존 흐름.

## 2026-12-01 새 구성품은 단위 정하기 전까지 영양값 자동 입력 안 함 (리뷰 요청)
- **증상:** 새 소스(새 구성품)를 등록할 때 시연 모드에서 "100mL당 60kcal" 자료를 넣으면 "100g당 60kcal"로 들어감(새 구성품은 단위가 없는데 자료 기준을 따라 g로 가정함).
- **수정:** `demo_reader.ts` `nutrition_ok`: 기존 구성품이 있고 그 구성품의 단위(g · mL)가 자료 기준(100g당 · 100mL당)과 같을 때만 영양값 입력. 새 구성품 · 양을 아직 안 적은 구성품은 단위를 모르므로 입력하지 않음. 영양성분 자료 이름 기록도 같은 조건.
- **영향:** 자료로 새 구성품을 처음 만들 때는 영양값이 채워지지 않는다. 구성품의 양(단위 포함)을 먼저 정한 뒤 영양 자료를 올리면 채워진다.

## 2026-12-01 리뷰 2차(#12 머지 보류) 반영: 영양 기준 · 여러 파일
- **1. 영양 기준이 둘 이상인 표:** `1회 제공량(25g)당 / 100g당`, `25g당 | 100g당`, `1봉당 / 100g당`처럼 기준이 여럿이면 어느 값이 어느 기준인지 알 수 없어 영양값을 넣지 않음(`demo_reader.ts` `nutrition_basis`: 제공량 · 회 · 봉 · 포 · 팩 · 개 · 인분 당 표현이나 100이 아닌 기준이 하나라도 있으면 null).
- **1-2. 여러 파일에서 단위가 바뀔 때:** `holds.ts`(새 파일) `find_holds`: 이번 읽기에서 구성품 단위(g ↔ mL)가 바뀌면 그 구성품의 영양값(같은 파일 · 다른 파일 모두)은 미리 체크하지 않고 이유를 표시.
- **2. 다른 제품 경고:** `extract.ts`가 `other_products`를 돌려주고(`save.ts` `read_material`도 기본값 제공), 값이 나온 파일에 다른 제품이 있으면 그 파일의 값은 모두 미리 체크하지 않고 경고와 이유를 표시. `batch_flow.tsx`는 파일별 경고(시연 안내는 한 번만)와 이유를 표시, `read_flow.tsx`(파일 하나 · 메일 · 메모)도 같은 기준. 같은 칸이 여러 파일에 있으면 앞 파일만 체크하던 규칙도 `find_holds`로 합침.
- **lint:** `tests/demo_reader_basis_check.mts`의 any 5건을 타입으로 정리.

## 2026-12-01 같은 칸이 여러 파일에 있을 때 알림 (채채 요청)
- `batch_flow.tsx` 읽은 값 화면 위쪽에 안내 상자 추가: 어느 칸(구성품 · 항목)이 어느 파일들에 있는지, 각 값이 무엇인지, 값이 서로 다른지(같은지) 표시(최대 6개). 앞 파일만 미리 체크했다는 설명 포함. 같은 칸을 두 파일에서 모두 체크하면 적용 버튼 옆에 "같은 칸을 두 파일에서 체크했어요(항목). 아래 파일 값이 나중에 들어가요" 경고. 줄마다 "같은 칸이 앞 파일에도 있어요" 이유는 기존대로.

### 12/1 여러 파일 값 충돌 안내 (Claude)
- 요청: 같은 칸이 여러 파일에 있을 때 체크로만 막지 말고 "A 파일의 (가)가 B 파일의 (나)와 충돌해요. 확인해 주세요. 어떤 값으로 할까요?"처럼 안내.
- batch_flow.tsx: 같은 칸에 서로 다른 값이 있으면 어느 파일도 미리 체크하지 않고, 위쪽 '충돌' 안내에서 파일별 값 / 넣지 않기를 고르게 함. 값이 같은 중복은 기존처럼 앞 파일만 체크.
- 시험 자료(private_data/영양기준_시험/, Git 제외): test_cookie_spec.txt(가상 쿠키), test_storage_conflict.txt(보관 조건 충돌).

### 12/1 리뷰 3건 (단위 변경·제품명·같은 이름 파일) (Claude)
1. 구성품 단위(g↔mL)를 바꾸면 기존 영양값이 있을 때 영양 자료 출처를 비우고, 구성품·영양성분 탭에 "100g당 → 100mL당 다시 확인" 안내, 출처 없이는 저장 못 하게 막음(product_form.tsx, apply_changes.ts 자료 업로드로 단위가 바뀔 때도 출처 비움).
2. 여러 파일에서 제품명을 체크하면 다른 제품명이 적힌 파일의 값은 모두 체크 해제+이유 표시(holds.ts enforce_product_name). 제품명을 고르거나 바꿀 때마다 다시 계산.
3. 같은 이름 파일은 "(2번째)"로 구분하고, 충돌 선택·적용을 이름이 아니라 순서(index)로 처리(batch_flow.tsx). 이전에는 이름으로 골라 두 파일이 같이 체크됐음.
- 단위 변경 경고를 눈에 띄는 노란 상자로 바꾸고 영양성분 탭 위에도 표시, 해당 구성품 영양 칸을 노란 칸으로 표시 (product_form.tsx). 미검증: 화면.

### 12/1 업로드·내려받기·계산·단위 환산 전체 재점검 (Claude)
- 영양값 읽기(apply_changes.ts nutrient_value): 자료 단위가 칸과 다르면 환산(나트륨 1.2 g→1200 mg, 열량 1046 kJ→250 kcal, mg→g), "100g당 57kcal"처럼 기준 숫자가 앞에 와도 칸 단위가 붙은 숫자를 우선.
- 구성품 양 읽기(amount_from_text): kg→g, L→mL 환산, "2봉 × 100g"에서 양 100·개수 2. 이전엔 "1 kg"이 1 g으로 들어갔음.
- 저장 전 검사(form.ts validate): 구성품 개수는 1 이상 정수, mL 구성품 한 포 실중량은 0보다 큼, 영양값은 0 이상 숫자. 쉼표 숫자(1,200)는 검사·미리보기·저장 모두 같은 방식으로 처리. 이전엔 'abc'가 조용히 빈 값으로 저장됐음.
- 업로드(read_flow.tsx, batch_flow.tsx, upload_limits.ts): 서버 한 번에 약 1MB 한도라 900KB 넘는 파일은 올리기 전에 안내, 서버 호출이 실패해도 "읽는 중" 상태로 멈추지 않고 안내.
- 내려받기(download/route.ts): 파일 이름의 특수문자(/ : * ? " < > |)를 _로 바꾸고 헤더에 안전하게 인코딩.
- 영양 합산·엑셀: 또떡EZ 시험성적서 값으로 합산(열량 510.24, 나트륨 1071.8, 총중량 226 g, 1인분 255.12) 맞음. 간장 실중량 없음·일부 영양값 비어 있음·구성품 0개·영양 전체 null·특수문자 제품명으로 엑셀 만들기 모두 통과.

## 2026-12-01 일부러 오류를 넣은 시연 자료 (12~20번)
- **요청(채채):** 잘못된 값을 확인할 수 있게 일부러 오류를 넣은 파일도 추가.
- **반영:** `private_data/시연자료_1201/`에 12~20번(다른 제품 섞임, 옛 사양서 값 충돌, 숫자 칸 글자 · HS 5자리, 못 가린 주소 메모, 배합비 열, 사진, 내용량 합계 틀림, 당류>탄수화물, 용량 초과). 시연 순서 문서 4장에 잡히는 것 · 못 잡는 것 정리.
- `demo_reader.ts`: 다른 작업에서 덮인 시연용 읽기 수정 3개 다시 반영(원재료 뒤 '알레르기' 줄 이어 붙임 방지, '(주)'를 단위 괄호로 지우던 것, 포장 크기 끝 괄호), HS가 6자리보다 짧아도 읽어 저장할 때 안내가 뜨게 함.

### 12/1 화면 5가지 직접 확인과 수정 (Claude)
- 클라우드에서 같은 코드로 개발 서버를 띄우고 실제 브라우저(Playwright)로 확인: g→mL 경고, 저장 차단, 같은 이름 파일 막기, 1MB 넘는 파일 안내, 값 충돌 선택, 제품명 선택(떡/쿠키).
- 확인 중 찾아 고친 것(holds.ts, batch_flow.tsx): ① 제품명으로 빠진 파일 때문에 남던 보관 조건 충돌 안내가 사라지지 않음 → 남은 파일 하나면 충돌 표시를 지우고 미리 체크. ② 제품명을 고르면 제품명 선택 칸이 사라져 다시 못 바꿈 → 제품명 칸은 계속 보임. ③ 제품명을 다시 떡으로 바꾸면 보관 조건이 체크되지 않음 → 돌아온 파일은 다시 미리 체크. ④ 채우기 버튼의 칸 수가 겹쳐 세어짐(2개인데 3개) → 중복 제거.

### 12/1 여러 제품 자료가 섞일 때 화면 정리 (Claude)
- 원인 1(쿠키 값이 그대로 들어감): 새 등록 화면의 빈 구성품(이름이 빈 칸)이 "자료 속 제품 이름이 이미 있는 구성품 이름에 포함되는지" 검사를 전부 통과시켜 다른 제품 판정이 안 됐음 → 이름이 빈 구성품·제품명은 비교에서 뺌(extract.ts). 그래서 쿠키 이름 뒤 올린 국물떡볶이 자료의 영문 제품명이 쿠키에 들어갔음.
- 원인 2(충돌 안내가 수십 줄): 다른 제품 파일을 한 번에 올리면 제품명 · 영문명 · 소비기한 등 모든 칸이 충돌로 나열됨 → 제품 이름이 둘 이상이면 먼저 "이 등록에 쓸 제품"을 고르게 하고, 고르기 전에는 어느 값도 체크하지 않음. 고른 제품 파일끼리만 충돌을 비교(holds.ts PENDING_HOLD, batch_flow.tsx).
- 파일별 값 표는 접고 펼치게 함(3개 이상이거나 제외된 파일은 처음엔 접힘, 줄 제목에 읽은 값·체크 개수 표시).
- 같은 값끼리의 "같은 칸을 두 파일에서 체크" 경고는 값이 다를 때만 표시.
- 구성품 질문: 원료 사양서처럼 구성품 자료의 이름은 구성품 이름(제품명 칸 아님)으로 들어가서, 구성품이 다르면 칸 이름이 달라 충돌하지 않음. 같은 구성품을 두 파일이 다르게 적었을 때만 충돌.

### 12/2 제품이 섞인 자료 3가지 추가 수정 (Claude)
- [공용] src/lib/sanitize.ts: 원료 공급처(받지 않는 정보)가 AI로 가는 글에 남던 문제 → "공급처/공급업체/공급사/납품처/거래처/supplier/vendor: 값"을 지움(되돌리지 않음), 엑셀 열 이름에도 같은 말 추가. 시험 3개 추가(sanitize 시험 모두 통과).
- 한 파일에 제품이 둘 이상(제품명 줄이 여러 개, 예: 포장사양 엑셀)이면 제품별 조각으로 나눠 읽음(product_split.ts). 파일 하나만 올려도 같은 화면(batch_flow)을 쓰고, 제품 고르기에서 조각 단위로 고름. 돌아가기 누르면 원래 파일 목록으로 복원.
- 제품명이 없는 구성품 자료(원료 사양서)는 파일 이름·구성품 이름의 "○○맛"이 고른 제품의 맛과 다르면 체크하지 않음(holds.ts FLAVOR_HOLD). 맛 표시가 없는 자료는 그대로. 한계: 맛 이름으로만 추정함.

### 12/2 리뷰 3차 반영 (Claude)
- 요청: 45mL→25g 자료+100mL당 영양표가 100g당으로 저장되는 문제, 제품명 열이 둘째 열일 때 행 섞임, 개수 1,000 → 1, HS 품목표 `혜윰 PL` 5행 확인.
- 변경: apply_changes.ts(기준 단위 비교·양 먼저 적용), form.ts(unit_move_errors·쉼표), save.ts, product_form.tsx, product_split.ts(제품명 열 위치 무관), hyeyum_items.csv·hyeyum_library.py·마이그레이션 주석(가상 예시로 교체).
- 12/2: 단위가 바뀐 구성품 영양값에 기준(100g당/100mL당) 선택 화면 추가 (holds.ts UNIT_HOLD, batch_flow.tsx).
