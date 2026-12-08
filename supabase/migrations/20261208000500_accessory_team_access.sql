-- 12/8 부속물품을 팀 DB에서 쓰기 (제품과 같은 방식).
-- 화면 · 서류 통로는 서버가 서비스 키(service_role)로만 이 함수 · 보기를 부른다.
-- 로그인 확인(읽기: 팀원, 쓰기: app_metadata.product_writer 담당자)은 서버가 먼저 한다 (src/features/accessories/data.ts).
-- 공개 키(anon) · 로그인 키(authenticated)로는 직접 부를 수 없다.

-- 1) 함수: 표 권한은 계속 닫아 두고, 함수만 소유자 권한으로 실행
alter function public.accessory_action(jsonb) security definer;
alter function public.accessory_flow(jsonb) security definer;
alter function public.accessory_weights(jsonb) security definer;
alter function public.food_hs_action(jsonb) security definer;
alter function public.set_accessory_export_selected(uuid, boolean) security definer;

revoke all on function
  public.accessory_action(jsonb), public.accessory_flow(jsonb), public.accessory_weights(jsonb),
  public.food_hs_action(jsonb), public.set_accessory_export_selected(uuid, boolean)
from public, anon, authenticated;
grant execute on function
  public.accessory_action(jsonb), public.accessory_flow(jsonb), public.accessory_weights(jsonb),
  public.food_hs_action(jsonb), public.set_accessory_export_selected(uuid, boolean)
to service_role;

-- 2) 서류 통로(/api/accessories)가 읽는 보기: 서류에 필요한 칸 · 상태만
alter view public.accessory_document_options set (security_invoker = false);
create or replace view public.accessory_document_status with (security_barrier = true) as
select s.entity_type, s.entity_id, s.field_key, s.status, s.wait_reason, s.note
from public.field_status s
where (s.entity_type = 'accessory' and s.field_key in ('item_name', 'item_name_en') and exists (
  select 1 from public.accessory_document_options d where d.accessory_id = s.entity_id
)) or (s.entity_type = 'accessory_option' and s.field_key in (
  'option_name', 'management_code', 'hs6', 'hsk10', 'material', 'origin', 'unit_weight_g', 'units_per_ctn',
  'ctn_net_kg', 'ctn_gross_kg', 'ctn_l_cm', 'ctn_w_cm', 'ctn_h_cm', 'unit_price', 'currency'
) and exists (select 1 from public.accessory_document_options d where d.option_id = s.entity_id));

revoke all on public.accessory_document_options, public.accessory_document_status from public, anon, authenticated;
grant select on public.accessory_document_options, public.accessory_document_status to service_role;

-- 3) 부속물품 상태는 이제 위 함수로만 바뀐다 → 공개 · 로그인 키의 직접 쓰기 정책을 닫는다 (읽기 정책은 그대로)
drop policy if exists accessory_field_status_insert on public.field_status;
drop policy if exists accessory_field_status_update on public.field_status;
drop policy if exists accessory_field_status_delete on public.field_status;
revoke insert, update, delete, truncate on public.field_status from public, anon, authenticated;
