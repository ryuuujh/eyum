-- 로컬 전용. 계정·기존 라벨은 건드리지 않고 동일한 저장 트리거를 임시 표에서 실행한다.
-- 두 연결로 검사할 때는 한 쪽이 해당 products 또는 components 행을 for update로 잠근 상태에서
-- 다른 쪽의 label_work_save / label_work_update_final이 label_source_changed로 거절되는지 확인한다.
begin;
create temp table test_label_works (product_code text, state text, saved jsonb) on commit drop;
create trigger guard_label_source before insert or update of saved, state on test_label_works
  for each row when (new.state = 'final') execute function public.guard_label_source();

do $$
declare
  pid uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid();
  cid uuid := gen_random_uuid();
  code_a text := 'test-' || pid::text;
  snapshot jsonb;
  payload jsonb;
begin
  insert into public.products(id, code, name_ko) values
    (pid, code_a, '가상 제품 가'), (other_id, 'test-' || other_id::text, '가상 제품 나');
  insert into public.components(id, name) values (cid, '시험 구성품');
  insert into public.product_components(product_id, component_id, amount, unit) values (pid, cid, 100, 'g');
  insert into public.component_ingredients(component_id, seq, name, labeled_pct, pct_basis)
    values (cid, 1, '시험 원료', 50, '완제품 기준');
  set constraints guard_shared_link, guard_shared_percentage immediate;
  snapshot := jsonb_build_object('item_id', pid, 'code', code_a, 'label_source_revision', public.label_source_revision(code_a));
  payload := jsonb_build_object('current', jsonb_build_object('draft', jsonb_build_object('source_signature', snapshot::text)));
  insert into test_label_works values (code_a, 'temp', '{}'), (code_a, 'final', payload);
  update test_label_works set saved = payload where state = 'final';
  begin
    insert into test_label_works values (code_a, 'final', '{}');
    raise exception '버전 없는 최종 저장 허용';
  exception when raise_exception then
    if sqlerrm <> 'label_source_changed' then raise; end if;
  end;
  -- 제품 본체의 수정 시각이 그대로여도 원료 확인 상태가 추가되면 이전 버전은 사용할 수 없다.
  insert into public.field_status(entity_type, entity_id, field_key, status)
    select 'ingredient', id, 'allergens', 'confirmed' from public.component_ingredients where component_id = cid;
  begin
    update test_label_works set saved = payload where state = 'final';
    raise exception '오래된 원자료로 결과 수정 허용';
  exception when raise_exception then
    if sqlerrm <> 'label_source_changed' then raise; end if;
  end;
  update test_label_works set saved = payload where state = 'temp';
  begin
    insert into public.product_components(product_id, component_id, amount, unit) values (other_id, cid, 30, 'g');
    raise exception '완제품 표시 함량이 있는 구성품을 추가 연결함';
  exception when raise_exception then
    if sqlerrm <> 'stale_product_edit' then raise; end if;
  end;
  update public.component_ingredients set pct_basis = '구성품 기준' where component_id = cid;
  insert into public.product_components(product_id, component_id, amount, unit) values (other_id, cid, 30, 'g');
  begin
    update public.component_ingredients set pct_basis = '완제품 기준' where component_id = cid;
    raise exception '공유 구성품에 완제품 표시 함량 저장 허용';
  exception when raise_exception then
    if sqlerrm <> 'stale_product_edit' then raise; end if;
  end;
end;
$$;
rollback;
