-- 현재 체크리스트에서만 숨긴다. 저장 이력은 계속 같은 파일 ID를 연다.
alter table public.regulation_evidence_files
  add column detached boolean not null default false;

create function public.detach_regulation_evidence(file_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.regulation_evidence_files
     set detached = true
   where id = file_id and owner_id = (select auth.uid());
  if not found then
    raise exception 'evidence unavailable' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.detach_regulation_evidence(uuid) from public, anon, authenticated, service_role;
grant execute on function public.detach_regulation_evidence(uuid) to authenticated;
