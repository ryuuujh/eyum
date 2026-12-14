-- 12/8 PR #42 통합 검토 4번: 옛 HS 찾기 화면의 확정 · 보류가 그사이 바뀐 내용을 덮지 않게 한다 (20261208000900의 accessory_register_hs를 넓힘).
-- A) 다른 담당자가 물품 이름만 바꿔 '재검토 필요'가 됐는데, 옛 화면이 바뀐 이름에 옛 HS를 확정했다.
-- B) 다른 담당자가 방금 HS를 확정했는데, 옛 화면의 '보류'가 그 확정을 덮었다.
-- → 화면을 열 때의 물품 이름 · 재질 · 용도 · HS · 검토 상태(p.expect)가 지금과 다르면 확정 · 보류 모두 'accessory_changed_meanwhile'.
-- 권한은 바꾸지 않는다 (create or replace). 확인: tests/verify_accessory_concurrent_edit.sql
begin;

create or replace function public.accessory_register_hs(p_item uuid, p_option uuid, p jsonb, p_extra text[])
returns void language plpgsql set search_path=pg_catalog,public as $$
declare
  version_id uuid;
  results jsonb;
  review_id uuid;
  ex jsonb;
  changed text[] := '{}';
  now_name text; now_material text; now_use text; now_hs6 text; now_hsk10 text; now_state text;
begin
  -- 화면을 열 때 값(p.expect)과 지금 값이 다르면 확정도 보류도 하지 않는다. 옵션 행은 accessory_flow 'hs'가 이미 잠갔다.
  -- 실린 칸만 본다: material · purpose(3차 리뷰) · name · hs6 · hsk10 · state(통합 검토 4번). state는 목록(accessory_action 'list')과 같은 계산.
  -- expect가 없는 호출(새 등록)은 그대로
  if p ? 'expect' then
    ex := p->'expect';
    select a.item_name, o.material, o.intended_use, o.hs6, o.hsk10,
        case when r.status='needs_review' then 'needs_review' else coalesce(fs.status, case when o.hs6 is null then 'missing' else 'confirmed' end) end
      into now_name, now_material, now_use, now_hs6, now_hsk10, now_state
      from public.accessory_options o join public.accessories a on a.id=o.accessory_id
      left join public.hs_classifications r on r.id=o.hs_classification_id
      left join public.field_status fs on fs.entity_type='accessory_option' and fs.entity_id=o.id and fs.field_key='hs6'
      where o.id=p_option;
    if ex ? 'name' and now_name is distinct from ex->>'name' then changed := array_append(changed, '물품 이름'); end if;
    if ex ? 'material' and coalesce(now_material,'') is distinct from coalesce(ex->>'material','') then changed := array_append(changed, '재질'); end if;
    if ex ? 'purpose' and coalesce(now_use,'') is distinct from coalesce(ex->>'purpose','') then changed := array_append(changed, '용도'); end if;
    if (ex ? 'hs6' and now_hs6 is distinct from (ex->>'hs6')) or (ex ? 'hsk10' and now_hsk10 is distinct from (ex->>'hsk10')) then changed := array_append(changed, 'HS'); end if;
    if ex ? 'state' and now_state is distinct from ex->>'state' then changed := array_append(changed, 'HS 검토 상태'); end if;
    if array_length(changed, 1) > 0 then raise exception 'accessory_changed_meanwhile: %', array_to_string(changed, ', '); end if;
  end if;
  if nullif(p->>'hs6','') is null then
    insert into public.field_status(entity_type,entity_id,field_key,status,note,updated_at)
      values('accessory_option',p_option,'hs6','on_hold','HS 보류',now())
      on conflict(entity_type,entity_id,field_key) do update set status='on_hold',note='HS 보류',updated_at=now();
    -- 보류로 바꾸면 이 옵션이 화면에서 쌓은 확정 줄도 지운다 (확정이 아닌 코드를 계속 추천하지 않게)
    -- 이 옵션 줄만 지운다. 같은 이름 · 재질 · 용도를 다른 옵션이나 서류로 확정한 줄이 있으면 그 줄이 다시 보인다
    delete from public.accessory_hs_library where option_id = p_option;
    return;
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

commit;
