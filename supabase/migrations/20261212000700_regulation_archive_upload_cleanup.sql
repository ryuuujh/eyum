-- 충돌로 연결되지 못한 증빙만 업로더가 Storage API로 정리한다.
-- 기존 본인 폴더 SELECT 정책을 사용한다. 연결된 증빙은 교체·분리·이력 삭제 후에도 보존한다.
create function regulation_private.can_remove_unlinked_evidence(object_name text)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
begin
  if auth.uid() is null or object_name is null or object_name !~
     ('^' || auth.uid()::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  then return false; end if;

  -- 연결 중이면 그 트랜잭션이 끝난 뒤 최신 연결 정보를 본다. 보관함 파일의
  -- owner_id는 이력 작성자이므로 업로더의 열람 권한과 무관하게 두 테이블 모두 검사한다.
  perform pg_advisory_xact_lock(hashtextextended('regulation_evidence/' || object_name, 0));
  return not exists (select from regulation_private.archive_files where object_path = object_name)
     and not exists (select from public.regulation_evidence_files where object_path = object_name);
end $$;
revoke all on function regulation_private.can_remove_unlinked_evidence(text) from public, anon, authenticated, service_role;
grant execute on function regulation_private.can_remove_unlinked_evidence(text) to authenticated;

create policy regulation_evidence_unlinked_delete on storage.objects for delete to authenticated using (
  bucket_id = 'regulation_evidence' and owner_id = (select auth.uid())::text
  and regulation_private.can_remove_unlinked_evidence(name)
);

-- 정리가 먼저 잠금을 잡았다면, 기다리던 첨부가 삭제된 파일을 연결하지 않도록 재검사한다.
create function regulation_private.check_evidence_before_link()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('regulation_evidence/' || new.object_path, 0));
  if not exists (select from storage.objects where bucket_id = 'regulation_evidence' and name = new.object_path)
  then raise exception 'object missing' using errcode = '22023'; end if;
  return new;
end $$;
revoke all on function regulation_private.check_evidence_before_link() from public, anon, authenticated, service_role;
create trigger regulation_archive_files_link before insert on regulation_private.archive_files
  for each row execute function regulation_private.check_evidence_before_link();
create trigger regulation_evidence_link before insert on public.regulation_evidence_files
  for each row execute function regulation_private.check_evidence_before_link();
