-- HOME: 팀 일정·특이사항 메모를 혜윰 팀원이 함께 쓰는 저장소 (초안, 2026-12-08).
-- 협의(유정현·주상준, 2026-12-08):
--   - 같은 혜윰 팀원은 모두 일정·메모를 열고 고치고 지울 수 있다(메모 해결 처리 포함). 관리자·팀원 구분은 없다.
--   - 고친 사람·시각, 지운 사람·시각을 남긴다. 지우기는 실제로 지우지 않고 삭제 표시만 한다(deleted_at). 표시를 지우면 복구된다.
--   - 직접 만든 일정·메모 유형은 팀 공용 표(home_custom_types)에 둔다 — 다른 팀원에게도 같은 이름으로 보이게.
--   - HOME 개인 설정(도시·통화·국가 목록·유형 목록에서 숨기기), 알림 읽음 표시는 이번에는 각자 브라우저에 둔다.
--   - '이어서 할 작업'은 저장하지 않고 각 서류 탭(CoA: coa_originals·coa_translations)의 저장 자료에서 계산한다.
-- 팀원 판별: Supabase 계정의 app_metadata.eyum_member = true (관리자만 바꿀 수 있는 칸). CoA 마이그레이션
--   (20261208000100_coa_shared_storage.sql)과 같은 함수라, 어느 쪽이 먼저 적용돼도 되게 create or replace로 같은 내용을 둔다.
-- 국가 코드는 ISO 2글자 대문자(SG, FR). 사람 열은 로그인 사용자 ID(auth.users), 화면 이름은 계정 정보에서 읽는다.
-- 시각·사람 열은 서버(트리거)가 정한다. 화면이 보낸 값은 쓰지 않는다.

create or replace function public.is_eyum_member()
returns boolean language sql stable set search_path = pg_catalog, public as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'eyum_member') = 'true', false)
$$;
revoke all on function public.is_eyum_member() from public, anon;
grant execute on function public.is_eyum_member() to authenticated;

-- 유형 이름 비교 기준 (PR #43 리뷰, 2026-12-08): 화면(editable_list_select.tsx)처럼 공백을 모두 빼고 대소문자를 무시한다.
-- '통관 서류'와 '통관서류'는 같은 유형. 공백에는 줄 바꿈·탭·전각 공백(U+3000)·줄 바꿈 없는 공백(U+00A0) 등도 들어간다
create or replace function public.home_label_key(value text)
returns text language sql immutable parallel safe set search_path = pg_catalog as $$
  select lower(regexp_replace(value, '[[:space:]\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+', '', 'g'))
$$;

-- 직접 만든 일정·메모 유형 (팀 공용, 2026-12-08 담당자 요청) -----------------------------------------------
-- 기본 유형(박람회·출장 등)은 화면 코드에 고정이라 넣지 않는다. 목록에서 숨기기는 각자 브라우저 설정에 그대로 둔다.
-- 지우면 삭제 표시만 한다: 이미 그 유형을 쓴 일정·메모는 이름이 그대로 보이고, 새로 고를 때만 목록에서 빠진다.
create table public.home_custom_types (
  id text primary key check (id ~ '^custom:[a-z0-9-]{1,40}$'),
  -- event = 일정 유형, note = 메모 관련 업무
  kind text not null check (kind in ('event', 'note')),
  label text not null check (char_length(label) between 1 and 20 and label = btrim(label) and public.home_label_key(label) <> ''),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_by uuid not null references auth.users (id),
  updated_at timestamptz not null default now(),
  deleted_by uuid references auth.users (id),
  deleted_at timestamptz,
  check ((deleted_at is null) = (deleted_by is null))
);
-- 같은 종류 안에서 살아 있는 유형 이름은 겹치지 않게 (공백·대소문자 무시)
create unique index home_custom_types_live_label on public.home_custom_types (kind, public.home_label_key(label)) where deleted_at is null;

-- 팀 일정 -------------------------------------------------------------------------------------------
create table public.home_events (
  id uuid primary key,
  title text not null check (char_length(title) between 1 and 200 and title = btrim(title)),
  -- 기본 유형(fair·trip·buyer_meeting·doc_deadline·payment·other) 또는 직접 만든 유형 'custom:…'
  event_type text not null check (event_type in ('fair', 'trip', 'buyer_meeting', 'doc_deadline', 'payment', 'other') or event_type ~ '^custom:[a-z0-9-]{1,40}$'),
  start_date date not null,
  end_date date not null,
  all_day boolean not null default true,
  -- 시간 일정만: 입력한 시간대(timezone)의 현지 시각
  start_time time,
  end_time time,
  -- IANA 시간대(예: Asia/Seoul, Europe/Paris). 종일 일정도 저장한다. 오타(Europe/Pariss)는 트리거 b_home_events_timezone이 막는다
  timezone text not null default 'Asia/Seoul' check (timezone ~ '^[A-Za-z_]+(/[A-Za-z0-9_+-]+){0,2}$' and char_length(timezone) <= 64),
  -- 현지 시간대로 넣을 때 고른 지역 이름(예: 텍사스). 한국 시간이면 null
  timezone_place text check (char_length(timezone_place) between 1 and 40),
  country_code text check (country_code ~ '^[A-Z]{2}$'),
  memo text not null default '' check (char_length(memo) <= 5000),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_by uuid not null references auth.users (id),
  updated_at timestamptz not null default now(),
  deleted_by uuid references auth.users (id),
  deleted_at timestamptz,
  check (end_date >= start_date),
  check (
    (all_day and start_time is null and end_time is null)
    or (not all_day and start_time is not null and end_time is not null and (end_date + end_time) > (start_date + start_time))
  ),
  check ((deleted_at is null) = (deleted_by is null))
);
create index home_events_live_dates on public.home_events (start_date, end_date) where deleted_at is null;

-- 특이사항 메모 --------------------------------------------------------------------------------------
create table public.home_notes (
  id uuid primary key,
  content text not null check (char_length(content) between 1 and 2000 and content = btrim(content)),
  -- 관련 국가 (비우면 공통)
  country_code text check (country_code ~ '^[A-Z]{2}$'),
  -- 관련 업무(메모 성격): 기본(buyer_request·issue·logistics·regulation·payment·other) 또는 직접 만든 'custom:…'
  work_category text not null check (work_category in ('buyer_request', 'issue', 'logistics', 'regulation', 'payment', 'other') or work_category ~ '^custom:[a-z0-9-]{1,40}$'),
  -- 메모를 쓴 탭(사이드바 메뉴 slug, 예: certificates). HOME에서 쓴 메모는 null
  source_tab text check (source_tab ~ '^[a-z][a-z0-9_]{0,39}$'),
  -- 메모를 쓸 때 그 탭에서 고른 수출국(주소의 ?country=, 소문자 2글자). 없으면 null
  source_country text check (source_country ~ '^[a-z]{2}$'),
  status text not null default 'open' check (status in ('open', 'resolved')),
  resolved_by uuid references auth.users (id),
  resolved_at timestamptz,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_by uuid not null references auth.users (id),
  updated_at timestamptz not null default now(),
  deleted_by uuid references auth.users (id),
  deleted_at timestamptz,
  check ((status = 'resolved') = (resolved_at is not null) and (resolved_at is null) = (resolved_by is null)),
  check ((deleted_at is null) = (deleted_by is null))
);
create index home_notes_live_recent on public.home_notes (created_at desc) where deleted_at is null;
create index home_notes_live_open on public.home_notes (country_code) where deleted_at is null and status = 'open';

-- 트리거: 사람·시각·삭제 표시 (CoA와 같은 규칙) -----------------------------------------------------------
-- 삭제 표시: deleted_at을 채워 보내면 지금 사람·시각으로, 비워 보내면 복구(둘 다 비움), 그대로면 이전 값 유지
create function public.home_stamp_row()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if auth.uid() is null then
    raise exception 'login required' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
    new.deleted_by := null;
    new.deleted_at := null;
  else
    new.id := old.id;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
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
  new.updated_at := now();
  return new;
end;
$$;

-- 메모 해결 처리: 해결로 바꾸면 지금 사람·시각, 해결 안 됨으로 되돌리면 비움, 그대로면 이전 값 유지
create function public.home_note_resolve()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if new.status = 'open' then
    new.resolved_by := null;
    new.resolved_at := null;
  elsif tg_op = 'INSERT' or old.status <> 'resolved' then
    new.resolved_by := auth.uid();
    new.resolved_at := now();
  else
    new.resolved_by := old.resolved_by;
    new.resolved_at := old.resolved_at;
  end if;
  -- 쓴 탭·그때 고른 국가는 처음 쓸 때만 정한다
  if tg_op = 'UPDATE' then
    new.source_tab := old.source_tab;
    new.source_country := old.source_country;
  end if;
  return new;
end;
$$;

-- 직접 만든 유형: 종류는 바꾸지 않는다. 살아 있는 유형은 종류마다 30개까지(화면 규칙 custom_type_max와 같음).
-- 동시에 추가·복구해도 30개를 넘지 않게 (PR #43 리뷰 — 29개일 때 두 명이 동시에 추가해 31개):
--   개수를 세기 전에 종류마다 하나인 잠금(트랜잭션 advisory lock)을 잡는다. 두 번째 요청은 첫 요청이 끝날 때까지 기다린 뒤
--   (READ COMMITTED라 문장마다 새로 읽어) 첫 요청이 넣은 행까지 세므로 31번째는 거절된다.
-- 삭제한 유형과 이름이 같으면 새로 만들지 않는다: 새 ID로 넣으려 하면 거절하고, home_add_custom_type이 기존 ID를 복구한다.
create function public.home_custom_type_rules()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if tg_op = 'UPDATE' then
    new.kind := old.kind;
  end if;
  if tg_op = 'INSERT' or (old.deleted_at is not null and new.deleted_at is null) or new.label is distinct from old.label then
    perform pg_advisory_xact_lock(hashtext('public.home_custom_types'), hashtext(new.kind));
  end if;
  if tg_op = 'INSERT' and exists (
    select 1 from public.home_custom_types t
    where t.kind = new.kind and t.id <> new.id and public.home_label_key(t.label) = public.home_label_key(new.label)
  ) then
    raise exception 'custom type with the same name exists' using errcode = '23505',
      hint = '같은 이름(공백·대소문자 무시)의 유형이 이미 있거나 삭제돼 있습니다. home_add_custom_type으로 추가하면 기존 유형을 고르거나 복구합니다.';
  end if;
  if new.deleted_at is null and (tg_op = 'INSERT' or old.deleted_at is not null) then
    if (select count(*) from public.home_custom_types t where t.kind = new.kind and t.deleted_at is null and t.id <> new.id) >= 30 then
      raise exception 'too many custom types' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

-- 유형 추가 (화면은 이 함수로 추가한다, PR #43 리뷰): 화면의 [추가]와 같은 규칙으로 쓸 유형 ID를 돌려준다.
--   1) 같은 이름(공백·대소문자 무시)의 살아 있는 유형이 있으면 그 ID (새로 만들지 않음)
--   2) 같은 이름의 삭제한 유형이 있으면 그 ID를 복구(가장 최근에 지운 것, 이름은 원래 이름 그대로)
--   3) 없으면 new_id(화면이 만든 'custom:…')로 새로 만든다
--   2)·3)은 30개 규칙을 그대로 따른다. 호출한 사람 권한으로 돌아서(security invoker) 팀원이 아니면 막힌다.
create function public.home_add_custom_type(type_kind text, type_label text, new_id text)
returns text language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  wanted_label text := btrim(type_label);
  found_id text;
begin
  if auth.uid() is null then
    raise exception 'login required' using errcode = '42501';
  end if;
  if type_kind is null or type_kind not in ('event', 'note') then
    raise exception 'unknown custom type kind' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('public.home_custom_types'), hashtext(type_kind));
  select t.id into found_id from public.home_custom_types t
  where t.kind = type_kind and t.deleted_at is null and public.home_label_key(t.label) = public.home_label_key(wanted_label)
  limit 1;
  if found_id is not null then
    return found_id;
  end if;
  select t.id into found_id from public.home_custom_types t
  where t.kind = type_kind and t.deleted_at is not null and public.home_label_key(t.label) = public.home_label_key(wanted_label)
  order by t.deleted_at desc, t.id
  limit 1;
  if found_id is not null then
    update public.home_custom_types set deleted_at = null where id = found_id;
    return found_id;
  end if;
  insert into public.home_custom_types (id, kind, label) values (new_id, type_kind, wanted_label);
  return new_id;
end;
$$;
revoke all on function public.home_add_custom_type(text, text, text) from public, anon;
grant execute on function public.home_add_custom_type(text, text, text) to authenticated;

-- 일정 시간대는 DB가 아는 IANA 시간대여야 한다 (PR #43 리뷰 — 'Europe/Pariss' 같은 오타가 저장됨).
-- 화면은 브라우저(Intl)가 아는 시간대만 고른다. 고치지 않은 예전 행은 그대로 두고, 넣거나 바꿀 때만 확인한다
create function public.home_check_timezone()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if (tg_op = 'INSERT' or new.timezone is distinct from old.timezone)
     and not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = new.timezone) then
    raise exception 'unknown time zone: %', new.timezone using errcode = '22023';
  end if;
  return new;
end;
$$;

-- 일정·메모에 직접 만든 유형을 새로 고를 때는 그 종류의 살아 있는 유형이어야 한다
-- (이미 고른 유형이 뒤에 삭제 표시돼도 그 일정·메모는 그대로 둔다). 트리거 인자: 유형 칸 이름, 유형 종류(event·note)
create function public.home_check_custom_type()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
declare
  picked text := to_jsonb(new) ->> tg_argv[0];
  previous text := case when tg_op = 'UPDATE' then to_jsonb(old) ->> tg_argv[0] end;
  wanted text := tg_argv[1];
begin
  if picked like 'custom:%' and picked is distinct from previous
     and not exists (select 1 from public.home_custom_types t where t.id = picked and t.kind = wanted and t.deleted_at is null) then
    raise exception 'unknown custom type' using errcode = '23503';
  end if;
  return new;
end;
$$;

-- 트리거 이름은 알파벳 순서로 실행된다: a_ 사람·시각 → b_ 해결 처리·유형 규칙·시간대 → c_ 유형 확인
create trigger a_home_custom_types_stamp before insert or update on public.home_custom_types
  for each row execute function public.home_stamp_row();
create trigger b_home_custom_types_rules before insert or update on public.home_custom_types
  for each row execute function public.home_custom_type_rules();
create trigger a_home_events_stamp before insert or update on public.home_events
  for each row execute function public.home_stamp_row();
create trigger b_home_events_timezone before insert or update on public.home_events
  for each row execute function public.home_check_timezone();
create trigger c_home_events_type before insert or update on public.home_events
  for each row execute function public.home_check_custom_type('event_type', 'event');
create trigger a_home_notes_stamp before insert or update on public.home_notes
  for each row execute function public.home_stamp_row();
create trigger b_home_notes_resolve before insert or update on public.home_notes
  for each row execute function public.home_note_resolve();
create trigger c_home_notes_type before insert or update on public.home_notes
  for each row execute function public.home_check_custom_type('work_category', 'note');
revoke all on function public.home_stamp_row(), public.home_note_resolve(), public.home_custom_type_rules(), public.home_check_custom_type(), public.home_check_timezone()
  from public, anon, authenticated, service_role;

-- 권한: 팀원은 읽기·추가·고치기(삭제 표시·복구 포함). 실제 지우기(delete)는 아무에게도 주지 않는다 -----------------
revoke all on public.home_custom_types, public.home_events, public.home_notes from public, anon, authenticated, service_role;
grant select on public.home_custom_types, public.home_events, public.home_notes to authenticated;
grant insert (id, kind, label) on public.home_custom_types to authenticated;
grant update (label, deleted_at) on public.home_custom_types to authenticated;
grant insert (id, title, event_type, start_date, end_date, all_day, start_time, end_time, timezone, timezone_place, country_code, memo)
  on public.home_events to authenticated;
grant update (title, event_type, start_date, end_date, all_day, start_time, end_time, timezone, timezone_place, country_code, memo, deleted_at)
  on public.home_events to authenticated;
grant insert (id, content, country_code, work_category, source_tab, source_country, status) on public.home_notes to authenticated;
grant update (content, country_code, work_category, status, deleted_at) on public.home_notes to authenticated;

alter table public.home_custom_types enable row level security;
alter table public.home_events enable row level security;
alter table public.home_notes enable row level security;

-- 삭제 표시한 행도 팀원에게 보인다(복구할 수 있게, 지운 유형 이름 보이기). 화면 목록은 deleted_at is null만 보인다
create policy home_custom_types_member_select on public.home_custom_types for select to authenticated using ((select public.is_eyum_member()));
create policy home_custom_types_member_insert on public.home_custom_types for insert to authenticated with check ((select public.is_eyum_member()));
create policy home_custom_types_member_update on public.home_custom_types for update to authenticated
  using ((select public.is_eyum_member())) with check ((select public.is_eyum_member()));
create policy home_events_member_select on public.home_events for select to authenticated using ((select public.is_eyum_member()));
create policy home_events_member_insert on public.home_events for insert to authenticated with check ((select public.is_eyum_member()));
create policy home_events_member_update on public.home_events for update to authenticated
  using ((select public.is_eyum_member())) with check ((select public.is_eyum_member()));
create policy home_notes_member_select on public.home_notes for select to authenticated using ((select public.is_eyum_member()));
create policy home_notes_member_insert on public.home_notes for insert to authenticated with check ((select public.is_eyum_member()));
create policy home_notes_member_update on public.home_notes for update to authenticated
  using ((select public.is_eyum_member())) with check ((select public.is_eyum_member()));

-- 저장 순서(화면 → DB): 저장 = insert(새 일정·메모) 또는 update(고치기) / 해결 처리 = status만 바꿈 /
--   삭제 = deleted_at에 아무 시각이나 넣어 보냄(서버가 지금 시각·사람으로 바꿈) / 복구 = deleted_at을 null로.
--   직접 만든 유형: rpc('home_add_custom_type', { type_kind, type_label, new_id: 화면이 만든 'custom:…' })로 추가 → 돌려받은 ID를
--   일정·메모에서 고름(같은 이름이면 기존 ID, 지운 이름이면 복구된 기존 ID) / 이름 고치기 = label / 지우기 = deleted_at / 복구 = deleted_at null.
-- DB 연결 때: 화면의 직접 만든 유형 목록(지금 개인 설정 custom_event_types·custom_note_categories)을 이 표로 옮긴다.
--   각자 브라우저에 있던 유형은 처음 연결할 때 표로 올리거나 새로 만든다(협의). 목록에서 숨기기는 개인 설정에 그대로.
-- 미정: 지운 자료를 완전히 정리하는 시점, 복구 화면, 동시 수정 충돌.
