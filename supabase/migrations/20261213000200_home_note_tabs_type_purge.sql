-- HOME: 메모 관련 업무에 '탭' 묶음 + 직접 만든 유형 완전히 지우기 (2026-12-12 채채)
-- 1) HOME에서 메모를 쓸 때 관련 업무로 탭(제품 관리·식품 규제·라벨링·CI/PL·수출신고서·CoA 번역)도 고른다.
--    값은 'tab:<사이드바 메뉴 slug>' (예: tab:labels). 메모를 쓴 탭(source_tab)과는 따로다:
--    source_tab = 그 탭의 메모 버튼으로 쓴 메모(처음 쓸 때만 정해짐), work_category 'tab:…' = HOME에서 고른 관련 탭(고칠 수 있음).
--    이미 쓴 메모는 바뀌지 않는다.
-- 2) 직접 만든 유형(일정 유형·메모 관련 업무)을 팀 목록에서 완전히 지운다(purged_at).
--    지금까지는 [빼기] = deleted_at(뺀 유형으로 흐리게 남아 [다시 넣기] 가능)뿐이라, 지우는 권한이 없어 각자 브라우저에서만 숨겼다.
--    완전히 지워도 행은 남긴다: 이미 그 유형을 쓴 일정·메모는 이름이 그대로 보인다. 편집 목록(뺀 유형)에서만 빠진다.
--    같은 이름으로 다시 추가하면(home_add_custom_type) 전처럼 그 유형을 되살리고 완전 삭제 표시도 지운다.
--    뺀(deleted_at) 유형만 지울 수 있다(쓰는 유형을 바로 지우지 않음). 기본 유형은 화면 코드에 고정이라 해당 없음.
-- 화면은 이 마이그레이션이 없으면(purged_at 칸을 못 읽으면) 전처럼 '내 목록에서 지우기'(브라우저에서만 숨김)와 '일' 묶음만 쓴다 (home_db.ts).
-- 표·함수 원본: 20261208000200_home_shared_events_notes.sql

-- 1) 메모 관련 업무 값에 'tab:<slug>' 허용 (slug 모양은 source_tab과 같음) ----------------------------------------
alter table public.home_notes drop constraint if exists home_notes_work_category_check;
alter table public.home_notes add constraint home_notes_work_category_check check (
  work_category in ('buyer_request', 'issue', 'logistics', 'regulation', 'payment', 'other')
  or work_category ~ '^custom:[a-z0-9-]{1,40}$'
  or work_category ~ '^tab:[a-z][a-z0-9_]{0,39}$'
);

-- 2) 직접 만든 유형 완전히 지우기 ----------------------------------------------------------------------
alter table public.home_custom_types add column purged_by uuid references auth.users (id);
alter table public.home_custom_types add column purged_at timestamptz;
alter table public.home_custom_types add constraint home_custom_types_purged_check check (
  (purged_at is null) = (purged_by is null) and (purged_at is null or deleted_at is not null)
);

-- 되살리면(deleted_at을 비우면) 완전 삭제 표시도 지운다. 화면·사람은 purged 칸을 직접 고칠 권한이 없다(아래 grant에 없음):
-- 지우기는 home_purge_custom_type 함수로만 한다. 트리거 이름 d_: a_ 사람·시각 → b_ 유형 규칙 다음에 돈다
create function public.home_custom_type_unpurge()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if new.deleted_at is null then
    new.purged_at := null;
    new.purged_by := null;
  end if;
  return new;
end;
$$;
create trigger d_home_custom_types_unpurge before update on public.home_custom_types
  for each row execute function public.home_custom_type_unpurge();
revoke all on function public.home_custom_type_unpurge() from public, anon, authenticated;

-- 뺀 유형을 팀 목록에서 완전히 지운다. 팀원만, 뺀(deleted_at) 유형만. 이미 지운 유형이면 그대로 둔다(두 번 눌러도 오류 없음).
-- purged 칸은 화면에 고칠 권한이 없어 security definer로 돈다(검사는 함수 안에서: 로그인·팀원·유형 상태).
create function public.home_purge_custom_type(p_type_id text)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  picked record;
begin
  if auth.uid() is null or not public.is_eyum_member() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select t.id, t.deleted_at, t.purged_at into picked from public.home_custom_types t where t.id = p_type_id for update;
  if not found then
    raise exception 'unknown custom type' using errcode = '22023';
  end if;
  if picked.deleted_at is null then
    raise exception 'custom type in use' using errcode = '22023', hint = '목록에서 먼저 뺀 유형만 지울 수 있습니다.';
  end if;
  if picked.purged_at is not null then
    return;
  end if;
  update public.home_custom_types set purged_at = now(), purged_by = auth.uid() where id = p_type_id;
end;
$$;
revoke all on function public.home_purge_custom_type(text) from public, anon;
grant execute on function public.home_purge_custom_type(text) to authenticated;

-- 화면이 읽는 칸 (select는 원래 표 전체 grant라 purged_at도 읽힘). 고칠 수 있는 칸은 그대로 label·deleted_at뿐
