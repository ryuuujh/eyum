-- 로컬 DB에서만 실행. 두 작업의 스냅샷을 먼저 읽고 입수 저장 뒤 확인 요청을 적용한다.
begin;
set local role service_role;
do $$
declare
  fixture_id uuid := gen_random_uuid();
  fixture_code text := 'confirm-test-' || fixture_id::text;
  product_snapshot jsonb;
  export_snapshot jsonb;
  content_confirmation jsonb;
  initial_time timestamptz := now() - interval '1 minute';
begin
  insert into public.products (id, code, name_ko, net_content_value, net_content_unit)
  values (fixture_id, fixture_code, '가상 확인 검증 제품', 180, 'g');
  insert into public.product_export (product_id, units_per_ctn) values (fixture_id, 24);
  insert into public.field_status (entity_type, entity_id, field_key, status, note, updated_at)
  values ('product', fixture_id, 'net_content_value', 'needs_check', '내용량 근거', initial_time),
    ('product', fixture_id, 'units_per_ctn', 'needs_check', '입수 근거', initial_time);

  select to_jsonb(p) into product_snapshot from public.products p where p.id = fixture_id;
  select to_jsonb(e) into export_snapshot from public.product_export e where e.product_id = fixture_id;
  content_confirmation := jsonb_build_array(jsonb_build_object(
    'entity_type', 'product', 'entity_id', fixture_id, 'field_key', 'net_content_value', 'updated_at', initial_time
  ));
  perform public.save_product(jsonb_build_object('product', product_snapshot,
    'exportInfo', export_snapshot || '{"units_per_ctn":30}'::jsonb,
    'statuses', jsonb_build_array(jsonb_build_object('entity_type', 'product', 'entity_id', fixture_id,
       'field_key', 'units_per_ctn', 'status', 'confirmed'))));
  perform public.confirm_product_fields(fixture_id, content_confirmation);
  if not exists (select 1 from public.product_export e where e.product_id = fixture_id and e.units_per_ctn = 30) then
    raise exception 'confirmation overwrote the carton quantity';
  end if;
  if (select count(*) from public.field_status where entity_id = fixture_id and field_key in ('net_content_value', 'units_per_ctn') and status = 'confirmed') <> 2 then
    raise exception 'confirmation changed another status or failed to confirm the selection';
  end if;
  begin
    perform public.confirm_product_fields(fixture_id, content_confirmation);
    raise exception 'a stale confirmation succeeded';
  exception when raise_exception then
    if sqlerrm <> 'stale_product_confirmation' then raise; end if;
  end;
end;
$$;
rollback;
