-- 12/9 채채 결정 (기업 이관 점검 · 백업 1 · 2): 제품을 실수로 지우거나 잘못 고쳤을 때 되돌릴 수 있게 한다 (Claude).
-- ① 휴지통: 삭제하면 바로 지우지 않고 status = 'archived' + trashed_at으로 숨긴다. 30일 안에 되살릴 수 있고,
--    30일이 지난 것은 다음 삭제 때 실제로 지운다(delete_product: 이 제품에만 쓰인 구성품도 같이).
--    'archived'는 목록 · 다른 탭 통로 · 수출 체크에서 이미 빠지는 상태라 다른 탭 코드는 바꾸지 않아도 된다.
-- ② 변경 기록: 저장할 때마다 바뀌기 전 제품 전체(화면이 읽는 모양 그대로 jsonb)를 누가 · 언제와 한 줄 남긴다.
--    제품마다 최근 50개만 둔다. 제품이 실제로 지워지면 기록도 같이 지운다.
-- 쓰기 · 읽기 모두 서버(service_role)만. 기록에는 단가 등 내부 값이 들어 있어 공개 키로는 읽지 않는다.

alter table public.products
  add column if not exists trashed_at timestamptz,
  add column if not exists trashed_by text,
  add column if not exists trashed_status text check (trashed_status in ('draft', 'active'));

create or replace function public.purge_trashed_products(p_days integer default 30)
returns integer language plpgsql set search_path = pg_catalog, public as $$
declare
  r record;
  n integer := 0;
begin
  for r in select code from public.products
    where status = 'archived' and trashed_at is not null and trashed_at < now() - make_interval(days => p_days)
  loop
    perform public.delete_product(r.code);
    n := n + 1;
  end loop;
  return n;
end;
$$;

create or replace function public.trash_product(p_code text, p_by text default null)
returns void language plpgsql set search_path = pg_catalog, public as $$
begin
  update public.products
    set trashed_status = case when status = 'active' then 'active' else 'draft' end,
        status = 'archived', trashed_at = now(), trashed_by = p_by, export_selected = false
    where code = p_code and status <> 'archived';
  if not found then raise exception 'Product not found'; end if;
  perform public.purge_trashed_products();
end;
$$;

create or replace function public.restore_product(p_code text)
returns void language plpgsql set search_path = pg_catalog, public as $$
begin
  update public.products
    set status = coalesce(trashed_status, 'draft'), trashed_at = null, trashed_by = null, trashed_status = null
    -- 12/9 PR #46 5차: 30일 지난 것은 정리 전이라도 되살리지 않는다 (휴지통 목록과 같은 기준)
    where code = p_code and status = 'archived' and trashed_at is not null and trashed_at > now() - interval '30 days';
  if not found then raise exception 'Product not in trash'; end if;
end;
$$;

create table if not exists public.product_history (
  id           uuid primary key default gen_random_uuid(),
  product_id   uuid not null references public.products(id) on delete cascade,
  product_code text not null,
  snapshot     jsonb not null,          -- 바뀌기 전 제품 전체 (ProductDetail: 제품 · 구성품 · 원재료 · 영양 · 포장 · 라벨 문구 · 수출 · 칸 상태)
  change_kind  text not null default 'save' check (change_kind in ('save', 'restore')),
  changed_by   text,                    -- 로그인 이메일 (로컬 DB는 비어 있을 수 있음)
  created_at   timestamptz not null default now(),
  -- 12/9 PR #46 7차: 저장이 끝나기 전 기록. 최근 50개 정리에서 세지 않는다 (동시에 저장하다 실패한 쪽 기록 때문에 정상 기록이 한 건 더 지워지던 것)
  pending      boolean not null default true
);
-- 12/9 PR #46 8차: 6차 SQL로 이미 표를 만든 DB는 위 create table if not exists가 건너뛰어 pending 칸이 없다 (이력 확정이 42703으로 실패).
-- 칸이 없을 때만 더한다. 이미 있던 기록은 끝난 기록(false)으로 두고, 새 기록 기본값만 대기(true)로 둔다
alter table public.product_history add column if not exists pending boolean not null default false;
alter table public.product_history alter column pending set default true;
create index if not exists product_history_product on public.product_history (product_id, created_at desc);
alter table public.product_history enable row level security;

-- 12/9 PR #46 6차: 기록은 저장 전에 남기되 오래된 기록 정리는 저장이 성공한 뒤에만 한다 (실패한 저장이 정상 기록을 밀어내지 않게).
-- 저장이 실패하면 방금 남긴 기록을 지운다 (settle_product_history p_saved = false)
create or replace function public.record_product_history(p_product_id uuid, p_code text, p_snapshot jsonb, p_kind text default 'save', p_by text default null)
returns uuid language plpgsql set search_path = pg_catalog, public as $$
declare
  new_id uuid;
begin
  insert into public.product_history (product_id, product_code, snapshot, change_kind, changed_by)
    values (p_product_id, p_code, p_snapshot, coalesce(p_kind, 'save'), p_by) returning id into new_id;
  return new_id;
end;
$$;

create or replace function public.settle_product_history(p_product_id uuid, p_id uuid, p_saved boolean)
returns void language plpgsql set search_path = pg_catalog, public as $$
begin
  if p_saved then
    update public.product_history set pending = false where id = p_id and product_id = p_product_id;
    -- 끝난 기록만 세어 50개를 남긴다. 하루 넘게 끝나지 않은 기록(저장 도중 서버가 멈춘 것)도 같이 치운다
    delete from public.product_history h where h.product_id = p_product_id and (
      h.id in (select id from public.product_history where product_id = p_product_id and not pending order by created_at desc, id offset 50)
      or (h.pending and h.created_at < now() - interval '1 day'));
  else
    delete from public.product_history where id = p_id and product_id = p_product_id;
  end if;
end;
$$;

revoke all on public.product_history from public, anon, authenticated;
grant select, insert, update, delete on public.product_history to service_role;
revoke execute on function public.purge_trashed_products(integer), public.trash_product(text, text), public.restore_product(text),
  public.record_product_history(uuid, text, jsonb, text, text), public.settle_product_history(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.purge_trashed_products(integer), public.trash_product(text, text), public.restore_product(text),
  public.record_product_history(uuid, text, jsonb, text, text), public.settle_product_history(uuid, uuid, boolean) to service_role;
