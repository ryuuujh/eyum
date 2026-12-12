-- 보관함 첨부는 현재 작성 중인 초안의 증빙과 분리한다.
create table regulation_private.archive_files (
  id uuid primary key, owner_id uuid not null references auth.users(id) on delete cascade,
  product_code text not null, country_code text not null, object_path text not null unique
);
create view regulation_private.visible_archive_files with (security_barrier = true) as
  select * from regulation_private.archive_files
  where owner_id = auth.uid() or regulation_private.can_read_colleague(owner_id);
revoke all on regulation_private.archive_files, regulation_private.visible_archive_files from public, anon, authenticated, service_role;
grant select on regulation_private.visible_archive_files to authenticated;
create policy regulation_archive_attached_files on storage.objects for select to authenticated using (
  bucket_id = 'regulation_evidence' and exists (
    select from regulation_private.visible_archive_files f where f.object_path = objects.name
  )
);
create function public.regulation_collaboration_file_path(file_id uuid, author_id uuid, product text, country text)
returns text language sql stable security invoker set search_path = '' as $$
  select object_path from regulation_private.visible_archive_files
  where id = file_id and owner_id = author_id and product_code = product and country_code = country
$$;

create table regulation_private.archive_changes (
  id bigint generated always as identity primary key,
  result_id uuid not null references public.regulation_review_results(id) on delete cascade,
  request_id uuid not null, actor_id uuid not null, actor_name text not null,
  changed_at timestamptz not null default clock_timestamp(),
  item_name text not null, doc_key text not null, field text not null,
  previous_value jsonb, next_value jsonb not null,
  unique(result_id, actor_id, request_id)
);
revoke all on regulation_private.archive_changes from public, anon, authenticated, service_role;
create view public.regulation_archive_changes with (security_barrier = true) as
  select c.id,c.result_id,c.changed_at,c.actor_name,c.item_name,c.doc_key,c.field,c.previous_value,c.next_value
  from regulation_private.archive_changes c join public.regulation_review_archive r on r.id=c.result_id;
revoke all on public.regulation_archive_changes from public, anon, authenticated, service_role;
grant select on public.regulation_archive_changes to authenticated;

-- 행 단위 잠금 후, 호출자가 본 필드만 비교·수정한다. 사용자가 보낸 스냅샷은 받지 않는다.
create function public.edit_regulation_archive_item(
  result_key uuid, actor uuid, request_key uuid, item_key text, field_name text, expected jsonb, replacement jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.regulation_review_results%rowtype;
  target_path text[];
  node jsonb;
  old_value jsonb;
  new_value jsonb;
  file_id uuid;
  path text;
begin
  if actor is null or actor is distinct from auth.uid() or request_key is null then
    raise exception 'account mismatch' using errcode='42501';
  end if;
  select * into strict r from public.regulation_review_results where id=result_key
    and owner_id <> actor and regulation_private.can_read_colleague(owner_id) for update;
  if exists(select from regulation_private.archive_changes where result_id=r.id and actor_id=actor and request_id=request_key) then
    return r.snapshot;
  end if;
  -- 배열 순번은 저장된 행·서류 ID를 찾은 뒤 DB 안에서만 사용한다. 중복 ID도 거부한다.
  select p,n into strict target_path,node from (
    select array['groups',(gi-1)::text,'rows',(ri-1)::text] ||
      case when d is null then array[]::text[] else array['documents',(di-1)::text] end as p,
      coalesce(d,row_data) as n,
      case when d is null then row_data->>'id' else (row_data->>'id') || ':' || (d->>'id') end as k
    from jsonb_array_elements(r.snapshot->'groups') with ordinality g(group_data,gi)
    cross join lateral jsonb_array_elements(group_data->'rows') with ordinality rows_(row_data,ri)
    left join lateral jsonb_array_elements(row_data->'documents') with ordinality docs(d,di) on true
    where row_data->>'status'='필수' and not coalesce((d->'targets') ? '?', false)
  ) items where k=item_key;
  if field_name is null or field_name not in ('ready','evidence') then raise exception 'unknown field'; end if;
  old_value := node->field_name;
  if coalesce(old_value,'null'::jsonb) is distinct from coalesce(expected,'null'::jsonb) then
    raise exception 'archive_item_changed' using errcode='40001';
  end if;
  if field_name='ready' then
    if jsonb_typeof(replacement) is distinct from 'boolean' then raise exception 'invalid ready value'; end if;
    new_value := replacement;
  else
    file_id := (replacement->>'id')::uuid;
    path := actor::text || '/' || file_id::text;
    if jsonb_typeof(replacement->'name') is distinct from 'string'
      or length(trim(replacement->>'name')) not between 1 and 200
      or not exists(select from storage.objects where bucket_id='regulation_evidence' and name=path)
      then raise exception 'invalid archive attachment'; end if;
    insert into regulation_private.archive_files values(file_id,r.owner_id,r.product_code,r.country_code,path);
    new_value := jsonb_build_object('id',file_id,'name',replacement->>'name','archive',true);
  end if;
  if new_value is not distinct from old_value then return r.snapshot; end if;
  update public.regulation_review_results set snapshot=jsonb_set(r.snapshot,target_path || field_name,new_value)
    where id=r.id returning snapshot into r.snapshot;
  insert into regulation_private.archive_changes(result_id,request_id,actor_id,actor_name,item_name,doc_key,field,previous_value,next_value)
    select r.id,request_key,actor,coalesce(nullif(raw_user_meta_data->>'display_name',''),nullif(raw_user_meta_data->>'full_name',''),nullif(raw_user_meta_data->>'name',''),'팀원'),
      node->>'name',item_key,field_name,old_value,new_value from auth.users where id=actor;
  return r.snapshot;
end $$;
revoke all on function public.edit_regulation_archive_item(uuid,uuid,uuid,text,text,jsonb,jsonb),
  public.regulation_collaboration_file_path(uuid,uuid,text,text) from public, anon, authenticated, service_role;
grant execute on function public.edit_regulation_archive_item(uuid,uuid,uuid,text,text,jsonb,jsonb),
  public.regulation_collaboration_file_path(uuid,uuid,text,text) to authenticated;
