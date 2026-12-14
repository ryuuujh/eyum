-- 식품 규제 탭: 내 검토 이력 한 건 삭제(2026-12-10).
-- 로그인한 계정은 관리자·일반 사용자 구분 없이 본인이 저장한 결과(regulation_review_results) 한 건씩만 지운다.
--   - 권한: authenticated에 delete만 준다. 비로그인(anon)·public에는 주지 않는다(요청 자체가 42501로 거절된다).
--   - 행 범위: RLS 정책이 owner_id = 로그인 세션의 사용자(auth.uid())인 행만 지우게 한다. 다른 계정의 결과는 ID를 알아도
--     지울 대상에 보이지 않아 오류 없이 0건이 된다. 화면은 0건을 실패로 보지 않고 ‘이미 삭제됐거나 이 계정의 이력이 아니에요’로 안내하며
--     목록을 다시 읽는다(재조회에 성공했을 때만 ‘목록을 새로 불러왔어요’). 관리자 예외는 두지 않는다.
--   - 지우지 않는 것: 진행 초안(regulation_review_drafts, 준비 완료 체크 포함), 증빙 연결 정보(regulation_evidence_files),
--     증빙 원본 파일(storage.objects, 버킷 regulation_evidence). 이 테이블들에는 삭제 권한·정책을 주지 않고, 결과와 외래키·연쇄 삭제도 없다.
--     그래서 같은 증빙 파일을 가리키는 다른 이력은 삭제 후에도 저장 당시 증빙을 그대로 연다.
--   - 고치기 권한은 그대로 없다(저장한 결과의 내용·제목은 바뀌지 않는다).
-- 적용 순서: 20261204001000_regulation_reviews.sql, 20261209000200_regulation_review_result_title.sql 다음.

grant delete on public.regulation_review_results to authenticated;

create policy regulation_review_results_own_delete on public.regulation_review_results
  for delete to authenticated using (owner_id = (select auth.uid()));
