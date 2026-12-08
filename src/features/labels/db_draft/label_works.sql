-- ============================================================================
-- [실행하지 않은 초안] 라벨 작업(임시저장·최종 저장·이전 작업) — 로그인 계정별 (2026-12-08, 박진혁)
--
-- * supabase/migrations/ 에 넣지 않았다. 어떤 환경에서도 실행되지 않으며 팀 개발 DB를 바꾸지 않는다. 적용은 유정현이 검토 후 한다(docs/db_rules.md 절차).
-- * 앱 코드: services/supabase_work_repository.ts. 적용 전까지 모의 DB(tests/helpers/fake_supabase.mjs)로만 검증된다 — 같은 계정의 다른 PC에서 복원하는 실제 동작은 DB 적용 이후 검증한다.
-- * 패턴은 식품 규제 탭(20261204001000_regulation_reviews.sql)과 같다: 소유자는 Supabase Auth 사용자 ID(auth.uid()), 쓰기에 owner_id를 함께 보내 인증한 계정과 다르면 거절,
--   행 단위 접근 정책(RLS)으로 본인 행만 조회. 저장 단위는 "제품·수출국·포장 키" 하나당 임시저장 1개, 최종 저장은 저장할 때마다 1건(이력 보존).
-- * saved(jsonb)는 앱의 SavedDraft(원본 라벨·수정본·출력 모델·면적 입력 등)를 그대로 담는다 — 필드를 DB 열로 쪼개거나 새로 만들지 않는다. legal_approval·print_ready는 앱이 false로만 만든다.
-- * 기존 브라우저(localStorage) 작업은 로그인 뒤에도 자동으로 옮기지 않는다.
-- ============================================================================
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
create unique index if not exists label_works_one_temp on public.label_works (owner_id, label_key) where state = 'temp';
create index if not exists label_works_owner_saved on public.label_works (owner_id, saved_at desc);

alter table public.label_works enable row level security;
revoke all on public.label_works from anon, authenticated;
grant select, delete on public.label_works to authenticated;
-- 조회·삭제는 본인 행만(앱의 [지우기]는 기존 확인 절차를 거친 뒤 호출). 직접 쓰기(insert·update) 정책은 없다 — 저장은 아래 함수로만(검증·충돌 검사).
create policy label_works_own_select on public.label_works for select to authenticated using (owner_id = auth.uid());
create policy label_works_own_delete on public.label_works for delete to authenticated using (owner_id = auth.uid());

-- 저장: p_base_work_id + p_base_revision = 이 화면이 마지막으로 불러오거나 저장한 **임시저장의 고유 ID와 revision**(연결된 임시저장이 없으면 둘 다 null).
--  12/8(발견 사항 39): revision만 비교하면, 같은 키의 임시저장이 최종 저장으로 정리된 뒤 새 임시저장이 만들어졌을 때(둘 다 revision 1) 오래된 화면의 저장이 새 임시저장을 덮어쓴다.
--  그래서 ID와 revision이 **모두** 지금 임시저장과 같아야 한다. 하나라도 다르면 충돌(40001): 존재하지 않는 ID·최종 저장 이력의 ID·다른 작업 키의 ID·다른 계정의 ID도 이 작업 키의 지금 임시저장과 달라 같은 충돌로 처리되고, 다른 사용자의 작업 존재 여부는 드러나지 않는다.
--  ID만 있거나 revision만 있는 요청은 잘못된 요청(22023)이다.
--  임시저장: 같은 키의 임시저장이 있으면 revision이 같을 때만 덮어쓰고(+1), 다르거나(다른 PC가 더 최근에 저장) 이미 없는데 base가 있으면(다른 PC가 최종 저장·삭제) 충돌(40001)로 거절한다. 없고 base가 null이면 새로 만든다.
--  최종 저장: 같은 충돌 검사를 한 뒤 그 키의 임시저장을 지우고(임시저장 정리 규칙) 최종 저장을 새 행으로 남긴다(이력 보존). 최종 저장 행은 수정하지 않는다.
-- ★ 인자 목록이 바뀌면 PostgreSQL은 기존 함수를 대체하지 않고 별도 함수(오버로드)로 남긴다. revision만 검사하는 이전 10인자 함수가 어느 환경에든 이미 만들어졌다면 반드시 먼저 지운다(남아 있으면 PostgREST가 옛 인자로 호출해 39번 문제가 그대로 생긴다). 이 파일은 미적용 초안이고, 실제 migration에서도 같은 순서로 쓴다.
drop function if exists public.label_work_save(uuid, text, text, text, text, text, text, text, jsonb, integer);
create or replace function public.label_work_save(
  p_owner_id uuid, p_state text, p_label_key text, p_product_code text, p_product_name text, p_country_code text, p_pack text, p_reviewer text, p_saved jsonb, p_base_work_id uuid, p_base_revision integer)
returns table (id uuid, revision integer)
language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_key jsonb; v_temp public.label_works%rowtype; v_id uuid;
begin
  if auth.uid() is null then raise exception 'login required' using errcode = '42501'; end if;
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
  select * into v_temp from public.label_works w where w.owner_id = auth.uid() and w.label_key = p_label_key and w.state = 'temp' for update;
  if found then
    if p_base_work_id is distinct from v_temp.id or p_base_revision is distinct from v_temp.revision then raise exception 'revision conflict' using errcode = '40001'; end if;
  elsif p_base_work_id is not null or p_base_revision is not null then
    raise exception 'revision conflict' using errcode = '40001';
  end if;
  if p_state = 'temp' then
    if found then
      update public.label_works w set saved = p_saved, product_name = p_product_name, reviewer = null, revision = w.revision + 1, saved_at = now(), updated_at = now()
        where w.id = v_temp.id returning w.id into v_id;
      return query select v_id, v_temp.revision + 1;
      return;   -- 12/8(발견 사항 27·28): RETURN QUERY는 함수를 끝내지 않는다. 덮어쓴 뒤 아래 INSERT·최종 저장 분기로 내려가지 않게 여기서 끝낸다.
    end if;
    insert into public.label_works (owner_id, label_key, product_code, product_name, country_code, pack, state, reviewer, saved)
      values (auth.uid(), p_label_key, p_product_code, p_product_name, upper(p_country_code), p_pack, 'temp', null, p_saved) returning label_works.id into v_id;
    return query select v_id, 1;
    return;   -- 12/8(발견 사항 27·28): 신규 임시저장 뒤 최종 저장 분기(reviewer 필수 위반 23514)로 내려가지 않게 끝낸다.
  end if;
  if found then delete from public.label_works w where w.id = v_temp.id; end if;
  insert into public.label_works (owner_id, label_key, product_code, product_name, country_code, pack, state, reviewer, saved)
    values (auth.uid(), p_label_key, p_product_code, p_product_name, upper(p_country_code), p_pack, 'final', btrim(p_reviewer), p_saved) returning label_works.id into v_id;
  return query select v_id, 1;
end $$;
revoke all on function public.label_work_save(uuid, text, text, text, text, text, text, text, jsonb, uuid, integer) from public, anon;
grant execute on function public.label_work_save(uuid, text, text, text, text, text, text, text, jsonb, uuid, integer) to authenticated;
