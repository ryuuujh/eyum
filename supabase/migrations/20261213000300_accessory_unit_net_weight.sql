-- 12/13 채채: 부속물품은 박스 입수 · 총중량을 받지 않고 개당 순중량(g)만 받는다 (CI/PL이 수량으로 계산).
-- 1) accessory_weights: unitWeightG 키가 오면 accessory_options.unit_weight_g를 저장하고 상태를 확인됨으로 남긴다(비우면 상태 삭제).
--    unitsPerCtn · ctnNetKg · ctnGrossKg는 전과 같이 받은 값을 그대로 쓴다(화면은 지금 값을 그대로 다시 보낸다 → 이미 저장된 값은 유지).
-- 2) accessory_save_info: expect에 unitWeightG가 있으면 그사이 바뀌었는지 확인한다.
-- 3) 화면이 이 변경이 적용된 DB인지 알 수 있게 accessory_save_features()를 둔다.
-- 4) 정현님 재검토: 값이 바뀐 칸만 상태 · 메모를 고친다. 안 고친 칸(화면이 그대로 다시 보낸 입수 · CTN 중량 등)의 '확인 필요' · 메모는 그대로 둔다.
-- 표 · 칸은 새로 만들지 않는다(unit_weight_g는 20261126001000에 있음). 여러 번 실행해도 같다.
begin;

create or replace function public.accessory_weights(p jsonb)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  opt uuid := (p->>'optionId')::uuid;
  units integer := nullif(p->>'unitsPerCtn','')::integer;
  net numeric := nullif(p->>'ctnNetKg','')::numeric;
  gross numeric := nullif(p->>'ctnGrossKg','')::numeric;
  unit_text text := btrim(coalesce(p->>'unitWeightG',''));
  unit_g numeric;
  old_row public.accessory_options%rowtype;
  k text;
  v numeric;
  was numeric;
begin
  -- 개당 순중량은 아는 모양만 받는다: 숫자 1~7자리, 소수점 아래 3자리까지 (NaN · Infinity · 지수 · 16진수 · 단위 글자는 거절). 화면 규칙과 같다
  if unit_text <> '' and unit_text !~ '^([0-9]{1,7}(\.[0-9]{1,3})?|\.[0-9]{1,3})$' then raise exception '개당 순중량은 0보다 큰 숫자로 입력 필요'; end if;
  unit_g := nullif(unit_text,'')::numeric;
  if units is not null and units <= 0 then raise exception '입수는 1 이상으로 입력해 주세요.'; end if;
  if (net is not null and net < 0) or (gross is not null and gross < 0) then raise exception '중량은 0 이상으로 입력해 주세요.'; end if;
  if unit_g is not null and unit_g <= 0 then raise exception '개당 순중량은 0보다 큰 숫자로 입력 필요'; end if;
  if net is not null and gross is not null and gross < net then raise exception '총중량은 순중량보다 작을 수 없어요.'; end if;
  select * into old_row from public.accessory_options where id=opt and archived_at is null for update;
  if not found then raise exception '부속물품 옵션을 찾을 수 없어요.'; end if;
  update public.accessory_options set units_per_ctn=units, ctn_net_kg=net, ctn_gross_kg=gross,
    unit_weight_g=case when p ? 'unitWeightG' then unit_g else unit_weight_g end,
    origin=case when p ? 'origin' then nullif(btrim(p->>'origin'),'') else origin end
    where id=opt and archived_at is null;
  if not found then raise exception '부속물품 옵션을 찾을 수 없어요.'; end if;
  foreach k in array array['units_per_ctn','ctn_net_kg','ctn_gross_kg'] loop
    v := case k when 'units_per_ctn' then units when 'ctn_net_kg' then net else gross end;
    was := case k when 'units_per_ctn' then old_row.units_per_ctn when 'ctn_net_kg' then old_row.ctn_net_kg else old_row.ctn_gross_kg end;
    -- 같은 값으로 다시 저장이면 지금 상태 · 메모를 그대로 둔다
    if v is not distinct from was then continue; end if;
    if v is null then
      delete from public.field_status where entity_type='accessory_option' and entity_id=opt and field_key=k;
    else
      insert into public.field_status(entity_type,entity_id,field_key,status,updated_at)
        values('accessory_option',opt,k,'confirmed',now())
        on conflict(entity_type,entity_id,field_key) do update set status='confirmed',wait_reason=null,note=null,updated_at=now();
    end if;
  end loop;
  if p ? 'unitWeightG' and unit_g is distinct from old_row.unit_weight_g then
    if unit_g is null then
      delete from public.field_status where entity_type='accessory_option' and entity_id=opt and field_key='unit_weight_g';
    else
      insert into public.field_status(entity_type,entity_id,field_key,status,updated_at)
        values('accessory_option',opt,'unit_weight_g','confirmed',now())
        on conflict(entity_type,entity_id,field_key) do update set status='confirmed',wait_reason=null,note=null,updated_at=now();
    end if;
  end if;
end $$;

create or replace function public.accessory_save_info(p jsonb)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  item jsonb;
  ex jsonb := p->'expect';
  acc public.accessories%rowtype;
  opt public.accessory_options%rowtype;
  changed text[] := '{}';
begin
  if ex is not null then
    select * into acc from public.accessories where id = (ex->>'id')::uuid for update;
    if not found then raise exception 'accessory_changed_meanwhile: 물품'; end if;
    if ex ? 'name' and coalesce(acc.item_name, '') is distinct from ex->>'name' then changed := array_append(changed, '물품 이름'); end if;
    if ex ? 'nameEn' and coalesce(acc.item_name_en, '') is distinct from ex->>'nameEn' then changed := array_append(changed, '영문 이름'); end if;
    if ex ? 'description' and coalesce(acc.description, '') is distinct from ex->>'description' then changed := array_append(changed, '설명'); end if;
    -- 3차 리뷰: 화면을 연 뒤 옵션이 추가 · 삭제됐으면(옵션 수가 다르면) 저장하지 않는다. 옵션 추가(accessory_flow 'add_option')도 물품 행을 잠그므로 순서가 정해진다
    if ex ? 'optionCount' and (select count(*) from public.accessory_options o where o.accessory_id = acc.id) is distinct from (ex->>'optionCount')::bigint then
      changed := array_append(changed, '옵션 구성');
    end if;
    for item in select value from jsonb_array_elements(coalesce(ex->'options', '[]'::jsonb)) loop
      select * into opt from public.accessory_options
        where id = (item->>'optionId')::uuid and accessory_id = acc.id for update;
      if not found then changed := array_append(changed, '옵션'); continue; end if;
      if item ? 'optionName' and coalesce(opt.option_name, '') is distinct from item->>'optionName' then changed := array_append(changed, '옵션 이름'); end if;
      if item ? 'code' and coalesce(opt.management_code, '') is distinct from item->>'code' then changed := array_append(changed, '관리 코드'); end if;
      if item ? 'shape' and coalesce(opt.attributes->>'shape', opt.attributes->>'form', '') is distinct from item->>'shape' then changed := array_append(changed, '형태'); end if;
      if item ? 'size' and coalesce(opt.attributes->>'size', '') is distinct from item->>'size' then changed := array_append(changed, '규격'); end if;
      if item ? 'material' and coalesce(opt.material, '') is distinct from item->>'material' then changed := array_append(changed, '재질'); end if;
      if item ? 'purpose' and coalesce(opt.intended_use, '') is distinct from item->>'purpose' then changed := array_append(changed, '용도'); end if;
      if item ? 'unitsPerCtn' and coalesce(to_jsonb(opt.units_per_ctn), 'null'::jsonb) is distinct from (item->'unitsPerCtn') then changed := array_append(changed, '입수'); end if;
      if item ? 'ctnNetKg' and coalesce(to_jsonb(opt.ctn_net_kg), 'null'::jsonb) is distinct from (item->'ctnNetKg') then changed := array_append(changed, '순중량'); end if;
      if item ? 'ctnGrossKg' and coalesce(to_jsonb(opt.ctn_gross_kg), 'null'::jsonb) is distinct from (item->'ctnGrossKg') then changed := array_append(changed, '총중량'); end if;
      if item ? 'unitWeightG' and coalesce(to_jsonb(opt.unit_weight_g), 'null'::jsonb) is distinct from (item->'unitWeightG') then changed := array_append(changed, '개당 순중량'); end if;
      if item ? 'origin' and coalesce(opt.origin, '') is distinct from item->>'origin' then changed := array_append(changed, '원산지'); end if;
    end loop;
    if array_length(changed, 1) > 0 then
      raise exception 'accessory_changed_meanwhile: %', array_to_string(array(select distinct unnest(changed)), ', ');
    end if;
  end if;
  if p ? 'rename' then perform public.accessory_action(p->'rename' || jsonb_build_object('action', 'rename')); end if;
  if p ? 'option' then perform public.accessory_action(p->'option' || jsonb_build_object('action', 'edit_option')); end if;
  for item in select value from jsonb_array_elements(coalesce(p->'weights', '[]'::jsonb)) loop
    perform public.accessory_weights(item);
  end loop;
end $$;

create or replace function public.accessory_save_features()
returns text[] language sql immutable set search_path = pg_catalog, public as $$ select array['unit_weight_g']::text[] $$;
revoke all on function public.accessory_save_features() from public, anon, authenticated;
grant execute on function public.accessory_save_features() to service_role;

commit;
