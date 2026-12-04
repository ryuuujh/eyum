-- 제품과 실제로 수정한 기존 구성품의 기준 버전을 잠금 안에서 대조한다.
create function public.save_product_at_revision(payload jsonb, expected_updated_at timestamptz, component_revisions jsonb)
returns uuid
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  actual_revision timestamptz;
  expected record;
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
  return public.save_product(payload);
end;
$$;

revoke execute on function public.save_product_at_revision(jsonb, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.save_product_at_revision(jsonb, timestamptz, jsonb) to service_role;
