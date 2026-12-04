-- 로컬 DB에서만 실행(service_role bypassrls). 같은 구성품을 쓰는 두 제품이 같은 기준 시각으로 상태를 저장하면 뒤 저장이 stale_product_edit로 막히고, 최신 시각으로 다시 열면 저장된다.
\set ON_ERROR_STOP 0
set role service_role;
insert into products (id,code,name_ko) values ('a0000000-0000-4000-8000-000000000001','pa','A'),('a0000000-0000-4000-8000-000000000002','pb','B');
insert into components (id,name) values ('c0000000-0000-4000-8000-000000000001','공유 소스');
insert into product_components (product_id,component_id,amount,unit,quantity,sort_order) values
 ('a0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-000000000001',10,'g',1,1),
 ('a0000000-0000-4000-8000-000000000002','c0000000-0000-4000-8000-000000000001',10,'g',1,1);
-- 두 사람이 같은 시각(null=아직 상태 없음)을 기준으로 열었다
select 'A 저장(제조사 확인 중)' as step;
select public.save_product_at_revision(
  jsonb_build_object('product', (select to_jsonb(p) from products p where code='pa'),
   'statuses', jsonb_build_array(jsonb_build_object('entity_type','component','entity_id','c0000000-0000-4000-8000-000000000001','field_key','manufacturer_name','status','needs_check','wait_reason','asking_supplier'))),
  (select updated_at from products where code='pa'), '[]'::jsonb,
  '[{"entity_type":"component","entity_id":"c0000000-0000-4000-8000-000000000001","field_key":"manufacturer_name","updated_at":null}]'::jsonb) is not null as a_ok;
select 'B 저장(같은 기준 시각 null, 다른 답)' as step;
select public.save_product_at_revision(
  jsonb_build_object('product', (select to_jsonb(p) from products p where code='pb'),
   'statuses', jsonb_build_array(jsonb_build_object('entity_type','component','entity_id','c0000000-0000-4000-8000-000000000001','field_key','manufacturer_name','status','needs_check','wait_reason','undecided'))),
  (select updated_at from products where code='pb'), '[]'::jsonb,
  '[{"entity_type":"component","entity_id":"c0000000-0000-4000-8000-000000000001","field_key":"manufacturer_name","updated_at":null}]'::jsonb);
select wait_reason from field_status where field_key='manufacturer_name';
select 'B 다시 열어 최신 시각으로 저장' as step;
select public.save_product_at_revision(
  jsonb_build_object('product', (select to_jsonb(p) from products p where code='pb'),
   'statuses', jsonb_build_array(jsonb_build_object('entity_type','component','entity_id','c0000000-0000-4000-8000-000000000001','field_key','manufacturer_name','status','needs_check','wait_reason','undecided'))),
  (select updated_at from products where code='pb'), '[]'::jsonb,
  jsonb_build_array(jsonb_build_object('entity_type','component','entity_id','c0000000-0000-4000-8000-000000000001','field_key','manufacturer_name','updated_at',(select updated_at from field_status where field_key='manufacturer_name')))) is not null as b_ok;
select wait_reason from field_status where field_key='manufacturer_name';
