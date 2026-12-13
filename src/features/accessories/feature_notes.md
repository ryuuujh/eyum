# 부속물품 · HS 찾기 — 작업 메모

11/27부터 제품 관리 탭 전체(제품 + 부속물품 + HS 찾기)를 Claude 한 곳에서 이어서 작업한다. 이 폴더와 아래 파일은 GPT가 만든 v4 통합본(heyum-ci-pl-accessories-v4)을 그대로 옮긴 것이다. 원본 ZIP은 프로젝트 파일 `product-tab/gpt-archive/`에 보관.

## 파일

| 역할 | 경로 |
|---|---|
| 서류용 부속물품 통로 | `src/app/api/accessories/route.ts` (`?selected=1`), `src/app/api/accessories/[option_id]/route.ts` (GET 상세 · PATCH 서류 포함 체크) |
| 통로 응답 만들기 | `src/features/accessories/document_routes.ts`, `document_fields.ts` |
| 화면 부품 | `export_selection_checkbox.tsx`(옵션별 서류 포함), `option_hs_panel.tsx`(옵션 → HsCodePicker) |
| HS 찾기 공통 | `src/components/hs/hs_code_picker.tsx`, `hs_ai_preview.tsx`, `src/lib/hs/*` (계약 `contracts.ts`) |
| DB | `supabase/migrations/…0300`(공식 HS 코드표) `…0400`(검토 이력) `…0600`(부속물품 · 옵션) `…0700`(확정 · 재검토 RPC) `…0800`(검색) `…1000`(옵션 서류 포함) `…1100`(옵션 가액 · 통화) |
| 로컬 전용 권한 | `supabase/local_only/accessory_document_permissions.sql` — 가상 데이터만 있는 독립 로컬 DB에서만. 기본 DB 이름이 postgres면 같은 세션에서 먼저 `SET heyum.local_accessory_permissions = 'on';` |
| DB 검증 | `tests/verify_team_options.sql` |

## 규칙 (합의된 것)

- 옵션별 `export_selected` 기본 false, 옵션이나 물품을 보관하면 해제, 복원해도 다시 체크해야 함.
- 통로 `fields`는 제품 통로와 같은 배열 모양, usable = confirmed 또는 not_applicable.
- 가액 · 통화는 옵션마다 저장, 내부 조회에만. `external=1`과 AI 전송에서는 뺀다.
- HOME 제품 알림은 팀 DB에서 현재 로그인 세션의 토큰으로 읽는다. 로그인 계정이 바뀌면 이전 알림을 비우고 다시 읽는다.
- 부속물품 통로(/api/accessories)와 목록 · 상세 · HS 찾기 · 재질 목록은 팀 DB에서 로그인한 팀원만 읽는다(12/8). AI 의견(유료)은 부속물품 담당자(product_writer)만. 로컬 DB에서는 확인 없음.
- 12/8 3차 리뷰: 읽기는 로그인만이 아니라 혜윰 팀원(app_metadata.eyum_member = true, HOME · CoA와 같은 기준. 제품 담당자 product_writer도 허용)인지 확인한다(data.ts accessory_reader_check). 팀원이 아니면 통로는 403 member_required. HS 확정 · 상세 저장은 화면을 열 때 값과 지금 DB 값이 같을 때만 저장한다(20261208000900, tests/verify_accessory_concurrent_edit.sql).
- 상세 저장은 서버가 읽은 값(expect)을 DB 함수 accessory_save_info가 행을 잠근 채 다시 확인한 뒤 한 번에 저장한다(20261208000800). 그사이 다른 사람이 같은 행을 저장했으면 아무것도 바꾸지 않고 안내.
- 사람이 직접 입력한 식품 HS는 `existing_classification`의 확인일 · 확인자 · 검토 ID가 null일 수 있다.

## 화면 (11/27 Claude 추가)

| 화면 | 경로 |
|---|---|
| 부속물품 목록 (옵션마다 한 줄, 서류 포함 체크) | `/products` 아래 `#accessories` — `components/accessory_list.tsx` |
| 새 부속물품 | `/products/accessories/new` |
| 부속물품 상세 (물품 정보 · 옵션 · 가액 · 서류용 칸 · HS 찾기 · 재검토 · 보관/되살리기 · 옵션 추가) | `/products/accessories/[id]?option=<옵션 ID>` |
| 제품 HS 찾기 | 제품 상세 `/products/[code]#hs` |

- 저장은 모두 DB 함수 `accessory_action(p jsonb)` (GPT 로컬 시안 `local_accessory_action`을 옮김), 식품 HS는 `food_hs_action(p jsonb)` — `supabase/migrations/20261127000100_accessory_action.sql`.
- 팀 DB에서는 두 함수 권한을 열지 않는다. 로컬 확인은 `supabase/local_only/accessory_screen_permissions.sql` (document_permissions 다음에).
- 서버 동작: `actions.ts`(부속물품), `src/features/products/hs_actions.ts`(식품). 읽기: `data.ts`.

## 서류 탭이 제품 · 부속물품을 같은 코드로 읽는 법 (11/27)

- 두 상세 응답 모두 `item_type`(`food` · `accessory`), `item_id`, `name_ko`, `for`, `external`, `summary`, `fields[]`, `packs`를 준다. 판정은 `fields[].usable`만 쓴다.
- 숫자 계산은 `packs`(같은 모양): 개당 중량 `packs.unit.gross_g`, CTN 입수 · 순중량 · 총중량 · 크기 `packs.outer.units_per_ctn · net_kg · gross_kg · size_cm{l,w,h}`. 부속물품에 없는 값은 null.
- `fields[].field`는 DB 칸 이름이라 제품 · 부속물품이 다르다 (개당 중량 `unit_gross_g` ↔ `unit_weight_g`, 원산지 `finished_country` ↔ `origin`, 영문명 `name_en` ↔ `item_name_en`). **서류 탭은 `fields[].doc_key`로 찾는다** (11/27, `src/features/products/doc_keys.ts`): `name_ko` · `name_en` · `hs6` · `hsk10` · `origin_country` · `unit_price` · `currency` · `units_per_ctn` · `ctn_net_kg` · `ctn_gross_kg` · `ctn_size` · `unit_gross_g`. 부속물품 CTN 크기도 제품처럼 칸 하나(`option.ctn_size`, 원값 `{ l, w, h, unit: 'cm' }`, 상태는 세 칸 중 가장 나쁜 것)로 준다.
- 목록: 제품 `GET /api/products?selected=1`은 가벼운 목록(code · item_id), 부속물품 `GET /api/accessories?selected=1`은 상세 배열.

- 12/13: 부속물품 화면은 개당 순중량(`unit_weight_g`, g)과 원산지만 받는다. CTN 입수 · 순중량 · 총중량은 화면에서 받지 않고, 이미 저장된 값은 그대로 통로에 나간다(새 물품은 null). `packs.unit.gross_g`에 나가는 부속물품 값은 개당 순중량이다. 입력 규칙(`unit_weight.ts`, DB 함수도 같은 규칙): 숫자 1~7자리, 소수점 아래 3자리까지, 0보다 큼. 쉼표는 세 자리마다 찍힌 천 단위만 떼고 받는다(1,000 → 1000). 단위 글자 · 범위 · 어림 · 부호 · 지수 · NaN은 저장하지 않는다. 개당 순중량은 바꿨을 때만 DB로 보낸다. 입수 · CTN 중량 칸이 있던 옛 화면의 저장은 받지 않고 안내한다.

## 공식 HS 데이터 반자동 갱신과 잇는 곳 (11/27)

- 마이그레이션 `20261127000200_hs_data_update_links.sql`. 식품 · 부속물품이 같은 공식 데이터를 쓰므로 둘 다 대상.
- GPT 적용 함수가 새 버전을 켠 **같은 트랜잭션 안에서** `mark_hs_items_for_review(바뀐 부호[], 사유)`와 `resolve_hs_data_notice(알림, 'applied', 승인자, 새 버전)`를 부른다.
- 영향 판단: 품목 부호(hsk10, 없으면 hs6)가 바뀐 부호로 시작하면 영향. 6자리만 확정한 품목은 그 아래 10자리가 바뀌어도 영향. 검토 이력 없는 직접 입력도 포함.
- 재검토 전환: 이력이 있으면 `mark_hs_classification_for_review`, 없으면 field_status만 needs_check. HS 값 · 확정자 · 확정일 · 이력은 그대로.
- 알림: `record_hs_data_notice(데이터, 종류, change_key, 메시지, 상세)` — 같은 change_key는 한 번만.
- 홈 탭용 알림 통로: `GET /api/products/notices(?all=1)` (`src/features/products/notice_passage.ts`의 `TabNotice` 모양).
- GPT 작업자(11/27 합침): 마이그레이션 `20261127000300_hs_data_refresh.sql`, `scripts/hs_metadata_check.py`(하루 한 번 실행, HSK 7일 · 표준품명 한 달 간격), `hs_stage_upload.py`(엑셀 검증 · 승인 전 버전 만들기), `hs_refresh_service.py`(`check_now` · `upload` · `compare` · `approve` · `resolve_no_change` · `history`). Python 3 + psycopg 3 + openpyxl, `HS_REFRESH_DATABASE_URL`. 화면 연결 전.
- 새 파일을 켜지 않고 넣기만: `python scripts/build_hs_official_sql.py HSK.xlsx 표준품명.xlsx --stage-only`

## 남은 일

- 식품 HS 검색이 약함("떡" → 떡갈잎 · 떡밥): 별칭 사전(`hs_search_aliases`) 채우기 또는 AI 검색어(OpenAI 승인 필요) 중 결정.
- 공식 HS 코드표: `scripts/build_hs_official_sql.py`로 관세청 엑셀 2개 → SQL을 만들어 psql로 넣는다(로컬은 11/27 적재 완료, 팀 DB는 승인 뒤). 만든 SQL(약 20MB)은 Git에 넣지 않는다.
- 팀 공통 DB 적용 · 실제 AI 호출 · 운영 권한(로그인)은 승인 뒤.
