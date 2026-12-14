-- 확인 액션은 값 테이블을 건드리지 않고 본 제품의 선택된 상태 행만 바꾼다.
create function public.confirm_product_fields(p_product_id uuid, p_fields jsonb)
returns void
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  entry record;
  status_row public.field_status%rowtype;
begin
  if jsonb_typeof(p_fields) is distinct from 'array' or jsonb_array_length(p_fields) = 0 then
    raise exception 'invalid_product_confirmation';
  end if;
  perform 1 from public.products where id = p_product_id for update;
  if not found then raise exception 'invalid_product_confirmation'; end if;

  for entry in
    select * from jsonb_to_recordset(p_fields) as f(entity_type text, entity_id uuid, field_key text, updated_at timestamptz)
    order by entity_type, entity_id, field_key
  loop
    if entry.entity_type is null or entry.entity_id is null or entry.field_key is null or not (
      (entry.entity_type = 'product' and entry.entity_id = p_product_id) or
      (entry.entity_type = 'component' and exists (
        select 1 from public.product_components
        where product_id = p_product_id and component_id = entry.entity_id
      ))
    ) then raise exception 'invalid_product_confirmation'; end if;

    select * into status_row from public.field_status s
    where s.entity_type = entry.entity_type and s.entity_id = entry.entity_id and s.field_key = entry.field_key
    for update;
    if found then
      if status_row.updated_at is distinct from entry.updated_at or status_row.status not in ('needs_check', 'on_hold', 'missing') then
        raise exception 'stale_product_confirmation';
      end if;
      update public.field_status
      set status = 'confirmed', note = null, wait_reason = null, wait_who = null, requested_at = null
      where id = status_row.id;
    else
      if entry.updated_at is not null then raise exception 'stale_product_confirmation'; end if;
      insert into public.field_status (entity_type, entity_id, field_key, status)
      values (entry.entity_type, entry.entity_id, entry.field_key, 'confirmed')
      on conflict (entity_type, entity_id, field_key) do nothing;
      if not found then raise exception 'stale_product_confirmation'; end if;
    end if;
  end loop;
end;
$$;

revoke execute on function public.confirm_product_fields(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.confirm_product_fields(uuid, jsonb) to service_role;
