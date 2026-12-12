-- 12/12 채채: 팀 DB에서도 제품 관리 화면에 '공식 HS 코드표' 상자와 새 버전 알림이 보이게.
-- 앱 서버만(서버 키, service_role) 코드표 상태 함수를 부를 수 있게 연다. 로그인한 브라우저(anon · authenticated)는 그대로 막힘.
-- 알림 처리 · 새 코드표 적용은 앱이 제품 담당자 계정인지 확인한 뒤에만 부른다 (hs_write_blocked)
begin;
alter function public.hs_data_action(jsonb) security definer set search_path = public;
grant execute on function public.hs_data_action(jsonb) to service_role;
alter function public.hs_review_items() security definer set search_path = public;
grant execute on function public.hs_review_items() to service_role;
commit;
