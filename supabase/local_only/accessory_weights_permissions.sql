-- 로컬 전용(accessory_screen_permissions.sql과 같은 조건). 12/7 부속물품 CTN 중량 입력
begin;
alter function public.accessory_weights(jsonb) security definer;
grant execute on function public.accessory_weights(jsonb) to anon, service_role;
commit;
