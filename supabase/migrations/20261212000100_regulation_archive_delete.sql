-- 원본 테이블의 개인용 조회·쓰기 범위를 유지하고 보관함의 지정한 이력 한 건만 지운다.
create function public.delete_regulation_archive_result(result_key uuid, actor uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if actor is null or actor is distinct from auth.uid() then
    raise exception 'account mismatch' using errcode = '42501';
  end if;
  delete from public.regulation_review_results r
  where r.id = result_key
    and (r.owner_id = actor or regulation_private.can_read_colleague(r.owner_id));
  return found;
end $$;

revoke all on function public.delete_regulation_archive_result(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.delete_regulation_archive_result(uuid, uuid) to authenticated;
