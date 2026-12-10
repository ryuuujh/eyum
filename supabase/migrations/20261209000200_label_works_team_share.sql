-- 라벨링 작업 저장(임시저장·결과 저장·이전 작업) — 정식 마이그레이션 (2026-12-09, 박진혁 작성 · 유정현 검토 후 적용).
-- 이 파일은 작성만 했고 어떤 환경에도 적용하지 않았다(팀 개발 DB eyum_dev 포함). 적용 절차는 docs/db_rules.md를 따른다.
-- 앱 코드: src/features/labels/services/supabase_work_repository.ts · 예전 초안(db_draft/label_works.sql)은 이 파일로 대체됐다.
--
-- 협의(유정현 최종 확정, 2026-12-10 — 12/9 초안의 "타인 결과 저장본 수정·삭제 차단"을 대체):
--   - 자동저장·임시저장(state = 'temp'): 작성자만 조회·불러오기·수정·삭제한다. 다른 팀원에게 보이지 않는다.
--   - 결과 저장본(state = 'final'): 같은 혜윰 팀원(is_eyum_member()) 모두 조회·불러오기·원본 수정·삭제할 수 있다. 대표·직원 구분은 없다.
--   - 결과 저장본을 수정하면 새 행을 만들지 않고 기존 결과를 갱신한다(label_work_update_final). 최초 작성자(owner_id·owner_label)는 그대로 두고,
--     수정한 사람(edited_by·edited_by_label)과 수정 시각(edited_at)을 남기며, revision을 비교해 동시에 고친 쪽의 저장이 덮이지 않게 한다(충돌 40001).
--   - 결과 저장본 삭제는 팀원 누구나 할 수 있다. 앱은 삭제 전에 "삭제하면 모든 팀원의 목록에서 사라집니다. 삭제하시겠습니까?"를 확인한다.
--   - 임시저장은 계속 작성자만: 조회·삭제 정책과 저장 함수 모두 본인 행만 다룬다. 팀원이 아닌 계정은 결과 저장본도 보거나 고치거나 지울 수 없다.
--   - 저장·수정 함수는 모두 팀원(is_eyum_member())만 쓴다(제품 읽기와 같은 기준).
--   - 공용 사업자(label_local_parties) 권한 기준은 이 파일에서 바꾸지 않는다(별도 협의).
-- 팀원 판별: Supabase 계정의 app_metadata.eyum_member = true(CoA·HOME 마이그레이션과 같은 함수). 어느 쪽이 먼저 적용돼도 되게 create or replace.
-- saved(jsonb)는 앱의 SavedDraft를 그대로 담는다 — 필드를 열로 쪼개거나 새로 만들지 않는다. legal_approval·print_ready는 앱이 false로만 만든다.
-- 기존 브라우저(localStorage) 작업은 로그인 뒤에도 자동으로 옮기지 않는다. 이 표에 이미 행이 있어도 지우거나 바꾸지 않는다(idempotent).

create or replace function public.is_eyum_member()
returns boolean language sql stable set search_path = pg_catalog, public as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'eyum_member') = 'true', false)
$$;
revoke all on function public.is_eyum_member() from public, anon;
grant execute on function public.is_eyum_member() to authenticated;

create table if not exists public.label_works (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null references auth.users (id) on delete cascade,
  label_key      text not null check (char_length(label_key) between 1 and 600),      -- [item_id, 제품코드, 수출국(소문자), 포장] JSON 문자열(앱의 draft_key)
  product_code   text not null check (char_length(product_code) between 1 and 200),
  product_name   text not null check (char_length(product_name) between 1 and 300),
  country_code   text not null check (country_code in ('SG', 'FR')),
  pack           text not null check (pack in ('unit', 'outer')),
  state          text not null check (state in ('temp', 'final')),
  reviewer       text null check (reviewer is null or char_length(btrim(reviewer)) between 1 and 100),
  saved          jsonb not null check (jsonb_typeof(saved) = 'object' and pg_column_size(saved) <= 2097152),
  schema_version integer not null default 1 check (schema_version >= 1),
  revision       integer not null default 1 check (revision >= 1),                     -- 임시저장을 저장할 때마다 1 증가. 여러 PC·탭의 오래된 저장이 최신 저장본을 덮지 못하게 한다.
  saved_at       timestamptz not null default now(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint label_works_final_reviewer check (state <> 'final' or reviewer is not null)
);
-- 작성자 표시(팀원이 결과 저장본을 볼 때 누가 저장했는지). 저장 함수가 로그인 계정의 이메일로 채운다 — 화면이 보낸 값은 쓰지 않는다.
alter table public.label_works add column if not exists owner_label text null;
-- 결과 저장본을 수정한 사람·시각(최초 작성자 owner_id·owner_label은 바뀌지 않는다). 함수가 로그인 계정으로 채운다 — 화면이 보낸 값은 쓰지 않는다.
alter table public.label_works add column if not exists edited_by uuid null references auth.users (id) on delete set null;
alter table public.label_works add column if not exists edited_by_label text null;
alter table public.label_works add column if not exists edited_at timestamptz null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'label_works_owner_label_len') then
    alter table public.label_works add constraint label_works_owner_label_len check (owner_label is null or char_length(owner_label) <= 200);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'label_works_edited_by_label_len') then
    alter table public.label_works add constraint label_works_edited_by_label_len check (edited_by_label is null or char_length(edited_by_label) <= 200);
  end if;
end $$;
create unique index if not exists label_works_one_temp on public.label_works (owner_id, label_key) where state = 'temp';
create index if not exists label_works_owner_saved on public.label_works (owner_id, saved_at desc);
create index if not exists label_works_final_saved on public.label_works (saved_at desc) where state = 'final';

alter table public.label_works enable row level security;
revoke all on public.label_works from anon, authenticated;
grant select, delete on public.label_works to authenticated;
-- 조회: 본인 임시저장(temp, 팀원 여부와 무관한 개인 규칙) + 팀원이 보는 모든 결과 저장본(final). 정책은 OR로 합쳐진다.
-- 12/10(PR #40 검토 5): 결과 저장본은 작성자 본인도 "현재 팀원"일 때만 조회·삭제한다 — 팀원에서 해제된 계정은 자기가 저장한 결과 저장본에도 접근하지 못한다.
drop policy if exists label_works_own_select on public.label_works;
drop policy if exists label_works_team_final_select on public.label_works;
create policy label_works_own_select on public.label_works for select to authenticated using (owner_id = auth.uid() and state = 'temp');
create policy label_works_team_final_select on public.label_works for select to authenticated using (state = 'final' and (select public.is_eyum_member()));
-- 삭제: 본인 임시저장 + 팀원이 결과 저장본(final). 타인의 임시저장은 보이지도 지워지지도 않는다. 직접 쓰기(insert·update) 정책은 없다 — 저장·수정은 아래 함수로만(검증·충돌 검사).
drop policy if exists label_works_own_delete on public.label_works;
drop policy if exists label_works_team_final_delete on public.label_works;
create policy label_works_own_delete on public.label_works for delete to authenticated using (owner_id = auth.uid() and state = 'temp');
create policy label_works_team_final_delete on public.label_works for delete to authenticated using (state = 'final' and (select public.is_eyum_member()));

-- 저장: p_base_work_id + p_base_revision = 이 화면이 마지막으로 불러오거나 저장한 **본인 임시저장의 고유 ID와 revision**(연결된 임시저장이 없으면 둘 다 null).
--  ID와 revision이 **모두** 지금 본인 임시저장과 같아야 한다. 하나라도 다르면 충돌(40001): 존재하지 않는 ID·결과 저장 이력의 ID·다른 작업 키의 ID·다른 계정의 ID도 충돌이다.
--  ID만 있거나 revision만 있는 요청은 잘못된 요청(22023)이다.
--  임시저장: 같은 키의 본인 임시저장이 있으면 revision이 같을 때만 덮어쓰고(+1), 다르거나 이미 없는데 base가 있으면 충돌(40001)로 거절한다.
--  결과 저장: 같은 충돌 검사를 한 뒤 그 키의 본인 임시저장을 지우고 결과 저장을 새 행으로 남긴다(이력 보존). 결과 저장 행은 수정하지 않는다.
--  권한: 로그인(42501)·팀원(42501)·소유자 일치(42501)를 먼저 확인한다. 이 함수는 본인 임시저장 외의 행을 읽거나 고치거나 지우지 않는다(결과 저장본 수정은 label_work_update_final).
-- ★ 인자 목록이 바뀌면 PostgreSQL은 기존 함수를 대체하지 않고 별도 함수(오버로드)로 남긴다. revision만 검사하는 이전 10인자 함수가 있으면 먼저 지운다.
drop function if exists public.label_work_save(uuid, text, text, text, text, text, text, text, jsonb, integer);
create or replace function public.label_work_save(
  p_owner_id uuid, p_state text, p_label_key text, p_product_code text, p_product_name text, p_country_code text, p_pack text, p_reviewer text, p_saved jsonb, p_base_work_id uuid, p_base_revision integer)
returns table (id uuid, revision integer)
language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_key jsonb; v_temp public.label_works%rowtype; v_id uuid; v_label text;
begin
  if auth.uid() is null then raise exception 'login required' using errcode = '42501'; end if;
  if not public.is_eyum_member() then raise exception 'team member required' using errcode = '42501'; end if;   -- 12/9: 제품 읽기와 같은 팀원 기준
  if p_owner_id is distinct from auth.uid() then raise exception 'owner mismatch' using errcode = '42501'; end if;   -- 계정 전환 중 A가 쓴 내용이 B 소유로 기록되는 것을 막는다
  if p_state not in ('temp', 'final') then raise exception 'invalid state' using errcode = '22023'; end if;
  begin v_key := p_label_key::jsonb; exception when others then raise exception 'invalid key' using errcode = '22023'; end;
  if jsonb_typeof(v_key) <> 'array' or jsonb_array_length(v_key) <> 4
     or v_key ->> 1 is distinct from p_product_code or lower(v_key ->> 2) is distinct from lower(p_country_code) or v_key ->> 3 is distinct from p_pack
     or p_saved ->> 'key' is distinct from p_label_key or (p_saved ->> 'schema_version') is distinct from '1'
     or coalesce((p_saved -> 'current' ->> 'legal_approval'), 'false') <> 'false' or coalesce((p_saved -> 'current' ->> 'print_ready'), 'false') <> 'false' then
    raise exception 'key mismatch' using errcode = '22023';
  end if;
  if (p_base_work_id is null) <> (p_base_revision is null) then raise exception 'invalid base' using errcode = '22023'; end if;   -- ID와 revision은 함께 오거나 함께 없어야 한다
  v_label := left(nullif(btrim(coalesce(auth.jwt() ->> 'email', '')), ''), 200);   -- 작성자 표시는 로그인 계정에서 서버가 정한다
  select * into v_temp from public.label_works w where w.owner_id = auth.uid() and w.label_key = p_label_key and w.state = 'temp' for update;
  if found then
    if p_base_work_id is distinct from v_temp.id or p_base_revision is distinct from v_temp.revision then raise exception 'revision conflict' using errcode = '40001'; end if;
  elsif p_base_work_id is not null or p_base_revision is not null then
    raise exception 'revision conflict' using errcode = '40001';
  end if;
  if p_state = 'temp' then
    if found then
      update public.label_works w set saved = p_saved, product_name = p_product_name, reviewer = null, owner_label = v_label, revision = w.revision + 1, saved_at = now(), updated_at = now()
        where w.id = v_temp.id returning w.id into v_id;
      return query select v_id, v_temp.revision + 1;
      return;   -- RETURN QUERY는 함수를 끝내지 않는다. 덮어쓴 뒤 아래 INSERT·결과 저장 분기로 내려가지 않게 여기서 끝낸다.
    end if;
    insert into public.label_works (owner_id, owner_label, label_key, product_code, product_name, country_code, pack, state, reviewer, saved)
      values (auth.uid(), v_label, p_label_key, p_product_code, p_product_name, upper(p_country_code), p_pack, 'temp', null, p_saved) returning label_works.id into v_id;
    return query select v_id, 1;
    return;   -- 신규 임시저장 뒤 결과 저장 분기(reviewer 필수 위반 23514)로 내려가지 않게 끝낸다.
  end if;
  if found then delete from public.label_works w where w.id = v_temp.id; end if;
  insert into public.label_works (owner_id, owner_label, label_key, product_code, product_name, country_code, pack, state, reviewer, saved)
    values (auth.uid(), v_label, p_label_key, p_product_code, p_product_name, upper(p_country_code), p_pack, 'final', btrim(p_reviewer), p_saved) returning label_works.id into v_id;
  return query select v_id, 1;
end $$;
revoke all on function public.label_work_save(uuid, text, text, text, text, text, text, text, jsonb, uuid, integer) from public, anon;
grant execute on function public.label_work_save(uuid, text, text, text, text, text, text, text, jsonb, uuid, integer) to authenticated;

-- 결과 저장본 수정(12/10 유정현 확정): 같은 팀원이 결과 저장본을 불러와 고친 뒤 저장하면 새 행이 아니라 그 행을 갱신한다.
--  p_work_id + p_base_revision = 수정을 시작할 때(불러올 때) 본 결과 저장본의 ID와 revision. 지금 revision과 다르거나 이미 지워졌으면 충돌(40001) — 다른 팀원이 먼저 고치거나 지운 것이다.
--  최초 작성자(owner_id·owner_label)와 생성 시각은 그대로 둔다. 수정자·수정 시각을 남기고 revision을 1 올린다. 확인 담당자(reviewer)는 이번에 확인한 사람의 이름으로 바꾼다(필수).
--  p_saved의 작업 키는 그 행과 같아야 한다(다른 제품·수출국·포장 내용으로 덮지 못함). 수정한 사람 본인의 임시저장은 지우지 않는다(12/10: 작성 중인 다른 내용이 조용히 사라지지 않게 한다. 새 결과 저장(label_work_save)의 임시저장 정리 규칙과 다르다).
create or replace function public.label_work_update_final(p_work_id uuid, p_base_revision integer, p_reviewer text, p_saved jsonb)
returns table (id uuid, revision integer)
language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_row public.label_works%rowtype; v_label text; v_id uuid; v_rev integer;
begin
  if auth.uid() is null then raise exception 'login required' using errcode = '42501'; end if;
  if not public.is_eyum_member() then raise exception 'team member required' using errcode = '42501'; end if;
  if p_work_id is null or p_base_revision is null then raise exception 'invalid base' using errcode = '22023'; end if;
  if btrim(coalesce(p_reviewer, '')) = '' or char_length(btrim(p_reviewer)) > 100 then raise exception 'reviewer required' using errcode = '22023'; end if;
  select * into v_row from public.label_works w where w.id = p_work_id and w.state = 'final' for update;
  if not found then raise exception 'revision conflict' using errcode = '40001'; end if;
  if v_row.revision is distinct from p_base_revision then raise exception 'revision conflict' using errcode = '40001'; end if;
  if coalesce(jsonb_typeof(p_saved), '') <> 'object' or p_saved ->> 'key' is distinct from v_row.label_key or (p_saved ->> 'schema_version') is distinct from '1'
     or coalesce((p_saved -> 'current' ->> 'legal_approval'), 'false') <> 'false' or coalesce((p_saved -> 'current' ->> 'print_ready'), 'false') <> 'false' then
    raise exception 'key mismatch' using errcode = '22023';
  end if;
  v_label := left(nullif(btrim(coalesce(auth.jwt() ->> 'email', '')), ''), 200);
  update public.label_works w set saved = p_saved, reviewer = btrim(p_reviewer), edited_by = auth.uid(), edited_by_label = v_label, edited_at = now(),
      revision = w.revision + 1, saved_at = now(), updated_at = now()
    where w.id = v_row.id returning w.id, w.revision into v_id, v_rev;
  return query select v_id, v_rev;
end $$;
revoke all on function public.label_work_update_final(uuid, integer, text, jsonb) from public, anon;
grant execute on function public.label_work_update_final(uuid, integer, text, jsonb) to authenticated;
