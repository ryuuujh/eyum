-- 같은 구성품을 쓰는 두 제품이 구성품 확인 상태(제조사 확인 등)를 동시에 다르게 저장할 때, 나중 저장이 앞 저장을 조용히 덮지 않게 한다.
-- 저장하려는 구성품 상태 행의 기준 시각(없으면 null)을 제품·구성품 잠금 안에서 현재 값과 대조한다.
create function public.save_product_at_revision(
  payload jsonb, expected_updated_at timestamptz, component_revisions jsonb, status_revisions jsonb
)
returns uuid
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  actual_revision timestamptz;
  expected record;
  status_row public.field_status%rowtype;
begin
  select p.updated_at into actual_revision from public.products p
  where p.id = (payload->'product'->>'id')::uuid for update;
  if actual_revision is distinct from expected_updated_at then raise exception 'stale_product_edit'; end if;

  for expected in
    select * from jsonb_to_recordset(component_revisions) as c(id uuid, updated_at timestamptz) order by id
  loop
    select c.updated_at into actual_revision from public.components c where c.id = expected.id for update;
    if not found or expected.updated_at is null or actual_revision is distinct from expected.updated_at then
      raise exception 'stale_product_edit';
    end if;
  end loop;

  for expected in
    select * from jsonb_to_recordset(status_revisions)
      as s(entity_type text, entity_id uuid, field_key text, updated_at timestamptz)
    order by entity_type, entity_id, field_key
  loop
    select * into status_row from public.field_status s
    where s.entity_type = expected.entity_type and s.entity_id = expected.entity_id and s.field_key = expected.field_key
    for update;
    if found then
      if expected.updated_at is null or status_row.updated_at is distinct from expected.updated_at then
        raise exception 'stale_product_edit';
      end if;
    elsif expected.updated_at is not null then
      raise exception 'stale_product_edit';
    end if;
  end loop;
  return public.save_product(payload);
end;
$$;

revoke execute on function public.save_product_at_revision(jsonb, timestamptz, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_product_at_revision(jsonb, timestamptz, jsonb, jsonb) to service_role;
