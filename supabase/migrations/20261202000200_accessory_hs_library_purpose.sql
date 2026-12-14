-- 혜윰 확정 목록: 용도별로 따로 남기기 (Claude, 12/2 PR #12 리뷰 3번)
-- 20261201000100을 이미 적용한 DB에도 그대로 적용되도록 새 파일로 둔다. 여러 번 돌려도 같은 결과.
--   1) 한 줄 기준 (이름 · 재질) → (이름 · 재질 · 용도 · 옵션): 같은 컵을 식기용 · 포장용으로 각각 확정해도 둘 다 남는다.
--      서류로 넣은 줄은 이름 · 재질 · 용도마다 하나, 화면 확정 줄은 옵션마다 하나.
--   2) 옵션을 지우면 그 옵션이 쌓은 줄도 같이 지운다 (예전: 연결만 끊겨 서류 줄과 겹칠 수 있었음).
--   3) 검색은 이름 · 재질 · 용도 묶음마다 가장 최근에 확정한 줄 하나만 보여 준다 (정정한 코드가 예전 코드를 대신함).
--   4) 보류 · 정정은 그 옵션 줄만 바꾼다. 같은 묶음에 다른 옵션 · 서류 줄이 있으면 그 줄이 다시 보인다.
begin;

alter table public.accessory_hs_library drop constraint if exists accessory_hs_library_one_line;
alter table public.accessory_hs_library add constraint accessory_hs_library_one_line
  unique nulls not distinct (item_name, material, purpose, option_id);
alter table public.accessory_hs_library drop constraint if exists accessory_hs_library_option_id_fkey;
alter table public.accessory_hs_library add constraint accessory_hs_library_option_id_fkey
  foreign key (option_id) references public.accessory_options(id) on delete cascade;

-- 용도 묶음 (화면 hs_reasons.ts use_class · 엔진 hs_engine_cli.py use_class와 같은 규칙)
-- "식기용"과 "식기용 (매장·집에서 씀)" · "식탁용품"을 같은 용도로 본다 (PR #12 리뷰 3번)
create or replace function public.accessory_use_class(p text)
returns text language sql immutable set search_path = pg_catalog, public as $$
  select case
    when nullif(btrim(coalesce(p,'')),'') is null then null
    when p ~ '식기|식탁|매장|다시\s*쓰|머그' then '식기용'
    when p ~ '포장|운반|테이크아웃|담아' then '포장용'
    when p ~ '봉인|가장자리' then '봉인용'
    when p ~ '표시|점착' then '표시용'
    else public.normalize_hs_search(p) end;
$$;

-- 짧은 이름 · 다른 이름 · 품목 종류로 혜윰 확정 목록을 찾는다.
-- 재질을 알려 줬는데 목록 줄의 재질이 다르면 점수를 낮춰 아래로 보낸다 (지우지는 않음: 사람이 비교할 수 있게).
-- 코드표가 바뀌어 지금 판에 없는 코드는 내보내지 않는다.
create or replace function public.accessory_library_hits(p_name text, p_material text)
returns jsonb language sql stable set search_path = pg_catalog, public as $$
  with q as (
    select public.normalize_hs_search(p_name) as n, public.normalize_hs_search(coalesce(p_material,'')) as m
  ), active as (
    select l.* from public.accessory_hs_library l
    where exists (select 1 from public.hsk_codes h join public.hs_data_versions v on v.id = h.version_id and v.is_active
                  -- PR #12 리뷰 4: 6자리만 확정한 줄은 10자리만 있는 코드표에서도 앞 6자리로 찾는다
                  where h.code = coalesce(l.hsk10, l.hs6) or (l.hsk10 is null and left(h.code, 6) = l.hs6))
  ), latest as (
    -- 같은 이름 · 재질 · 용도 묶음에서는 가장 최근에 확정한 줄만 (정정한 코드가 예전 코드를 대신함)
    select distinct on (public.normalize_hs_search(a.item_name), public.normalize_hs_search(coalesce(a.material,'')),
                        coalesce(public.accessory_use_class(a.purpose),'')) a.*
    from active a
    order by public.normalize_hs_search(a.item_name), public.normalize_hs_search(coalesce(a.material,'')),
             coalesce(public.accessory_use_class(a.purpose),''), a.confirmed_on desc nulls last, a.updated_at desc, a.id
  ), lib as (
    select l.*, (select array_agg(public.normalize_hs_search(x)) from unnest(array[l.item_name, coalesce(l.kind,'')] || l.aliases) x
                 where public.normalize_hs_search(x) <> '') as names
    from latest l
  ), scored as (
    select l.*,
      case when q.n = any(l.names) then 300
           when exists (select 1 from unnest(l.names) x where length(x) >= 2 and (q.n like '%' || x || '%' or x like '%' || q.n || '%')) then 260
      end as base,
      (q.m <> '' and nullif(public.normalize_hs_search(coalesce(l.material,'')),'') is not null
        and public.normalize_hs_search(l.material) <> q.m) as other_material
    from lib l cross join q
    where q.n <> ''
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'hs6', s.hs6, 'hsk10', s.hsk10, 'label', s.item_name, 'source', 'hyeyum_library',
      'score', s.base - case when s.other_material then 120 else 0 end, 'term', p_name, 'cases', '[]'::jsonb,
      'library', jsonb_build_object('kind', s.kind, 'item_name', s.item_name, 'material', s.material, 'purpose', s.purpose,
        'size', s.size, 'source', s.source, 'confirmed_by', s.confirmed_by, 'confirmed_on', s.confirmed_on,
        'other_material', s.other_material))
    order by s.base - case when s.other_material then 120 else 0 end desc, s.confirmed_on desc nulls last), '[]'::jsonb)
  from scored s where s.base is not null;
$$;

-- 화면에서 확정하면 혜윰 확정 목록에도 한 줄 쌓는다 (같은 이름 · 재질이면 코드 · 확인한 사람 · 날짜를 새 값으로 바꿈)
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

revoke all on function public.accessory_use_class(text), public.accessory_library_hits(text,text),
  public.accessory_register_hs(uuid,uuid,jsonb,text[]) from public, anon, authenticated, service_role;

commit;
