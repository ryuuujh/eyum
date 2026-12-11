-- 12/8 PR #42 리뷰: 부속물품 상세의 [저장]을 한 번에 (물품 이름 · 영문 · 설명 + 옵션 하나일 때 재질 · 용도 + 옵션별 CTN 입수 · 중량).
-- 전에는 서버가 함수를 여러 번 따로 불러서, 두 번째 옵션 중량이 틀리면 앞 옵션만 저장되고 멈췄다.
-- 이 함수 하나 안에서 부르면 어느 하나라도 실패할 때 모두 되돌아간다 (Postgres 함수 호출은 한 트랜잭션).
-- 무엇을 바꿀지(다른 사람이 바꾼 칸을 되돌리지 않기)는 서버가 정해서 넘긴다 (src/features/accessories/actions.ts save_accessory_info).
begin;
create or replace function public.accessory_save_info(p jsonb)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  item jsonb;
begin
  if p ? 'rename' then perform public.accessory_action(p->'rename' || jsonb_build_object('action', 'rename')); end if;
  if p ? 'option' then perform public.accessory_action(p->'option' || jsonb_build_object('action', 'edit_option')); end if;
  for item in select value from jsonb_array_elements(coalesce(p->'weights', '[]'::jsonb)) loop
    perform public.accessory_weights(item);
  end loop;
end $$;

revoke all on function public.accessory_save_info(jsonb) from public, anon, authenticated;
grant execute on function public.accessory_save_info(jsonb) to service_role;
commit;
