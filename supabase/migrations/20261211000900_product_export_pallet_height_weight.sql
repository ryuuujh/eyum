-- 12/11 채채: 수출 · 물류 팔레트에 팔레트 자체의 높이 · 무게 추가 (CI · PL 연결용, 빈 팔레트 기준).
-- 저장 함수(save_product)는 새 제품일 때만 이 칸을 넣으므로, 고칠 때는 앱이 저장 직후 이 두 칸을 따로 고친다 (persist.ts)
alter table public.product_export
  add column if not exists pallet_h_cm numeric check (pallet_h_cm is null or pallet_h_cm > 0),
  add column if not exists pallet_kg numeric check (pallet_kg is null or pallet_kg > 0);
comment on column public.product_export.pallet_h_cm is '팔레트 자체 높이 cm (빈 팔레트)';
comment on column public.product_export.pallet_kg is '팔레트 자체 무게 kg (빈 팔레트)';
