-- 보관함의 ‘새 이력으로 저장’. 클라이언트가 읽어 둔 스냅샷을 그대로 INSERT하지 않는다.
-- 원본 편집·삭제와 같은 행을 잠근 채 버전 확인부터 사본 생성까지 한 번에 처리한다.
create function public.copy_regulation_archive_result(
  source_key uuid, actor uuid, request_key uuid, expected_version uuid, ready_changes jsonb, copy_title text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  original public.regulation_review_results%rowtype;
  saved public.regulation_review_results%rowtype;
  next_snapshot jsonb;
  change_item record;
  target_path text[];
begin
  if actor is null or actor is distinct from auth.uid() or request_key is null then
    raise exception 'account mismatch' using errcode = '42501';
  end if;

  -- 같은 요청이 겹치면 먼저 끝난 결과를 쓴다. 응답만 잃은 뒤 원본이 바뀌거나 삭제돼도 동일하다.
  perform pg_advisory_xact_lock(hashtextextended('archive_copy/' || actor::text || '/' || request_key::text, 0));
  select * into saved from public.regulation_review_results
    where owner_id = actor and request_id = request_key;
  if not found then
    select * into original from public.regulation_review_results
      where id = source_key and owner_id = actor for update;
    if not found then return null; end if;
    if original.archive_version is distinct from expected_version then
      raise exception 'archive_source_changed' using errcode = '40001';
    end if;
    if jsonb_typeof(ready_changes) is distinct from 'object' or ready_changes = '{}'::jsonb then
      raise exception 'invalid ready changes' using errcode = '22023';
    end if;

    next_snapshot := original.snapshot;
    for change_item in select key, value from jsonb_each(ready_changes) loop
      if jsonb_typeof(change_item.value) is distinct from 'boolean' then
        raise exception 'invalid ready value' using errcode = '22023';
      end if;
      -- 행 ID 또는 행 ID:서류 ID로만 찾는다. 경로, 파일, 판정 등은 외부에서 받지 않는다.
      begin
        select array['groups',(gi-1)::text,'rows',(ri-1)::text] ||
          case when d is null then array['ready'] else array['documents',(di-1)::text,'ready'] end
          into strict target_path
        from jsonb_array_elements(original.snapshot->'groups') with ordinality g(group_data,gi)
        cross join lateral jsonb_array_elements(group_data->'rows') with ordinality rows_(row_data,ri)
        left join lateral jsonb_array_elements(nullif(row_data->'documents','null'::jsonb)) with ordinality docs(d,di) on true
        where row_data->>'status' = '필수' and not coalesce((d->'targets') ? '?', false)
          and case when d is null then row_data->>'id'
                   else (row_data->>'id') || ':' || nullif(d->>'id','') end = change_item.key;
      exception when no_data_found or too_many_rows then
        raise exception 'invalid ready target' using errcode = '22023';
      end;
      next_snapshot := jsonb_set(next_snapshot, target_path, change_item.value);
    end loop;

    insert into public.regulation_review_results
      (owner_id, request_id, product_code, product_name, country_code, pending_count, snapshot, snapshot_version, title)
    values
      (actor, request_key, original.product_code, original.product_name, original.country_code,
       original.pending_count, next_snapshot, original.snapshot_version, copy_title)
    returning * into saved;
  end if;
  return jsonb_build_object(
    'id', saved.id, 'owner_id', saved.owner_id, 'product_code', saved.product_code,
    'product_name', saved.product_name, 'country_code', saved.country_code,
    'pending_count', saved.pending_count, 'saved_at', saved.saved_at, 'title', saved.title
  );
end $$;

revoke all on function public.copy_regulation_archive_result(uuid,uuid,uuid,uuid,jsonb,text)
  from public, anon, authenticated, service_role;
grant execute on function public.copy_regulation_archive_result(uuid,uuid,uuid,uuid,jsonb,text) to authenticated;
