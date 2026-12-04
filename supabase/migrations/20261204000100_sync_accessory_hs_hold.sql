-- 부속물품 옵션의 HS 보류는 6자리와 10자리에 함께 적용한다.
create function public.sync_accessory_hsk_hold()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  insert into public.field_status (entity_type, entity_id, field_key, status, note, updated_by)
    values (new.entity_type, new.entity_id, 'hsk10', 'on_hold', new.note, new.updated_by)
    on conflict (entity_type, entity_id, field_key) do update
    set status = excluded.status, note = excluded.note, updated_by = excluded.updated_by,
        wait_reason = null, wait_who = null, requested_at = null, source_doc_id = null;
  return new;
end;
$$;

create trigger sync_accessory_hsk_hold
after insert or update of status on public.field_status
for each row when (new.entity_type = 'accessory_option' and new.field_key = 'hs6' and new.status = 'on_hold')
execute function public.sync_accessory_hsk_hold();

-- 기존 보류 옵션에도 같은 규칙을 적용한다. 코드 값과 확정 이력은 보존한다.
update public.field_status
set status = 'on_hold'
where entity_type = 'accessory_option' and field_key = 'hs6' and status = 'on_hold';
