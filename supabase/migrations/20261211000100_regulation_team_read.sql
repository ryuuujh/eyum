-- 로그인 사용자는 기존처럼 자기 자료를 본다. 팀원끼리는 검토 결과와 증빙만 추가로 읽는다.
-- 예전에 팀원 외 계정도 개인 자료를 저장할 수 있었으므로, 열람자와 작성자의 현재 팀 권한을 모두 확인한다.
create schema regulation_private;
revoke all on schema regulation_private from public;
grant usage on schema regulation_private to authenticated;

-- auth.users에 직접 조회 권한을 주지 않는다. 원본 권한이 회수됐으면 예전 JWT로도 공유 자료를 읽지 못한다.
create function regulation_private.can_read_colleague(author_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_eyum_member()
    and exists (
      select 1 from auth.users viewer
      where viewer.id = auth.uid() and viewer.raw_app_meta_data ->> 'eyum_member' = 'true'
    )
    and exists (
      select 1 from auth.users author
      where author.id = author_id and author.raw_app_meta_data ->> 'eyum_member' = 'true'
    )
$$;
revoke all on function regulation_private.can_read_colleague(uuid) from public, anon, authenticated, service_role;
grant execute on function regulation_private.can_read_colleague(uuid) to authenticated;

-- 기존 앱의 진행 중 증빙 목록과 저장 재시도는 원본 테이블을 개인 범위로 조회한다.
-- 원본의 RLS는 개인 전용으로 유지하고 아래 읽기 경로에서만 공유한다.
create view public.regulation_review_archive with (security_barrier = true, security_invoker = false) as
  select r.id, r.owner_id, r.product_code, r.product_name, r.country_code, r.pending_count, r.saved_at, r.title, r.snapshot
  from public.regulation_review_results r
  where r.owner_id = (select auth.uid()) or regulation_private.can_read_colleague(r.owner_id);
revoke all on public.regulation_review_archive from public, anon, authenticated, service_role;
grant select on public.regulation_review_archive to authenticated;

create view regulation_private.team_evidence with (security_barrier = true, security_invoker = false) as
  select f.id, f.owner_id, f.product_code, f.country_code, f.object_path
  from public.regulation_evidence_files f where regulation_private.can_read_colleague(f.owner_id);
revoke all on regulation_private.team_evidence from public, anon, authenticated, service_role;
grant select on regulation_private.team_evidence to authenticated;

-- 브라우저에서는 파일 메타데이터를 통째로 요청하지 않고 이력과 일치하는 한 건의 경로를 구한다.
create function public.regulation_archive_evidence_path(file_id uuid, author_id uuid, product text, country text)
returns text language sql stable security invoker set search_path = '' as $$
  select f.object_path from regulation_private.team_evidence f
  where f.id = file_id and f.owner_id = author_id and f.product_code = product and f.country_code = country
$$;
revoke all on function public.regulation_archive_evidence_path(uuid, uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.regulation_archive_evidence_path(uuid, uuid, text, text) to authenticated;

-- 연결 정보가 저장된 증빙만 팀에 공개한다. 업로드만 되고 연결 저장에 실패한 파일은 기존처럼 본인만 볼 수 있다.
create policy regulation_evidence_objects_team_select on storage.objects
  for select to authenticated using (
    bucket_id = 'regulation_evidence' and exists (
      select 1 from regulation_private.team_evidence f where f.object_path = objects.name
    )
  );
