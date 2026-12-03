-- Match the server-side product editor gate at the database boundary.
revoke insert, update, delete, truncate on
  public.products, public.product_local_names, public.components, public.product_components,
  public.component_ingredients, public.component_nutrition, public.product_packaging_parts,
  public.product_label_texts, public.product_export
from public, anon, authenticated;

grant select, insert, update, delete on
  public.products, public.product_local_names, public.components, public.product_components,
  public.component_ingredients, public.component_nutrition, public.product_packaging_parts,
  public.product_label_texts, public.product_export, public.field_status
to service_role;

revoke execute on function public.save_product(jsonb), public.delete_product(text)
from public, anon, authenticated;
grant execute on function public.save_product(jsonb), public.delete_product(text) to service_role;

-- Accessory status writes still follow their existing table grants.
alter table public.field_status enable row level security;
create policy field_status_read on public.field_status for select using (true);
create policy accessory_field_status_insert on public.field_status for insert
  with check (entity_type in ('accessory', 'accessory_option'));
create policy accessory_field_status_update on public.field_status for update
  using (entity_type in ('accessory', 'accessory_option'))
  with check (entity_type in ('accessory', 'accessory_option'));
create policy accessory_field_status_delete on public.field_status for delete
  using (entity_type in ('accessory', 'accessory_option'));
