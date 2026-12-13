-- 작성자가 고른 파일은 새 이력에만 연결한다. 체크만 바꾸는 기존 6인자 함수는 그대로 둔다.
create function public.copy_regulation_archive_with_files(
  source_key uuid, actor uuid, request_key uuid, expected_version uuid,
  ready_changes jsonb, copy_title text, evidence_changes jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  original public.regulation_review_results%rowtype;
  saved public.regulation_review_results%rowtype;
  next_snapshot jsonb;
  change_item record;
  target_path text[];
  file_id uuid;
  file_path text;
  file_name text;
begin
  if actor is null or actor is distinct from auth.uid() or request_key is null then
    raise exception 'account mismatch' using errcode = '42501';
  end if;

  -- 기존 저장 함수와 같은 요청 잠금. 성공 응답 유실 후에는 이미 연결한 파일도 다시 처리하지 않는다.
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
    if jsonb_typeof(ready_changes) is distinct from 'object'
      or jsonb_typeof(evidence_changes) is distinct from 'object'
      or (ready_changes = '{}'::jsonb and evidence_changes = '{}'::jsonb)
      or copy_title is null or length(copy_title) not between 1 and 120 or copy_title <> btrim(copy_title) then
      raise exception 'invalid archive changes' using errcode = '22023';
    end if;

    next_snapshot := original.snapshot;
    -- 한 서류에 체크와 첨부를 함께 적용할 수 있다. 여러 파일은 경로 순으로 잠근다.
    for change_item in
      select k, v, is_file from (
        select key as k, value as v, false as is_file from jsonb_each(ready_changes)
        union all
        select key, value, true from jsonb_each(evidence_changes)
      ) changes order by is_file, v->>'id', k
    loop
      -- 클라이언트는 서류 키만 보낸다. 필수 행 또는 대상이 분명한 하위 서류를 정확히 하나만 찾는다.
      begin
        select array['groups',(gi-1)::text,'rows',(ri-1)::text] ||
          case when d is null then array[]::text[] else array['documents',(di-1)::text] end
          into strict target_path
        from jsonb_array_elements(original.snapshot->'groups') with ordinality g(group_data,gi)
        cross join lateral jsonb_array_elements(group_data->'rows') with ordinality rows_(row_data,ri)
        left join lateral jsonb_array_elements(nullif(row_data->'documents','null'::jsonb)) with ordinality docs(d,di) on true
        where row_data->>'status' = '필수' and not coalesce((d->'targets') ? '?', false)
          and case when d is null then row_data->>'id'
                   else (row_data->>'id') || ':' || nullif(d->>'id','') end = change_item.k;
      exception when no_data_found or too_many_rows then
        raise exception 'invalid archive target' using errcode = '22023';
      end;

      if not change_item.is_file then
        if jsonb_typeof(change_item.v) is distinct from 'boolean' then
          raise exception 'invalid ready value' using errcode = '22023';
        end if;
        next_snapshot := jsonb_set(next_snapshot, target_path || array['ready'], change_item.v);
        continue;
      end if;

      file_name := change_item.v->>'name';
      if jsonb_typeof(change_item.v->'name') is distinct from 'string'
        or length(file_name) not between 1 and 200 or btrim(file_name) = ''
        or file_name ~ '[[:cntrl:]/]' or strpos(file_name, chr(92)) > 0
        or jsonb_typeof(change_item.v->'id') is distinct from 'string'
        or change_item.v->>'id' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        or change_item.v->'archive' is distinct from 'true'::jsonb
        or change_item.v - array['id','name','archive'] <> '{}'::jsonb then
        raise exception 'invalid archive attachment' using errcode = '22023';
      end if;
      file_id := (change_item.v->>'id')::uuid;
      file_path := actor::text || '/' || file_id::text;
      -- 00700의 경로 잠금과 미연결 검사를 재사용한다. 초안에서 분리된 파일도 재사용할 수 없다.
      if not regulation_private.can_remove_unlinked_evidence(file_path)
        or not exists (select from storage.objects
          where bucket_id = 'regulation_evidence' and name = file_path and owner_id = actor::text) then
        raise exception 'unavailable archive attachment' using errcode = '22023';
      end if;
      insert into regulation_private.archive_files (id, owner_id, product_code, country_code, object_path)
        values (file_id, actor, original.product_code, original.country_code, file_path)
        on conflict do nothing;
      if not found then raise exception 'duplicate archive attachment' using errcode = '22023'; end if;
      next_snapshot := jsonb_set(next_snapshot, target_path || array['evidence'],
        jsonb_build_object('id',file_id,'name',file_name,'archive',true));
    end loop;

    begin
      insert into public.regulation_review_results
        (owner_id, request_id, product_code, product_name, country_code, pending_count, snapshot, snapshot_version, title)
      values
        (actor, request_key, original.product_code, original.product_name, original.country_code,
         original.pending_count, next_snapshot, original.snapshot_version, copy_title)
      returning * into saved;
    exception when check_violation then
      -- 증빙을 추가해 스냅샷 크기 제한 등을 넘으면 전체를 거절하고 미연결 파일 정리를 허용한다.
      raise exception 'invalid archive copy' using errcode = '22023';
    end;
  end if;
  return jsonb_build_object(
    'id', saved.id, 'owner_id', saved.owner_id, 'product_code', saved.product_code,
    'product_name', saved.product_name, 'country_code', saved.country_code,
    'pending_count', saved.pending_count, 'saved_at', saved.saved_at, 'title', saved.title
  );
end $$;

revoke all on function public.copy_regulation_archive_with_files(uuid,uuid,uuid,uuid,jsonb,text,jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.copy_regulation_archive_with_files(uuid,uuid,uuid,uuid,jsonb,text,jsonb) to authenticated;
