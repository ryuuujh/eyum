-- 12/12 채채: CI/PL 탭이 부속물품 영문 품명 · 원산지를 '미입력'으로 보던 문제.
-- 원인: CI/PL은 확인됨(usable) 값만 쓰는데, 영문 이름 · 원산지는 저장해도 field_status가 남지 않아 '확인 필요'로 넘어갔다.
-- 1) 영문 이름 · 원산지가 바뀌면(어느 화면에서든) 사람이 넣은 값이므로 확인됨, 비우면 상태 줄을 지운다 (입수 · 중량과 같은 규칙)
-- 2) 상세 저장(accessory_save_info → accessory_weights)에서 옵션별 원산지도 저장한다. 함께 편집 확인(expect)에 원산지 추가
-- 3) 이미 저장된 영문 이름 · 원산지는 상태 줄이 없을 때만 확인됨으로 채운다 (있는 상태는 그대로)
-- 권한은 바꾸지 않는다 (create or replace, security definer 유지). 확인: tests/verify_accessory_name_en_origin.sql
begin;

create or replace function public.accessory_doc_text_status()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  kind text := case when tg_table_name = 'accessories' then 'accessory' else 'accessory_option' end;
  k text := case when tg_table_name = 'accessories' then 'item_name_en' else 'origin' end;
  v text := nullif(btrim(to_jsonb(new)->>k), '');
begin
  -- 같은 값으로 다시 저장(이름만 고친 저장 등)이면 지금 상태를 그대로 둔다
  if tg_op = 'UPDATE' and v is not distinct from nullif(btrim(to_jsonb(old)->>k), '') then
    return null;
  end if;
  if v is null then
    delete from public.field_status where entity_type = kind and entity_id = new.id and field_key = k;
  else
    insert into public.field_status(entity_type, entity_id, field_key, status, updated_at)
      values (kind, new.id, k, 'confirmed', now())
      on conflict (entity_type, entity_id, field_key) do update set status = 'confirmed', wait_reason = null, note = null, updated_at = now();
  end if;
  return null;
end $$;
revoke all on function public.accessory_doc_text_status() from public, anon, authenticated;

drop trigger if exists accessories_name_en_status on public.accessories;
create trigger accessories_name_en_status after insert or update of item_name_en on public.accessories
  for each row
  execute function public.accessory_doc_text_status();
drop trigger if exists accessory_options_origin_status on public.accessory_options;
create trigger accessory_options_origin_status after insert or update of origin on public.accessory_options
  for each row
  execute function public.accessory_doc_text_status();

create or replace function public.accessory_weights(p jsonb)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  opt uuid := (p->>'optionId')::uuid;
  units integer := nullif(p->>'unitsPerCtn','')::integer;
  net numeric := nullif(p->>'ctnNetKg','')::numeric;
  gross numeric := nullif(p->>'ctnGrossKg','')::numeric;
  k text;
  v numeric;
begin
  if units is not null and units <= 0 then raise exception '입수는 1 이상으로 입력해 주세요.'; end if;
  if (net is not null and net < 0) or (gross is not null and gross < 0) then raise exception '중량은 0 이상으로 입력해 주세요.'; end if;
  if net is not null and gross is not null and gross < net then raise exception '총중량은 순중량보다 작을 수 없어요.'; end if;
  update public.accessory_options set units_per_ctn=units, ctn_net_kg=net, ctn_gross_kg=gross,
    origin=case when p ? 'origin' then nullif(btrim(p->>'origin'),'') else origin end
    where id=opt and archived_at is null;
  if not found then raise exception '부속물품 옵션을 찾을 수 없어요.'; end if;
  foreach k in array array['units_per_ctn','ctn_net_kg','ctn_gross_kg'] loop
    v := case k when 'units_per_ctn' then units when 'ctn_net_kg' then net else gross end;
    if v is null then
      delete from public.field_status where entity_type='accessory_option' and entity_id=opt and field_key=k;
    else
      insert into public.field_status(entity_type,entity_id,field_key,status,updated_at)
        values('accessory_option',opt,k,'confirmed',now())
        on conflict(entity_type,entity_id,field_key) do update set status='confirmed',wait_reason=null,note=null,updated_at=now();
    end if;
  end loop;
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

-- 3) 이미 저장된 값: 상태 줄이 없을 때만 확인됨
insert into public.field_status(entity_type, entity_id, field_key, status, updated_at)
  select 'accessory', a.id, 'item_name_en', 'confirmed', now() from public.accessories a
  where nullif(btrim(a.item_name_en), '') is not null
on conflict (entity_type, entity_id, field_key) do nothing;
insert into public.field_status(entity_type, entity_id, field_key, status, updated_at)
  select 'accessory_option', o.id, 'origin', 'confirmed', now() from public.accessory_options o
  where nullif(btrim(o.origin), '') is not null
on conflict (entity_type, entity_id, field_key) do nothing;

commit;
