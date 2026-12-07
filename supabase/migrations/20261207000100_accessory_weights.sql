-- 12/7 채채: 부속물품 옵션의 CTN 입수 · 순중량 · 총중량(PL의 N.W · G.W). HS를 고른 뒤 상세에서 입력한다.
-- 값을 넣으면 확인됨(사람이 입력), 비우면 미입력으로 돌려 서류 탭이 usable로 받아간다.
begin;
create or replace function public.accessory_weights(p jsonb)
returns void language plpgsql set search_path = pg_catalog, public as $$
declare
  opt uuid := (p->>'optionId')::uuid;
  units integer := nullif(p->>'unitsPerCtn','')::integer;
  net numeric := nullif(p->>'ctnNetKg','')::numeric;
  gross numeric := nullif(p->>'ctnGrossKg','')::numeric;
  k text;
  v numeric;
begin
  if units is not null and units <= 0 then raise exception '입수는 1 이상으로 입력해 주세요.'; end if;
  if (net is not null and net < 0) or (gross is not null and gross < 0) then raise exception '중량은 0 이상으로 입력해 주세요.'; end if;
  if net is not null and gross is not null and gross < net then raise exception '총중량은 순중량보다 작을 수 없어요.'; end if;
  update public.accessory_options set units_per_ctn=units, ctn_net_kg=net, ctn_gross_kg=gross
    where id=opt and archived_at is null;
  if not found then raise exception '부속물품 옵션을 찾을 수 없어요.'; end if;
  foreach k in array array['units_per_ctn','ctn_net_kg','ctn_gross_kg'] loop
    v := case k when 'units_per_ctn' then units when 'ctn_net_kg' then net else gross end;
    if v is null then
      delete from public.field_status where entity_type='accessory_option' and entity_id=opt and field_key=k;
    else
      insert into public.field_status(entity_type,entity_id,field_key,status,updated_at)
        values('accessory_option',opt,k,'confirmed',now())
        on conflict(entity_type,entity_id,field_key) do update set status='confirmed',wait_reason=null,note=null,updated_at=now();
    end if;
  end loop;
end $$;
commit;
