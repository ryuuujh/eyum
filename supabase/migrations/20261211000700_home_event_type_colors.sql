-- HOME: 일정 유형 설정 (팀 공용, 2026-12-11 담당자 요청).
-- 1) 유형 색: 캘린더 일정 막대를 유형마다 다른 색으로 보이고, 색은 일정 유형 편집 창에서 팀원이 고른다.
-- 2) 기본 유형도 직접 만든 유형처럼 팀 공용으로 목록에서 뺀다 (그 전에는 기본 유형 빼기만 각자 브라우저 설정이라
--    팀원마다 목록이 달랐음 — 담당자 요청: 기본 유형과 직접 만든 유형을 구분하지 않음).
-- 4) 목록 순서: 빼 둔 유형을 다시 넣거나 새로 만들면 맨 뒤로 붙는 순서를 팀 공용으로 (sort_order, 2026-12-11 담당자 요청). 기타는 늘 맨 끝이라 넣지 않는다.
-- 3) 기본 유형 목록을 담당자가 쓰던 목록으로 바꿈: 전시회·상담회 / 바이어 미팅 / 결제·대금 / 선적·물류(새 값 logistics) /
--    서류·인증(그 전 '서류', 값 doc_deadline 그대로) / 기타. 해외 출장(trip)은 목록에서만 빠지고 예전 일정 이름으로 남는다.
--   - 팀원 모두에게 같은 색·목록이 보이도록 팀 공용 표에 둔다.
--   - 기본 유형(fair·trip·buyer_meeting·doc_deadline·payment·logistics·other)과 직접 만든 유형(custom:…)을 한 표에 담는다.
--     직접 만든 유형을 목록에서 빼는 것은 전처럼 home_custom_types.deleted_at (이 표의 hidden은 기본 유형만).
--   - 행이 없는 유형은 화면 코드의 처음 색·목록에 보임 상태다.
--   - 고를 수 있는 색은 화면 코드의 8가지(type_colors)와 같다. 색 이름만 저장하고 실제 색 값은 화면 코드가 정한다.
--   - 고친 사람·시각은 서버(트리거)가 정한다.
-- 화면은 이 표가 아직 없으면(이 마이그레이션 적용 전) 처음 색·기본 목록으로 보이고 색 고르기·기본 유형 빼기만 막는다 (home_db.ts).
-- 팀원 판별 함수(is_eyum_member)와 유형·일정 표(home_custom_types·home_events)는 20261208000200_home_shared_events_notes.sql.

-- 일정 유형 값에 선적·물류(logistics) 추가 -----------------------------------------------------------------
alter table public.home_events drop constraint if exists home_events_event_type_check;
alter table public.home_events add constraint home_events_event_type_check check (
  event_type in ('fair', 'trip', 'buyer_meeting', 'doc_deadline', 'payment', 'logistics', 'other') or event_type ~ '^custom:[a-z0-9-]{1,40}$'
);

-- 유형 설정 (색·기본 유형 빼기) ------------------------------------------------------------------------------
create table public.home_event_type_colors (
  type_id text primary key check (
    type_id in ('fair', 'trip', 'buyer_meeting', 'doc_deadline', 'payment', 'logistics', 'other') or type_id ~ '^custom:[a-z0-9-]{1,40}$'
  ),
  -- null = 처음 색
  color text check (color in ('green', 'blue', 'purple', 'orange', 'teal', 'pink', 'yellow', 'gray')),
  -- 기본 유형을 팀 목록에서 뺌 (기타는 뺄 수 없음, 직접 만든 유형은 home_custom_types.deleted_at을 쓴다)
  hidden boolean not null default false check (not hidden or (type_id not like 'custom:%' and type_id <> 'other')),
  -- 목록 순서 (0부터). null = 순서를 정하지 않음 → 정한 유형 뒤에 화면 코드의 기본 순서로
  sort_order integer check (sort_order >= 0),
  updated_by uuid not null references auth.users (id),
  updated_at timestamptz not null default now()
);

create function public.home_type_color_stamp()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if auth.uid() is null then
    raise exception 'login required' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' then
    new.type_id := old.type_id;
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;

create trigger a_home_event_type_colors_stamp before insert or update on public.home_event_type_colors
  for each row execute function public.home_type_color_stamp();

-- 색 고르기: 없으면 넣고 있으면 색만 바꾼다. 직접 만든 유형은 일정 유형(kind = event)으로 있는 것만 (지운 유형도 이름이 남으므로 허용)
create function public.home_set_event_type_color(p_type_id text, p_color text)
returns void language plpgsql set search_path = pg_catalog, public as $$
begin
  if auth.uid() is null or not public.is_eyum_member() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_type_id like 'custom:%'
     and not exists (select 1 from public.home_custom_types t where t.id = p_type_id and t.kind = 'event') then
    raise exception 'unknown custom type' using errcode = '22023';
  end if;
  insert into public.home_event_type_colors (type_id, color) values (p_type_id, p_color)
  on conflict (type_id) do update set color = excluded.color;
end;
$$;
revoke all on function public.home_set_event_type_color(text, text) from public, anon;
grant execute on function public.home_set_event_type_color(text, text) to authenticated;

-- 기본 유형 빼기·되살리기 (팀 전체 목록). 직접 만든 유형·기타는 표 조건이 거절한다
create function public.home_set_event_type_hidden(p_type_id text, p_hidden boolean)
returns void language plpgsql set search_path = pg_catalog, public as $$
begin
  if auth.uid() is null or not public.is_eyum_member() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.home_event_type_colors (type_id, hidden) values (p_type_id, p_hidden)
  on conflict (type_id) do update set hidden = excluded.hidden;
end;
$$;
revoke all on function public.home_set_event_type_hidden(text, boolean) from public, anon;
grant execute on function public.home_set_event_type_hidden(text, boolean) to authenticated;

-- 목록 순서 저장: 받은 순서대로 0, 1, 2…, 목록에 없는 유형은 순서를 비운다 (빼 둔 유형을 다시 넣으면 맨 뒤로)
create function public.home_set_event_type_order(p_type_ids text[])
returns void language plpgsql set search_path = pg_catalog, public as $$
declare
  i integer;
begin
  if auth.uid() is null or not public.is_eyum_member() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.home_event_type_colors set sort_order = null
   where sort_order is not null and not (type_id = any (coalesce(p_type_ids, array[]::text[])));
  for i in 1 .. coalesce(array_length(p_type_ids, 1), 0) loop
    if p_type_ids[i] like 'custom:%'
       and not exists (select 1 from public.home_custom_types t where t.id = p_type_ids[i] and t.kind = 'event') then
      raise exception 'unknown custom type' using errcode = '22023';
    end if;
    insert into public.home_event_type_colors (type_id, sort_order) values (p_type_ids[i], i - 1)
    on conflict (type_id) do update set sort_order = excluded.sort_order;
  end loop;
end;
$$;
revoke all on function public.home_set_event_type_order(text[]) from public, anon;
grant execute on function public.home_set_event_type_order(text[]) to authenticated;

-- 권한: 팀원만 읽고 쓴다 (함수는 호출한 사람 권한으로 돈다)
revoke all on public.home_event_type_colors from public, anon, authenticated, service_role;
grant select on public.home_event_type_colors to authenticated;
grant insert (type_id, color, hidden, sort_order) on public.home_event_type_colors to authenticated;
grant update (color, hidden, sort_order) on public.home_event_type_colors to authenticated;

alter table public.home_event_type_colors enable row level security;
create policy home_event_type_colors_member_select on public.home_event_type_colors for select to authenticated using ((select public.is_eyum_member()));
create policy home_event_type_colors_member_insert on public.home_event_type_colors for insert to authenticated with check ((select public.is_eyum_member()));
create policy home_event_type_colors_member_update on public.home_event_type_colors for update to authenticated
  using ((select public.is_eyum_member())) with check ((select public.is_eyum_member()));
