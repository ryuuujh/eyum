-- 라벨 근거 자료 월 1회 자동 확인(결과·변경 알림) — 2026-12-12 최유진 작성 · 유정현 검토 후 적용.
-- 이 파일은 작성만 했고 어떤 환경에도 적용하지 않았다(팀 개발 DB 포함). 적용 절차는 docs/db_rules.md를 따른다.
-- 앱 코드: src/features/labels/server/law_watch_store.ts · law_watch_job.ts, src/app/api/labels/law_watch/route.ts, src/app/api/labels/notices/route.ts
-- 명세: src/features/labels/feature_spec.md §104
--
-- 무엇을 저장하는가:
--   1) label_law_watch_snapshots: 출처(SG SFA 자료 3개, FR EU 법령·집행위 안내·소비법 9개)별 마지막 확인 결과.
--      공식 자료의 판 번호·조항별 본문 지문(SHA-256)·문서 목록, 소비법 조항·SFA PDF 쪽별 공식 공개 원문을 담는다. 기업 자료·개인정보는 없다.
--   2) label_law_notices: 지난 확인 결과와 달라진 점(새 통합본, 조항 변경, 새 안내 문서, 읽기 실패 등) 알림. HOME "확인할 알림"이 읽는다.
-- 언제 저장하는가: 예약 실행기가 /api/labels/law_watch를 하루 한 번 부르면, 앱이 마지막 확인 후 30일이 지났을 때만 확인하고 저장한다(자동).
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
  check ((snapshot is null) = (checked_at is null))
);

create table if not exists public.label_law_notices (
  id           uuid primary key default gen_random_uuid(),
  country_code text not null check (country_code in ('SG', 'FR')),
  source_id    text not null check (source_id ~ '^[a-z0-9_]{1,40}$'),
  kind         text not null check (kind ~ '^[a-z_]{1,40}$'),
  change_key   text not null check (char_length(change_key) between 1 and 200),  -- 같은 변경을 알아보는 값(같은 변경은 한 번만)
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

-- 권한: 앱 서버(service_role)만. 공개 키·로그인 계정으로는 직접 읽거나 쓸 수 없다(정책 없음).
alter table public.label_law_watch_snapshots enable row level security;
alter table public.label_law_notices enable row level security;
revoke all on public.label_law_watch_snapshots from public, anon, authenticated;
revoke all on public.label_law_notices from public, anon, authenticated;
grant select, insert, update on public.label_law_watch_snapshots to service_role;
grant select, insert, update on public.label_law_notices to service_role;
