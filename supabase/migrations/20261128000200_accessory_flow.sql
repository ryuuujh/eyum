-- 부속물품 새 흐름 + 삭제 (Claude, 11/28 캔버스 결정)
-- 1) 물품 이름만 받고 HS 후보부터 보여 준다 (저장 전 미리보기 → 고른 후보로 등록, 또는 HS 보류로 등록)
-- 2) 보관 대신 삭제: 물품 · 옵션을 지우면 그 옵션의 HS 검토 기록도 같이 지운다
-- 3) 제품 삭제: 다른 제품과 같이 쓰는 구성품은 남기고, 이 제품에만 쓰인 구성품은 같이 지운다
-- 팀 DB에는 권한을 열지 않는다(부속물품). 로컬 확인은 supabase/local_only/accessory_screen_permissions.sql.
begin;

-- 후보 + 화면에 보여 줄 근거(우리가 확정한 사례). 저장하지 않는다.
create function public.accessory_hs_candidates(p_name text, p_material text, p_purpose text, p_shape text, p_extra text[])
returns jsonb language sql stable set search_path=pg_catalog,public as $$
  select coalesce(jsonb_agg(to_jsonb(s) || jsonb_build_object('cases', coalesce((
      select jsonb_agg(distinct a.item_name) from public.accessory_options o join public.accessories a on a.id=o.accessory_id
      where o.hs6=s.hs6 and o.hs_classification_id is not null), '[]'))
    order by s.score desc, coalesce(s.hsk10,s.hs6) collate "C"), '[]')
  from public.search_hs_candidates('accessory', p_name, true, nullif(p_material,''), nullif(p_purpose,''), nullif(p_shape,''),
    coalesce(p_extra, array[]::text[])
      || array(select w from regexp_split_to_table(btrim(coalesce(p_name,'')),'\s+') w where w<>'')) s;
$$;

create function public.accessory_flow(p jsonb)
returns jsonb language plpgsql set search_path=pg_catalog,public as $$
declare
  operation text := p->>'action';
  parent_id uuid := nullif(p->>'id','')::uuid;
  option_id uuid := nullif(p->>'optionId','')::uuid;
  extra text[] := array(select jsonb_array_elements_text(coalesce(p->'extra','[]')));
  results jsonb;
  version_id uuid;
  review_id uuid;
  next_default uuid;
  removed uuid[];
begin
  if operation='preview' then
    return public.accessory_hs_candidates(p->>'name', p->>'material', p->>'purpose', p->>'shape', extra);
  end if;

  if operation='register' then
    if nullif(btrim(p->>'name'),'') is null then raise exception 'Name is required'; end if;
    insert into public.accessories(item_name,status) values (btrim(p->>'name'),'active') returning id into parent_id;
    update public.accessory_options set material=nullif(btrim(p->>'material'),''), intended_use=nullif(btrim(p->>'purpose'),''),
      attributes=jsonb_strip_nulls(jsonb_build_object('shape',nullif(btrim(p->>'shape'),''),'size',nullif(btrim(p->>'size'),'')))
      where accessory_id=parent_id and is_default returning id into option_id;
    perform public.accessory_register_hs(parent_id, option_id, p, extra);
    return jsonb_build_object('id',parent_id,'optionId',option_id);
  end if;

  if operation='add_option' then
    -- 옵션 추가 팝업: 처음 나눌 때는 지금 옵션 이름도 받는다. 재질 · 용도는 새 옵션에
    if nullif(btrim(p->>'optionName'),'') is null then raise exception 'Option name is required'; end if;
    perform 1 from public.accessories where id=parent_id for update;
    if nullif(btrim(p->>'defaultName'),'') is not null then
      update public.accessory_options set option_name=btrim(p->>'defaultName') where accessory_id=parent_id and is_default and option_name is null;
    end if;
    insert into public.accessory_options(accessory_id,option_name,material,intended_use)
      values(parent_id,btrim(p->>'optionName'),nullif(btrim(p->>'material'),''),nullif(btrim(p->>'purpose'),''))
      returning id into option_id;
    return jsonb_build_object('id',parent_id,'optionId',option_id);
  end if;

  if operation='hs' then
    -- 이미 있는 옵션에 HS 고르기 · 보류 (목록의 [HS 찾기])
    perform 1 from public.accessory_options where id=option_id and accessory_id=parent_id for update;
    if not found then raise exception 'Option not found'; end if;
    perform public.accessory_register_hs(parent_id, option_id, p, extra);
    return jsonb_build_object('id',parent_id,'optionId',option_id);
  end if;

  if operation='delete_item' then
    select array_agg(id) into removed from public.accessory_options where accessory_id=parent_id;
    delete from public.accessory_options where accessory_id=parent_id;
    delete from public.hs_classifications where item_type='accessory' and item_id=any(coalesce(removed,array[]::uuid[]));
    delete from public.accessories where id=parent_id;
    return jsonb_build_object('id',parent_id);
  end if;

  if operation='delete_option' then
    perform 1 from public.accessories where id=parent_id for update;
    if (select count(*) from public.accessory_options where accessory_id=parent_id) <= 1 then
      raise exception 'Delete the accessory to delete its last option';
    end if;
    select id into next_default from public.accessory_options where accessory_id=parent_id and id<>option_id
      order by archived_at nulls first, created_at, id limit 1;
    if (select is_default from public.accessory_options where id=option_id and accessory_id=parent_id) then
      delete from public.accessory_options where id=option_id;
      update public.accessory_options set is_default=true, archived_at=null where id=next_default;
    else
      delete from public.accessory_options where id=option_id and accessory_id=parent_id;
    end if;
    delete from public.hs_classifications where item_type='accessory' and item_id=option_id;
    -- 옵션이 하나만 남으면 이름 없는 기본 옵션으로 돌아간다 (목록에서 옵션 줄이 사라짐)
    if (select count(*) from public.accessory_options where accessory_id=parent_id)=1 then
      update public.accessory_options set option_name=null where accessory_id=parent_id;
    end if;
    return jsonb_build_object('id',parent_id);
  end if;

  raise exception 'Unknown action';
end;
$$;

-- 등록 · [HS 찾기]에서 고른 후보를 확정하거나 HS 보류로 둔다.
-- 고른 후보가 같은 조건으로 다시 찾은 후보 안에 있어야 확정된다 (화면에서 아무 코드나 넣지 못하게).
create function public.accessory_register_hs(p_item uuid, p_option uuid, p jsonb, p_extra text[])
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
    return;
  end if;
  select id into strict version_id from public.hs_data_versions where is_active for share;
  select public.accessory_hs_candidates(a.item_name, coalesce(nullif(p->>'material',''),o.material),
      coalesce(nullif(p->>'purpose',''),o.intended_use), coalesce(nullif(p->>'shape',''),o.attributes->>'shape'), p_extra)
    into results from public.accessory_options o join public.accessories a on a.id=o.accessory_id where o.id=p_option;
  if not exists (select 1 from jsonb_array_elements(results) c
    where c->>'hs6'=p->>'hs6' and (nullif(p->>'hsk10','') is null or c->>'hsk10'=p->>'hsk10')) then
    raise exception 'Select a candidate from the current search';
  end if;
  -- 고를 때 쓴 재질 · 용도는 옵션에 남긴다 (나중에 검토할 때 근거)
  update public.accessory_options set material=coalesce(nullif(btrim(p->>'material'),''),material),
    intended_use=coalesce(nullif(btrim(p->>'purpose'),''),intended_use) where id=p_option;
  insert into public.hs_classifications(item_type,item_id,hs_data_version_id,candidates,input_snapshot)
    values('accessory',p_option,version_id,results,
      jsonb_build_object('option',public.accessory_option_review_input(p_option),'query',p->>'name','extra',to_jsonb(p_extra)))
    returning id into review_id;
  perform public.confirm_hs_classification(review_id,p->>'hs6',nullif(p->>'hsk10',''),p->>'by',p->>'why');
end;
$$;

-- 제품 삭제. 이 제품에만 쓰인 구성품은 같이 지우고, 다른 제품과 같이 쓰는 구성품은 남긴다.
create function public.delete_product(p_code text)
returns void language plpgsql set search_path=pg_catalog,public as $$
declare
  target uuid;
  own uuid[];
begin
  select id into target from public.products where code=p_code for update;
  if target is null then raise exception 'Product not found'; end if;
  select array_agg(pc.component_id) into own from public.product_components pc
    where pc.product_id=target and not exists (
      select 1 from public.product_components other where other.component_id=pc.component_id and other.product_id<>target);
  delete from public.hs_classifications where item_type='food' and item_id=target;
  delete from public.products where id=target;
  delete from public.components where id=any(coalesce(own,array[]::uuid[]));
end;
$$;

revoke all on function public.accessory_hs_candidates(text,text,text,text,text[]), public.accessory_flow(jsonb),
  public.accessory_register_hs(uuid,uuid,jsonb,text[]) from public, anon, authenticated, service_role;

commit;
