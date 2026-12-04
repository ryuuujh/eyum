-- 로컬 전용: 가상 데이터만 있는 독립 로컬 DB에서만 쓴다. 팀 DB에 넣지 말 것.
-- accessory_document_permissions.sql 다음에 같은 세션에서 실행한다.
-- 기본 DB 이름이 postgres면 먼저 SET heyum.local_accessory_permissions = 'on';
begin;
do $$
begin
  if current_database() !~ '^heyum_verify_[0-9a-f]{16}$'
    and current_setting('heyum.local_accessory_permissions', true) is distinct from 'on' then
    raise exception 'Local development database opt-in required';
  end if;
end;
$$;

-- 화면은 이 두 함수만 부른다. 표 자체 권한은 열지 않는다.
alter function public.accessory_action(jsonb) security definer;
alter function public.food_hs_action(jsonb) security definer;
-- 제품 저장은 service_role로만 열려 있어(20261203000100), 제품 저장용 서비스 키를 쓰는 로컬에서도 HS 찾기가 되게 같이 연다
grant execute on function public.accessory_action(jsonb), public.food_hs_action(jsonb) to anon, service_role;
commit;

-- 11/28: 새 부속물품 흐름 · 삭제 (20261128000200_accessory_flow.sql)
begin;
alter function public.accessory_flow(jsonb) security definer;
grant execute on function public.accessory_flow(jsonb) to anon;
commit;
