-- 지금 "다시 확인 필요"인 HS 물품 목록 (Claude, 11/28)
-- 새 코드표를 적용한 뒤 화면이 "다시 확인할 HS" 물품 이름 · 지금 HS · 바로 가기 링크를 보여 주려고 쓴다.
-- hs_data_action('status')의 needsReview 개수와 같은 기준:
--   검토 이력이 있으면 그 검토가 needs_review, 직접 입력(이력 없음)이면 field_status의 hs6가 needs_check.
-- 읽기만 한다. 팀 DB에는 권한을 열지 않는다(로컬 확인은 supabase/local_only/hs_data_screen_permissions.sql).
begin;

create function public.hs_review_items()
returns table (item_type text, item_id uuid, item_label text, hs6 text, hsk10 text, link_id text)
language sql stable set search_path = pg_catalog, public as $$
  select i.item_type, i.item_id, i.item_label, i.hs6, i.hsk10,
      case i.item_type
        when 'food' then (select p.code from public.products p where p.id = i.item_id)
        else (select o.accessory_id::text from public.accessory_options o where o.id = i.item_id)
      end
    from public.hs_items_in_use() i
    where i.review_status = 'needs_review'
      or (i.hs_classification_id is null and exists (
        select 1 from public.field_status f
          where f.entity_type = case i.item_type when 'food' then 'product' else 'accessory_option' end
            and f.entity_id = i.item_id and f.field_key = 'hs6' and f.status = 'needs_check'))
    order by i.item_type desc, i.item_label
$$;

revoke all on function public.hs_review_items() from public, anon, authenticated, service_role;
commit;
