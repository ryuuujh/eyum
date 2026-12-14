-- 병합한 편집 값의 기준 버전을 제품 잠금 안에서 검증한다.
create function public.save_product_at_revision(payload jsonb, expected_updated_at timestamptz)
returns uuid
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  current_updated_at timestamptz;
begin
  select p.updated_at into current_updated_at from public.products p
  where p.id = (payload->'product'->>'id')::uuid for update;
  if not found or current_updated_at is distinct from expected_updated_at then
    raise exception 'stale_product_edit';
  end if;
  return public.save_product(payload);
end;
$$;

revoke execute on function public.save_product_at_revision(jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.save_product_at_revision(jsonb, timestamptz) to service_role;
