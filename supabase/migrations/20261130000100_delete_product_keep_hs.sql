-- 제품 삭제 다시 정의 (11/30 리뷰 반영).
-- 앱 사용자(anon · authenticated)는 hs_classifications 권한이 없어서, 그 표를 지우던 이전 delete_product는
-- 앱과 같은 권한에서 "permission denied for table hs_classifications"로 실패하고 제품이 남았다.
-- 부속물품 삭제와 같은 원칙으로 HS 검토 기록은 지우지 않고 남긴다 (확정 이력 보존).
-- product_export가 지워지면 hs_classification_id 연결만 끊기고(on delete set null), 기록 줄은 그대로 남는다.
create or replace function public.delete_product(p_code text)
returns void language plpgsql set search_path=pg_catalog,public as $$
declare
  target uuid;
  own uuid[];
begin
  select id into target from public.products where code=p_code for update;
  if target is null then raise exception 'Product not found'; end if;
  -- 이 제품에만 쓰인 구성품은 같이 지우고, 다른 제품과 같이 쓰는 구성품은 남긴다
  select array_agg(pc.component_id) into own from public.product_components pc
    where pc.product_id=target and not exists (
      select 1 from public.product_components other where other.component_id=pc.component_id and other.product_id<>target);
  delete from public.products where id=target;
  delete from public.components where id=any(coalesce(own,array[]::uuid[]));
end;
$$;
