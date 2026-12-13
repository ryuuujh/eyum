-- 라벨 근거 자료 월 1회 자동 확인(결과·변경 알림) — 2026-12-12 최유진 작성 · 유정현 검토 후 적용.
-- 2026-12-13 유정현 검토 반영: 파일 번호를 20261212000100(규제 탭 20261212000100_regulation_archive_delete와 겹침)에서 20261213000300으로 바꿨다
--   (20261213000100·000200은 제품 관리 브랜치에서 이미 씀). 비교 기준과 알림을 한 번에 저장하는 함수(label_law_watch_save)를 더했고,
--   service_role 권한은 먼저 모두 회수한 뒤 필요한 것만 다시 준다.
-- 2026-12-13 유정현 확정: 20261213000300이 제품 관리 쪽 번호와 겹쳐 파일 번호를 20261213000600으로 다시 바꿨다(내용은 그대로).
-- 2026-12-13 PR #59 재검토 ②: 비교 기준에 버전(revision)을 더하고, 저장 함수가 저장 시점에 버전을 다시 확인한다(동시에 돈 두 실행 중 늦게 끝난 쪽이 최신 기준을 과거 값으로 덮어쓰지 않게).
-- 이 파일은 작성만 했고 어떤 환경에도 적용하지 않았다(팀 개발 DB 포함). 적용 절차는 docs/db_rules.md를 따른다.
-- 앱 코드: src/features/labels/server/law_watch_store.ts · law_watch_job.ts, src/app/api/labels/law_watch/route.ts, src/app/api/labels/notices/route.ts
-- 명세: src/features/labels/feature_spec.md §104
--
-- 무엇을 저장하는가:
--   1) label_law_watch_snapshots: 출처(SG SFA 자료 3개, FR EU 법령·집행위 안내·소비법 9개)별 마지막 확인 결과.
--      공식 자료의 판 번호·조항별 본문 지문(SHA-256)·문서 목록, 소비법 조항·SFA PDF 쪽별 공식 공개 원문을 담는다. 기업 자료·개인정보는 없다.
--   2) label_law_notices: 지난 확인 결과와 달라진 점(새 통합본, 조항 변경, 새 안내 문서, 읽기 실패 등) 알림. HOME "확인할 알림"이 읽는다.
-- 언제 저장하는가: 예약 실행기가 /api/labels/law_watch를 하루 한 번 부르면, 앱이 마지막 확인 후 30일이 지났을 때만 확인하고 저장한다(자동).
--   비교 기준(snapshots)과 알림(notices)은 label_law_watch_save 한 번(한 트랜잭션)으로 함께 저장한다.
--   알림 저장이 실패하면 비교 기준도 저장되지 않아, 다음 실행이 같은 변경을 다시 찾아 알림을 남긴다(변경을 놓치지 않음).
--   읽기에 실패한 출처는 다음 날 다시 확인한다(하루에 한 번까지).
-- 누가 다시 열고 수정하는가: 앱 서버만 서버 키(service_role)로 읽고 쓴다. 팀원은 HOME 알림 주소(로그인한 혜윰 팀원 확인 후)로 알림만 본다.
--   알림 처리 완료(resolved_*)는 라벨 탭 알림 상세의 [확인 완료]가 남긴다(로그인한 혜윰 팀원, 앱 서버가 대신 씀 · 2026-12-13).
--   snapshot에는 2026-12-13부터 소비법 조항 본문·SFA PDF 쪽별 본문(공식 공개 원문)도 담는다(다음 변경 때 이전·이후 발췌용).
-- 다음 수출에도 다시 쓰는가: 제품·수출 건과 무관한 나라 단위 공식 자료 기록이다. 다음 확인 때 비교 기준으로 다시 쓴다.

create table if not exists public.label_law_watch_snapshots (
  source_id    text primary key check (source_id ~ '^[a-z0-9_]{1,40}$'),
  country_code text not null check (country_code in ('SG', 'FR')),
  snapshot     jsonb null check (snapshot is null or jsonb_typeof(snapshot) = 'object'),  -- 한 번도 읽지 못한 출처는 null
  checked_at   timestamptz null,              -- 마지막으로 읽기에 성공한 시각
  attempted_at timestamptz not null default now(),  -- 마지막으로 확인을 시도한 시각(실패 포함)
  revision     bigint not null default 1 check (revision >= 1),  -- 비교 기준 버전. 저장 함수가 덮어쓸 때마다 1씩 올린다(2026-12-13 PR #59 재검토 ②)
  check ((snapshot is null) = (checked_at is null))
);

create table if not exists public.label_law_notices (
  id           uuid primary key default gen_random_uuid(),
  country_code text not null check (country_code in ('SG', 'FR')),
  source_id    text not null check (source_id ~ '^[a-z0-9_]{1,40}$'),
  kind         text not null check (kind ~ '^[a-z_]{1,40}$'),
  change_key   text not null check (char_length(change_key) between 1 and 200),  -- 같은 변경을 알아보는 값(같은 변경은 한 번만). 2026-12-13: 바뀐 뒤 내용 지문도 넣어 같은 쪽·조항이 다시 바뀌면 새 알림. 바뀌기 전 기준(이전 확인 시각·내용)도 넣어 예전 내용으로 되돌아간 변경(A → B → C → B)도 새 알림(PR #59 재검토 ①)
  title        text not null check (char_length(title) between 1 and 200),
  message      text not null check (char_length(message) between 1 and 4000),
  url          text null check (url is null or (url ~ '^https://' and char_length(url) <= 500)),  -- 공식 원문 주소
  detected_at  timestamptz not null default now(),
  resolved_at  timestamptz null,
  resolved_by  text null check (resolved_by is null or char_length(resolved_by) <= 200),
  -- 2026-12-13 추가(feature_spec §124): 바뀐 곳의 이전·이후 원문 발췌와 AI 정리(검증 후). 발췌를 구하지 못한 알림은 null.
  review       jsonb null check (review is null or (jsonb_typeof(review) = 'object' and octet_length(review::text) <= 200000)),
  unique (source_id, kind, change_key),
  check ((resolved_at is null) = (resolved_by is null))
);
create index if not exists label_law_notices_open on public.label_law_notices (detected_at desc) where resolved_at is null;

-- 비교 기준과 알림을 한 트랜잭션으로 저장한다(2026-12-13 유정현 검토 ②).
--   p_notices: 새 알림 행 배열. 같은 (source_id, kind, change_key)가 이미 있으면 건너뛴다.
--   p_states: 출처별 비교 기준 행 배열(source_id 기준 덮어쓰기). 각 행의 base_revision = 부르는 쪽이 비교 기준으로 읽었던 버전(행이 없었으면 0).
--   돌려주는 값: 새로 남긴 알림 수. 둘 중 하나라도 실패하면 함수 전체가 취소되어 아무것도 저장되지 않는다.
--   2026-12-13 PR #59 재검토 ②(동시에 돈 두 실행): 저장 시점에 비교 기준 버전을 다시 확인한다.
--     1) 저장을 한 번에 하나씩만 하도록 트랜잭션 잠금(pg_advisory_xact_lock)을 잡는다. 먼저 잡은 저장이 끝나야(커밋) 다음 저장이 버전을 읽는다
--        (기본 격리 수준 read committed에서는 잠금을 얻은 뒤의 문장이 방금 커밋된 값을 본다. 첫 실행처럼 행이 아직 없는 경우도 같은 잠금으로 막는다).
--     2) p_states의 행 하나라도 지금 버전(행이 없으면 0)이 base_revision과 다르면 아무것도 쓰지 않고 -1을 돌려준다(알림도 남기지 않음).
--        base_revision이 없는 행도 다른 것으로 본다(버전 확인 없이 덮어쓰는 호출을 받지 않음).
--     3) 같으면 알림과 비교 기준을 저장하고 덮어쓴 행의 revision을 1 올린다(새 행은 1).
--     -1을 받은 앱은 최신 기준을 다시 읽어 자기가 읽은 내용과 재비교한 뒤, 달라진 출처의 행만(없으면 알림만, p_states = []) 다시 저장한다(PR #59 3차 검토).
--   security invoker: 부르는 쪽(service_role)의 표 권한으로만 동작한다.
create or replace function public.label_law_watch_save(p_states jsonb, p_notices jsonb)
returns integer
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  inserted integer := 0;
  stale integer := 0;
begin
  if jsonb_typeof(p_states) is distinct from 'array' or jsonb_typeof(p_notices) is distinct from 'array' then
    raise exception 'label_law_watch_save: p_states and p_notices must be arrays';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('public.label_law_watch_save', 0));
  select count(*) into stale
  from jsonb_to_recordset(p_states) as s(source_id text, base_revision bigint)
  left join public.label_law_watch_snapshots cur on cur.source_id = s.source_id
  where coalesce(cur.revision, 0) is distinct from coalesce(s.base_revision, -1);
  if stale > 0 then
    return -1;
  end if;
  with ins as (
    insert into public.label_law_notices (country_code, source_id, kind, change_key, title, message, url, review)
    select n.country_code, n.source_id, n.kind, n.change_key, n.title, n.message, n.url, n.review
    from jsonb_to_recordset(p_notices) as n(country_code text, source_id text, kind text, change_key text, title text, message text, url text, review jsonb)
    on conflict (source_id, kind, change_key) do nothing
    returning 1
  )
  select count(*) into inserted from ins;
  insert into public.label_law_watch_snapshots (source_id, country_code, snapshot, checked_at, attempted_at)
  select s.source_id, s.country_code, s.snapshot, s.checked_at, s.attempted_at
  from jsonb_to_recordset(p_states) as s(source_id text, country_code text, snapshot jsonb, checked_at timestamptz, attempted_at timestamptz)
  on conflict (source_id) do update
    set country_code = excluded.country_code, snapshot = excluded.snapshot, checked_at = excluded.checked_at, attempted_at = excluded.attempted_at,
        revision = public.label_law_watch_snapshots.revision + 1;
  return inserted;
end;
$$;

-- 권한: 앱 서버(service_role)만. 공개 키·로그인 계정으로는 직접 읽거나 쓸 수 없다(정책 없음).
-- 2026-12-13 유정현 검토 ④: service_role이 기본으로 받는 권한을 먼저 모두 회수한 뒤 필요한 것만 다시 준다.
--   표: 조회·추가·수정(삭제·비우기 없음 — 알림 이력 보존). 함수: 실행만 service_role.
alter table public.label_law_watch_snapshots enable row level security;
alter table public.label_law_notices enable row level security;
revoke all on public.label_law_watch_snapshots from public, anon, authenticated, service_role;
revoke all on public.label_law_notices from public, anon, authenticated, service_role;
grant select, insert, update on public.label_law_watch_snapshots to service_role;
grant select, insert, update on public.label_law_notices to service_role;
revoke all on function public.label_law_watch_save(jsonb, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.label_law_watch_save(jsonb, jsonb) to service_role;
