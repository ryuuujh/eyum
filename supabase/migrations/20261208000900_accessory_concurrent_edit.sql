-- 12/8 PR #42 3차 리뷰: 부속물품을 두 명이 함께 편집할 때 앞사람 값이 사라지는 두 경우를 막는다.
-- 1) 옛 HS 찾기 화면에서 확정: 화면을 열 때의 재질(종이)을 옵션에 다시 써서, 그사이 다른 담당자가 고친 재질(금속)이 되돌아갔다.
--    → accessory_register_hs가 화면을 열 때 값(p.expect.material · purpose)과 지금 옵션 값이 같을 때만 확정한다. 다르면 'accessory_changed_meanwhile'.
-- 2) 상세 수정 중 다른 담당자가 옵션을 추가: 옵션 수정(edit_option)은 옵션 이름 · 관리 코드 · 형태 · 규격도 함께 쓰는데 이 칸들은 확인하지 않아,
--    방금 붙인 옵션 이름이 지워질 수 있었다. → accessory_save_info가 옵션 수(optionCount)와 함께 쓰는 칸(optionName · code · shape · size)도 확인한다.
-- 권한은 바꾸지 않는다 (create or replace). 확인: tests/verify_accessory_concurrent_edit.sql
begin;

create or replace function public.accessory_register_hs(p_item uuid, p_option uuid, p jsonb, p_extra text[])
returns void language plpgsql set search_path=pg_catalog,public as $$
declare
  version_id uuid;
  results jsonb;
  review_id uuid;
begin
  if nullif(p->>'hs6','') is null then
    insert into public.field_status(entity_type,entity_id,field_key,status,note,updated_at)
      values('accessory_option',p_option,'hs6','on_hold','HS 보류',now())
      on conflict(entity_type,entity_id,field_key) do update set status='on_hold',note='HS 보류',updated_at=now();
    -- 보류로 바꾸면 이 옵션이 화면에서 쌓은 확정 줄도 지운다 (확정이 아닌 코드를 계속 추천하지 않게)
    -- 이 옵션 줄만 지운다. 같은 이름 · 재질 · 용도를 다른 옵션이나 서류로 확정한 줄이 있으면 그 줄이 다시 보인다
    delete from public.accessory_hs_library where option_id = p_option;
    return;
  end if;
  -- 12/8 3차 리뷰: HS 찾기 화면을 연 뒤 다른 담당자가 재질 · 용도를 바꿨으면 확정하지 않는다 (옛 화면의 재질로 되돌아가지 않게).
  -- p.expect = { material, purpose } = 화면을 열 때 값. 옵션 행은 accessory_flow 'hs'가 이미 잠갔다. expect가 없는 호출(새 등록)은 그대로
  if p ? 'expect' then
    perform 1 from public.accessory_options o where o.id = p_option
      and coalesce(o.material,'') = coalesce(p->'expect'->>'material','')
      and coalesce(o.intended_use,'') = coalesce(p->'expect'->>'purpose','');
    if not found then raise exception 'accessory_changed_meanwhile: 재질 · 용도'; end if;
  end if;
  select id into strict version_id from public.hs_data_versions where is_active for share;
  select public.accessory_hs_candidates(a.item_name, coalesce(nullif(p->>'material',''),o.material),
      coalesce(nullif(p->>'purpose',''),o.intended_use), coalesce(nullif(p->>'shape',''),o.attributes->>'shape'), p_extra)
    into results from public.accessory_options o join public.accessories a on a.id=o.accessory_id where o.id=p_option;
  -- 12/1: 규칙 엔진 · 관세청 사례 후보는 DB 검색 결과에 없으므로, 지금 코드표에 있는 공식 코드면 받는다
  if not exists (select 1 from jsonb_array_elements(results) c
    where c->>'hs6'=p->>'hs6' and (nullif(p->>'hsk10','') is null or c->>'hsk10'=p->>'hsk10'))
    and not public.is_official_hs_candidate(version_id, p->>'hs6', nullif(p->>'hsk10','')) then
    raise exception 'Select a candidate from the current search';
  end if;
  update public.accessory_options set material=coalesce(nullif(btrim(p->>'material'),''),material),
    intended_use=coalesce(nullif(btrim(p->>'purpose'),''),intended_use) where id=p_option;
  insert into public.hs_classifications(item_type,item_id,hs_data_version_id,candidates,input_snapshot)
    values('accessory',p_option,version_id,results,
      jsonb_build_object('option',public.accessory_option_review_input(p_option),'query',p->>'name','extra',to_jsonb(p_extra)))
    returning id into review_id;
  perform public.confirm_hs_classification(review_id,p->>'hs6',nullif(p->>'hsk10',''),p->>'by',p->>'why');

  -- 정정: 이 옵션이 예전에 쌓은 줄(이름 · 재질 · 용도가 바뀌었어도)만 지우고 새 코드로 한 줄 남긴다.
  -- 다른 옵션이 확정한 줄(예: 같은 컵의 포장용)은 건드리지 않는다 (PR #12 리뷰 3번)
  delete from public.accessory_hs_library where option_id = p_option;
  insert into public.accessory_hs_library(kind,item_name,material,purpose,size,hs6,hsk10,source,confirmed_by,confirmed_on,note,option_id)
    select nullif(btrim(p->>'kind'),''), a.item_name, o.material, o.intended_use, o.attributes->>'size',
      p->>'hs6', nullif(p->>'hsk10',''), '화면 확정', nullif(btrim(p->>'by'),''), current_date, nullif(btrim(p->>'why'),''), o.id
    from public.accessory_options o join public.accessories a on a.id=o.accessory_id where o.id=p_option;
end;
$$;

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

commit;
