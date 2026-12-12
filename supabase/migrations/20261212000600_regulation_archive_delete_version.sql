-- 삭제 확인창을 연 뒤에 바뀐 준비 상태·첨부와 그 변경 기록을 보호한다.
-- 기존 이력에도 버전을 부여한다. 체크를 원래대로 되돌려도 이전 확인은 효력을 잃는다.
alter table public.regulation_review_results
  add column archive_version uuid not null default gen_random_uuid();

create function regulation_private.bump_archive_version()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.archive_version := gen_random_uuid();
  return new;
end $$;
revoke all on function regulation_private.bump_archive_version() from public, anon, authenticated, service_role;
create trigger regulation_review_results_version before update on public.regulation_review_results
  for each row execute function regulation_private.bump_archive_version();

-- 스냅샷과 버전을 같은 행에서 함께 읽는다. 기존 열 순서·공유 조건·뷰 권한은 유지한다.
create or replace view public.regulation_review_archive with (security_barrier = true, security_invoker = false) as
  select r.id, r.owner_id, r.product_code, r.product_name, r.country_code, r.pending_count, r.saved_at,
         r.title, r.snapshot, r.archive_version
  from public.regulation_review_results r
  where r.owner_id = (select auth.uid()) or regulation_private.can_read_colleague(r.owner_id);

-- 작성자도 버전을 확인하는 RPC만 사용한다. 예전 화면의 직접 삭제와 2인수 RPC는 차단한다.
revoke delete on public.regulation_review_results from public, anon, authenticated, service_role;
drop policy regulation_review_results_own_delete on public.regulation_review_results;
drop function public.delete_regulation_archive_result(uuid, uuid);

create function public.delete_regulation_archive_result(result_key uuid, actor uuid, expected_version uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  current_version uuid;
begin
  if actor is null or actor is distinct from auth.uid() then
    raise exception 'account mismatch' using errcode = '42501';
  end if;
  -- 편집 RPC와 같은 행을 잠근 뒤 버전을 대조한다. 삭제되었거나 접근할 수 없으면 둘 다 false다.
  select r.archive_version into current_version
  from public.regulation_review_results r
  where r.id = result_key and (r.owner_id = actor or regulation_private.can_read_colleague(r.owner_id))
  for update;
  if not found then return false; end if;
  if current_version is distinct from expected_version then
    raise exception 'archive_result_changed' using errcode = '40001';
  end if;
  delete from public.regulation_review_results r
  where r.id = result_key and (r.owner_id = actor or regulation_private.can_read_colleague(r.owner_id));
  return found;
end $$;

revoke all on function public.delete_regulation_archive_result(uuid, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.delete_regulation_archive_result(uuid, uuid, uuid) to authenticated;
