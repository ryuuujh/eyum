-- 혜윰 확정 목록 (Claude, 12/1 채채 요청)
-- 혜윰이 실제로 쓰는 부속물품과 확정한 HS를 한 줄씩 쌓는다. 두 가지로 쌓인다.
--   1) 처음 한 번: 서류에서 확인한 코드를 scripts/hs_engine/hyeyum_items.csv로 정리해 넣기 (hyeyum_library.py import)
--   2) 그다음부터: 부속물품 HS 찾기 화면에서 [이 HS로 등록/확정]을 누를 때마다 자동으로 한 줄 추가
-- HS 찾기는 이 목록을 가장 먼저 본다. "키링"처럼 짧게 넣어도 이름 · 다른 이름 · 품목 종류가 맞으면 맨 위에 나온다.
begin;

create table public.accessory_hs_library (
  id uuid primary key default gen_random_uuid(),
  kind text,                                   -- 품목 종류 (혜윰 23종 중 하나, 예: 키링)
  item_name text not null check (btrim(item_name) <> ''),  -- 혜윰이 부르는 물품 이름
  aliases text[] not null default '{}',        -- 다른 이름 (예: 열쇠고리, Key Ring)
  material text,
  purpose text,
  size text,
  hs6 text not null check (hs6 ~ '^[0-9]{6}$'),
  hsk10 text check (hsk10 is null or (hsk10 ~ '^[0-9]{10}$' and left(hsk10,6) = hs6)),
  source text not null check (btrim(source) <> ''),  -- 어디서 온 코드인지 (서류 확인, 관세사 확인, 화면 확정 …)
  confirmed_by text,
  confirmed_on date,
  note text,
  option_id uuid references public.accessory_options(id) on delete set null,  -- 화면에서 확정해 쌓인 줄이면 그 옵션
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- 같은 이름 · 재질에는 지금 확정한 코드 한 줄만 둔다 (정정하면 코드가 바뀌고 예전 코드는 남지 않음, PR #12 리뷰 4번)
  constraint accessory_hs_library_one_line unique nulls not distinct (item_name, material)
);
revoke all on public.accessory_hs_library from public, anon, authenticated, service_role;

-- 짧은 이름 · 다른 이름 · 품목 종류로 혜윰 확정 목록을 찾는다.
-- 재질을 알려 줬는데 목록 줄의 재질이 다르면 점수를 낮춰 아래로 보낸다 (지우지는 않음: 사람이 비교할 수 있게).
-- 코드표가 바뀌어 지금 판에 없는 코드는 내보내지 않는다.
create function public.accessory_library_hits(p_name text, p_material text)
returns jsonb language sql stable set search_path = pg_catalog, public as $$
  with q as (
    select public.normalize_hs_search(p_name) as n, public.normalize_hs_search(coalesce(p_material,'')) as m
  ), lib as (
    select l.*, (select array_agg(public.normalize_hs_search(x)) from unnest(array[l.item_name, coalesce(l.kind,'')] || l.aliases) x
                 where public.normalize_hs_search(x) <> '') as names
    from public.accessory_hs_library l
    where exists (select 1 from public.hsk_codes h join public.hs_data_versions v on v.id = h.version_id and v.is_active
                  -- PR #12 리뷰 4: 6자리만 확정한 줄은 10자리만 있는 코드표에서도 앞 6자리로 찾는다
                  where h.code = coalesce(l.hsk10, l.hs6) or (l.hsk10 is null and left(h.code, 6) = l.hs6))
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

-- HS 후보 = 혜윰 확정 목록 먼저 + 기존 코드표 · 표준품명 검색 (11/28판과 같은 식)
create or replace function public.accessory_hs_candidates(p_name text, p_material text, p_purpose text, p_shape text, p_extra text[])
returns jsonb language sql stable set search_path=pg_catalog,public as $$
  select public.accessory_library_hits(p_name, p_material) || coalesce((select jsonb_agg(to_jsonb(s) || jsonb_build_object('cases', coalesce((
      select jsonb_agg(distinct a.item_name) from public.accessory_options o join public.accessories a on a.id=o.accessory_id
      where o.hs6=s.hs6 and o.hs_classification_id is not null), '[]'))
    order by s.score desc, coalesce(s.hsk10,s.hs6) collate "C")
  from public.search_hs_candidates('accessory', p_name, true, nullif(p_material,''), nullif(p_purpose,''), nullif(p_shape,''),
    coalesce(p_extra, array[]::text[])
      || array(select w from regexp_split_to_table(btrim(coalesce(p_name,'')),'\s+') w where w<>'')) s), '[]'::jsonb);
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
    delete from public.accessory_hs_library where option_id = p_option and source = '화면 확정';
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

  -- 정정: 이 옵션이 예전에 쌓은 줄(이름 · 재질이 바뀌었어도)을 지우고 새 코드로 한 줄만 남긴다
  delete from public.accessory_hs_library where option_id = p_option and source = '화면 확정';
  insert into public.accessory_hs_library(kind,item_name,material,purpose,size,hs6,hsk10,source,confirmed_by,confirmed_on,note,option_id)
    select nullif(btrim(p->>'kind'),''), a.item_name, o.material, o.intended_use, o.attributes->>'size',
      p->>'hs6', nullif(p->>'hsk10',''), '화면 확정', nullif(btrim(p->>'by'),''), current_date, nullif(btrim(p->>'why'),''), o.id
    from public.accessory_options o join public.accessories a on a.id=o.accessory_id where o.id=p_option
  on conflict on constraint accessory_hs_library_one_line do update
    set hs6=excluded.hs6, hsk10=excluded.hsk10, source=excluded.source, kind=coalesce(excluded.kind, public.accessory_hs_library.kind),
        purpose=excluded.purpose, size=excluded.size, confirmed_by=excluded.confirmed_by, confirmed_on=excluded.confirmed_on,
        option_id=excluded.option_id, note=excluded.note, updated_at=now();
end;
$$;

revoke all on function public.accessory_library_hits(text,text), public.accessory_hs_candidates(text,text,text,text,text[]),
  public.accessory_register_hs(uuid,uuid,jsonb,text[]) from public, anon, authenticated, service_role;

commit;
