-- 보류로 전환하면 확인 필요 상태에서 쓰던 대기 정보는 종료한다.
create function public.clear_held_accessory_wait()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  new.wait_reason := null;
  new.wait_who := null;
  new.requested_at := null;
  return new;
end;
$$;

create trigger clear_held_accessory_wait
before insert or update of status on public.field_status
for each row when (new.entity_type = 'accessory_option' and new.field_key = 'hs6' and new.status = 'on_hold')
execute function public.clear_held_accessory_wait();

-- 보류된 옵션에는 현재 확정 기록이 없다. 이전 코드는 확인 이력에 남긴다.
create function public.detach_held_accessory_review()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  update public.accessory_options
  set hs_classification_id = null
  where id = new.entity_id and hs_classification_id is not null;
  return new;
end;
$$;

create trigger detach_held_accessory_review
after insert or update of status on public.field_status
for each row when (new.entity_type = 'accessory_option' and new.field_key = 'hs6' and new.status = 'on_hold')
execute function public.detach_held_accessory_review();

update public.accessory_options o
set hs_classification_id = null
where o.hs_classification_id is not null and exists (
  select 1 from public.field_status s
  where s.entity_type = 'accessory_option' and s.entity_id = o.id and s.field_key = 'hs6' and s.status = 'on_hold'
);
