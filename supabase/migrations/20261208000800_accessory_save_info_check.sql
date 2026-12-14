-- 12/8 PR #42 2차 리뷰: 두 사람이 입수 10을 동시에 20 · 30으로 저장하면 둘 다 성공해서 한쪽 수정이 사라졌다.
-- 서버가 화면을 열 때 값과 비교하는 것(actions.ts save_accessory_info)만으로는, 두 저장이 같은 순간에 DB를 읽으면 둘 다 통과한다.
-- 그래서 저장하는 함수 안에서 행을 잠그고(for update), 서버가 읽었던 값(p.expect)과 지금 DB 값이 같은지 확인한 뒤에만 저장한다.
-- 다르면 'accessory_changed_meanwhile' 오류로 아무것도 바꾸지 않는다(함수 호출 하나가 한 트랜잭션).
-- p.expect = { id, name?, nameEn?, description?, options: [{ optionId, material?, purpose?, unitsPerCtn?, ctnNetKg?, ctnGrossKg? }] }
--   서버가 이번에 쓰는 칸만 싣는다. 글은 앞뒤 공백 없이, 빈 값은 '' (목록 accessory_action 'list'와 같은 모양), 숫자는 숫자 또는 null.
begin;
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
    for item in select value from jsonb_array_elements(coalesce(ex->'options', '[]'::jsonb)) loop
      select * into opt from public.accessory_options
        where id = (item->>'optionId')::uuid and accessory_id = acc.id for update;
      if not found then changed := array_append(changed, '옵션'); continue; end if;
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

-- 권한은 20261208000600(service_role만) · supabase/local_only 그대로 둔다 (create or replace는 권한을 바꾸지 않음)
commit;
