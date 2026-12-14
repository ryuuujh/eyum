-- 12/13 채채: 휴지통 [영구 삭제]를 한 번에. 휴지통에 있는지 확인하는 일과 지우는 일을 한 함수에서 행을 잠근 채 한다
-- (확인과 삭제 사이에 다른 담당자가 되살린 제품이 지워지지 않게). 표 · 칸은 바뀌지 않는다. 여러 번 실행해도 같다.
-- 이 함수가 없는 DB에서는 앱이 영구 삭제를 막고 안내한다 (확인 뒤 따로 지우는 옛 방식은 쓰지 않는다).
begin;

create or replace function public.purge_trashed_product(p_code text)
returns void language plpgsql set search_path = pg_catalog, public as $$
begin
  perform 1 from public.products where code = p_code and status = 'archived' and trashed_at is not null for update;
  if not found then raise exception 'Product not in trash'; end if;
  perform public.delete_product(p_code);
end;
$$;
revoke all on function public.purge_trashed_product(text) from public, anon, authenticated;
grant execute on function public.purge_trashed_product(text) to service_role;

commit;
