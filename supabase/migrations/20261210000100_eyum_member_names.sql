-- 팀원 표시 이름 조회 (2026-12-10, HOME 일정·메모 팀 DB 연결).
-- HOME 일정·메모의 작성자·해결한 사람은 계정 ID(auth.users.id)로 저장된다(20261208000200_home_shared_events_notes.sql).
-- 화면에 이름으로 보이려면 다른 팀원의 이름을 읽어야 하는데, 로그인한 사용자는 auth.users를 직접 읽을 수 없다.
-- 그래서 팀원에게만, 팀원의 계정 ID와 표시 이름만 돌려주는 함수를 둔다.
--   - 호출한 사람이 혜윰 팀원(app_metadata.eyum_member = true)이 아니면 빈 결과.
--   - 돌려주는 사람도 팀원 계정만. 이메일·전화번호 등 다른 계정 정보는 돌려주지 않는다.
--   - 표시 이름: 내 계정 화면과 같은 순서(display_name → full_name → name). 셋 다 비어 있으면 빈 글자(이메일로 대신하지 않음).
--   - 팀원 표시가 빠진 예전 작성자의 이름은 나오지 않는다(화면에는 작성자 없이 보임).
-- 화면: src/features/home/home_db.ts read_names. 이 함수가 아직 없거나 실패해도 화면은 동작하고 내 이름만 보인다.

create or replace function public.eyum_member_names()
returns table (user_id uuid, display_name text)
language sql stable security definer set search_path = pg_catalog, public as $$
  select
    u.id,
    coalesce(
      nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''),
      nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
      nullif(btrim(u.raw_user_meta_data ->> 'name'), ''),
      ''
    )
  from auth.users u
  where coalesce((auth.jwt() -> 'app_metadata' ->> 'eyum_member') = 'true', false)
    and coalesce((u.raw_app_meta_data ->> 'eyum_member') = 'true', false)
$$;
revoke all on function public.eyum_member_names() from public, anon;
grant execute on function public.eyum_member_names() to authenticated;
