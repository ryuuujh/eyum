-- PR #71. 제품 상세를 조합하기 직전과 라벨 결과 저장 트랜잭션에서 같은 원자료를 대조한다.
-- xmin은 행을 작성한 트랜잭션 번호다. 단일 DB 안의 변경 감지용으로만 사용한다.
-- 원료·영양·확인 상태의 별도 변경, 다른 제품에서의 연결/해제도 포함한다.
-- 원문·타 제품 식별자는 반환하지 않는다. 호출자가 읽을 수 있는 행만 사용한다.
create function public.label_source_revision(p_code text)
returns text language sql stable security invoker set search_path = '' as $$
  with target as (
    select id, xmin::text as rev from public.products where code = p_code and status <> 'archived'
  ), parts as (
    select component_id from public.product_components where product_id in (select id from target)
  ), ingredients as (
    select id, xmin::text as rev from public.component_ingredients where component_id in (select component_id from parts)
  )
  select md5(jsonb_build_array(
    t.id, t.rev,
    (select jsonb_agg(c.xmin::text order by c.id) from public.components c where c.id in (select component_id from parts)),
    (select jsonb_agg(l.xmin::text order by l.component_id, l.product_id) from public.product_components l where l.component_id in (select component_id from parts)),
    (select jsonb_agg(i.rev order by i.id) from ingredients i),
    (select jsonb_agg(n.xmin::text order by n.component_id) from public.component_nutrition n where n.component_id in (select component_id from parts)),
    (select jsonb_agg(s.xmin::text order by s.id) from public.field_status s where s.entity_id = t.id
      or s.entity_id in (select component_id from parts) or s.entity_id in (select id from ingredients)),
    (select e.xmin::text from public.product_export e where e.product_id = t.id),
    (select jsonb_agg(b.xmin::text order by b.id) from public.product_packaging_parts b where b.product_id = t.id),
    (select jsonb_agg(a.xmin::text order by a.id) from public.product_label_texts a where a.product_id = t.id)
  )::text) from target t;
$$;
revoke all on function public.label_source_revision(text) from public;
grant execute on function public.label_source_revision(text) to service_role, authenticated, anon;

-- 기존 label_work_save / label_work_update_final의 팀원·revision 검사와 같은 트랜잭션.
-- 제품 편집과 확인은 제품 행, 공유 구성품 편집은 구성품 행을 먼저 잠근다.
-- 다른 작업이 진행 중이면 기다렸다가 옛 자료로 덮지 않고 화면에 재검토를 요청한다.
create function public.guard_label_source()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  snapshot jsonb;
  pid uuid;
  actual text;
begin
  snapshot := (new.saved #>> '{current,draft,source_signature}')::jsonb;
  select p.id into pid from public.products p
    where p.code = new.product_code and p.status <> 'archived' for share nowait;
  if pid is null or snapshot->>'item_id' is distinct from pid::text
     or snapshot->>'code' is distinct from new.product_code
     or snapshot->>'label_source_revision' is null then
    raise exception 'label_source_changed';
  end if;
  perform c.id from public.components c join public.product_components l on c.id = l.component_id
    where l.product_id = pid order by c.id for update of c nowait;
  -- 다른 제품에서 같은 원료의 확인 상태만 바꾸거나 연결을 해제하는 경우도 보호한다.
  perform p.id from public.products p join public.product_components l on p.id = l.product_id
    where l.component_id in (select component_id from public.product_components where product_id = pid)
    order by p.id for share of p, l nowait;
  actual := public.label_source_revision(new.product_code);
  if actual is distinct from snapshot->>'label_source_revision' then
    raise exception 'label_source_changed';
  end if;
  return new;
exception when lock_not_available or invalid_text_representation then
  raise exception 'label_source_changed';
end;
$$;
revoke all on function public.guard_label_source() from public, anon, authenticated;

create trigger guard_label_source before insert or update of saved, state on public.label_works
  for each row when (new.state = 'final') execute function public.guard_label_source();

-- 제품 저장은 연결을 먼저 교체한 뒤 원료를 다시 쓴다. 중간값 대신 커밋 시점의 조합을 검사한다.
-- 두 제품의 동시 연결도 같은 구성품에서 직렬화한다. 기존 저장 경로의 재조회·충돌 처리를 사용한다.
create function public.guard_shared_percentage()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.components where id = new.component_id for no key update;
  if exists (select 1 from public.product_components where component_id = new.component_id offset 1)
     and exists (select 1 from public.component_ingredients where component_id = new.component_id and pct_basis = '완제품 기준') then
    raise exception 'stale_product_edit';
  end if;
  return null;
end;
$$;
revoke all on function public.guard_shared_percentage() from public, anon, authenticated;
create constraint trigger guard_shared_link after insert or update of product_id, component_id on public.product_components
  deferrable initially deferred for each row execute function public.guard_shared_percentage();
create constraint trigger guard_shared_percentage after insert or update of component_id, pct_basis on public.component_ingredients
  deferrable initially deferred for each row when (new.pct_basis = '완제품 기준') execute function public.guard_shared_percentage();
