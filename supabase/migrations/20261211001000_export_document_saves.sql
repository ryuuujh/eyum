-- CI/PL 탭 저장소: 임시 저장(작성한 계정 본인만)과 저장한 결과(혜윰 팀 공유) (초안, 2026-12-10).
-- 대시보드 저장 권한 공지(DB 담당 유정현, 2026-12-10)에 맞춘다:
--   - 임시 저장은 작성한 계정에서만 보이고, 본인만 불러와 이어서 작업한다 → export_document_drafts, 행 단위 접근 정책(RLS)으로 본인 행만.
--   - [저장]으로 저장한 결과는 혜윰 팀원 모두가 조회·불러오기·수정·삭제한다 → export_document_results, 팀원(is_eyum_member)이면 모두.
--     대표·직원 구분 없음(직급별 권한은 이관 때 혜윰 요청이 있으면 조정).
--   - 결과 삭제는 실제로 지우지 않고 삭제 표시만 한다(deleted_at, CoA·HOME과 같은 규칙). 화면 목록은 deleted_at is null만 보인다.
--     화면은 지우기 전에 "삭제하면 모든 팀원의 목록에서 사라집니다. 삭제할까요?"를 묻는다.
-- 소유자·사람·시각 열은 서버(트리거)가 정한다. 화면이 보낸 값은 쓰지 않는다(임시 저장의 owner_id는 로그인 사용자와 같을 때만 통과).
-- 저장 내용(payload)은 화면 형식(src/features/export_documents/types.ts Draft의 doc·snapshot 등)을 그대로 둔다. 국가 코드는 ISO 2글자 대문자.
-- 작업 중 화면 값(자동 저장)은 DB에 두지 않고 브라우저에 계정별로 둔다(storage.ts load_store, 다른 계정으로 바뀌면 수출자·은행 정보만 이어 씀).

-- 팀원 여부 (CoA·HOME 마이그레이션과 같은 내용, 어느 쪽이 먼저 적용돼도 되게 create or replace) ------------------------
create or replace function public.is_eyum_member()
returns boolean language sql stable set search_path = pg_catalog, public as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'eyum_member') = 'true', false)
$$;
revoke all on function public.is_eyum_member() from public, anon;
grant execute on function public.is_eyum_member() to authenticated;

-- 화면에 보일 사람 이름: 로그인 세션의 계정 정보(user_metadata의 이름, 없으면 이메일). 다른 팀원의 계정 정보는 화면이 읽을 수 없어 저장할 때 남긴다
create or replace function public.export_document_actor_name()
returns text language sql stable set search_path = pg_catalog, public as $$
  select left(coalesce(
    nullif(btrim(auth.jwt() -> 'user_metadata' ->> 'display_name'), ''),
    nullif(btrim(auth.jwt() -> 'user_metadata' ->> 'full_name'), ''),
    nullif(btrim(auth.jwt() -> 'user_metadata' ->> 'name'), ''),
    nullif(btrim(auth.jwt() ->> 'email'), ''),
    ''), 100)
$$;
revoke all on function public.export_document_actor_name() from public, anon;
grant execute on function public.export_document_actor_name() to authenticated;

-- 임시 저장 (작성한 계정 본인만) -----------------------------------------------------------------------
-- 문서 1건 = 1행. 같은 이름으로 다시 임시 저장하면 화면이 덮어쓸지 묻고 같은 행을 고친다.
create table public.export_document_drafts (
  id uuid primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  -- { doc, product_codes, option_ids, item_names }
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 524288),
  payload_version integer not null default 1 check (payload_version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index export_document_drafts_owner_recent on public.export_document_drafts (owner_id, updated_at desc);

create function public.export_document_draft_stamp()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if auth.uid() is null then
    raise exception 'login required' using errcode = '42501';
  end if;
  if new.owner_id is distinct from auth.uid() then
    raise exception 'owner mismatch' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
  else
    if old.owner_id is distinct from auth.uid() then
      raise exception 'owner mismatch' using errcode = '42501';
    end if;
    new.id := old.id;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger export_document_drafts_stamp before insert or update on public.export_document_drafts
  for each row execute function public.export_document_draft_stamp();

-- 저장한 결과 (혜윰 팀 공유) ------------------------------------------------------------------------
-- revision: 고칠 때마다 1씩 오른다(트리거). 화면은 불러온 revision과 같을 때만 고쳐, 다른 팀원이 먼저 고친 내용을 모르고 덮어쓰지 않게 한다.
create table public.export_document_results (
  id uuid primary key,
  title text not null check (char_length(title) between 1 and 200),
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  -- [저장] 때 입력한 확인 담당자 이름
  checked_by text not null check (char_length(checked_by) between 1 and 100),
  -- { doc, product_codes, option_ids, item_names, snapshot(저장 당시 서류 값) }
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 1048576),
  payload_version integer not null default 1 check (payload_version >= 1),
  revision integer not null default 1 check (revision >= 1),
  created_by uuid not null references auth.users (id),
  created_by_name text not null default '',
  created_at timestamptz not null default now(),
  updated_by uuid not null references auth.users (id),
  updated_by_name text not null default '',
  updated_at timestamptz not null default now(),
  deleted_by uuid references auth.users (id),
  deleted_at timestamptz,
  check ((deleted_at is null) = (deleted_by is null))
);
create index export_document_results_live_recent on public.export_document_results (updated_at desc) where deleted_at is null;

-- 사람·시각·순번·삭제 표시. 삭제 표시: deleted_at을 채워 보내면 지금 사람·시각으로, 비워 보내면 복구, 그대로면 이전 값 유지
create function public.export_document_result_stamp()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if auth.uid() is null then
    raise exception 'login required' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_by_name := public.export_document_actor_name();
    new.created_at := now();
    new.revision := 1;
    new.deleted_by := null;
    new.deleted_at := null;
  else
    new.id := old.id;
    new.created_by := old.created_by;
    new.created_by_name := old.created_by_name;
    new.created_at := old.created_at;
    new.revision := old.revision + 1;
    if new.deleted_at is null then
      new.deleted_by := null;
    elsif old.deleted_at is null then
      new.deleted_by := auth.uid();
      new.deleted_at := now();
    else
      new.deleted_by := old.deleted_by;
      new.deleted_at := old.deleted_at;
    end if;
  end if;
  new.updated_by := auth.uid();
  new.updated_by_name := public.export_document_actor_name();
  new.updated_at := now();
  return new;
end;
$$;
create trigger export_document_results_stamp before insert or update on public.export_document_results
  for each row execute function public.export_document_result_stamp();
revoke all on function public.export_document_draft_stamp(), public.export_document_result_stamp() from public, anon, authenticated, service_role;

-- 권한 ---------------------------------------------------------------------------------------------
-- 임시 저장: 본인 행만 읽기·추가·고치기·지우기. 결과: 팀원이 읽기·추가·고치기(삭제 표시·복구 포함). 결과의 실제 지우기(delete)는 주지 않는다.
-- 비로그인(anon)은 접근하지 않는다.
revoke all on public.export_document_drafts, public.export_document_results from public, anon, authenticated, service_role;
grant select, insert, delete on public.export_document_drafts to authenticated;
-- 화면은 upsert로 저장하므로 보낸 칸이 모두 갱신 대상에 들어간다. id·소유자·시각은 트리거가 지킨다
grant update (id, owner_id, title, country_code, payload, payload_version) on public.export_document_drafts to authenticated;
grant select on public.export_document_results to authenticated;
grant insert (id, title, country_code, checked_by, payload, payload_version) on public.export_document_results to authenticated;
grant update (title, country_code, checked_by, payload, payload_version, deleted_at) on public.export_document_results to authenticated;

alter table public.export_document_drafts enable row level security;
alter table public.export_document_results enable row level security;

create policy export_document_drafts_own_select on public.export_document_drafts
  for select to authenticated using (owner_id = (select auth.uid()));
create policy export_document_drafts_own_insert on public.export_document_drafts
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy export_document_drafts_own_update on public.export_document_drafts
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy export_document_drafts_own_delete on public.export_document_drafts
  for delete to authenticated using (owner_id = (select auth.uid()));

-- 삭제 표시한 결과도 팀원에게 보인다(복구할 수 있게). 화면 목록은 deleted_at is null만 보인다
create policy export_document_results_member_select on public.export_document_results
  for select to authenticated using ((select public.is_eyum_member()));
create policy export_document_results_member_insert on public.export_document_results
  for insert to authenticated with check ((select public.is_eyum_member()));
create policy export_document_results_member_update on public.export_document_results
  for update to authenticated using ((select public.is_eyum_member())) with check ((select public.is_eyum_member()));

-- 저장 순서(화면 → DB, src/features/export_documents/document_saves.ts):
--   임시 저장 = drafts upsert(id 기준) / 임시 저장 지우기 = delete / 결과로 저장하면 같은 이름의 내 임시 저장은 지운다.
--   결과 새로 저장 = results insert / 결과 고치기 = update … where id = ? and revision = <불러온 값> (0행이면 다른 팀원이 먼저 고친 것)
--   결과 삭제 = deleted_at에 아무 시각이나 넣어 update(서버가 지금 시각·사람으로 바꿈).
-- 미정: 지운 결과를 완전히 정리하는 시점, 복구 화면, 직급별 권한.
