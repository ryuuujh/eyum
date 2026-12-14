-- 라벨 법령 확인 기록(팀 공유) — 2026-12-10 최유진 작성 · 유정현 검토 후 적용.
-- 2026-12-13(유정현 요청 ⑤): 적용 보류. 수동 법령 확인 기록 화면을 12/11에 껐기 때문에 팀 DB 자동 적용 대상(supabase/migrations/)에서
--   이 폴더(src/features/labels/db_draft/)로 옮겼다. 다시 켜기로 하면 새 번호로 supabase/migrations/에 옮겨 검토를 다시 받는다.
-- 이 파일은 작성만 했고 어떤 환경에도 적용하지 않았다(팀 개발 DB 포함). 적용 절차는 docs/db_rules.md를 따른다.
-- 앱 코드: src/features/labels/services/supabase_law_confirm_repository.ts · 명세: src/features/labels/feature_spec.md §81
--
-- 무엇을 저장하는가: 담당자가 나라별 공식 원문(law_confirm.ts의 출처 목록)을 열어 라벨 규칙 기준일 이후 개정·시행 예정 공지가 없음을 확인한 기록
--   (확인한 사람 이름, 그때의 라벨 규칙 기준 id, 확인 시각). 실제 부착용 PDF 출력의 법령 조건은 나라별 가장 최근 기록으로 판단한다(30일 유효 · 규칙 기준이 바뀌면 무효).
-- 언제 저장하는가: 담당자가 라벨 검토 결과의 "법령 확인 기록"에서 [확인 기록]을 누를 때. 자동 저장 없음.
-- 누가 다시 열고 수정하는가: 혜윰 팀원(is_eyum_member()) 모두 조회·기록한다(대표·직원 구분 없음). 수정·삭제는 열지 않는다 — 이력을 그대로 남긴다.
-- 다음 수출에도 다시 쓰는가: 수출 건·제품과 무관한 나라 단위 기록이다. 30일이 지나면 새로 기록한다.
-- 확인 시각과 기록 계정은 서버가 정한다(now(), auth.uid(), 로그인 이메일) — 화면이 보낸 날짜·계정은 쓰지 않는다.
-- 팀원 판별: label_works·CoA·HOME 마이그레이션과 같은 함수(Supabase 계정 app_metadata.eyum_member = true). 어느 쪽이 먼저 적용돼도 되게 create or replace.

create or replace function public.is_eyum_member()
returns boolean language sql stable set search_path = pg_catalog, public as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'eyum_member') = 'true', false)
$$;
revoke all on function public.is_eyum_member() from public, anon;
grant execute on function public.is_eyum_member() to authenticated;

create table if not exists public.label_law_confirms (
  id                 uuid primary key default gen_random_uuid(),
  country_code       text not null check (country_code in ('SG', 'FR')),
  confirmed_name     text not null check (char_length(btrim(confirmed_name)) between 1 and 100),   -- 화면에 입력한 확인 담당자 이름
  baseline           text not null check (char_length(baseline) between 1 and 100),                -- 확인 당시 라벨 규칙 기준 id(law_confirm.ts rules_baseline.id)
  confirmed_by       uuid null references auth.users (id) on delete set null,                      -- 기록한 로그인 계정(서버가 채움)
  confirmed_by_label text null check (confirmed_by_label is null or char_length(confirmed_by_label) <= 200),   -- 기록한 계정 이메일(서버가 채움)
  confirmed_at       timestamptz not null default now()
);
create index if not exists label_law_confirms_latest on public.label_law_confirms (country_code, confirmed_at desc);

alter table public.label_law_confirms enable row level security;
revoke all on public.label_law_confirms from anon, authenticated;
grant select on public.label_law_confirms to authenticated;
-- 조회: 현재 팀원만. 직접 쓰기(insert·update·delete) 정책은 없다 — 기록은 아래 함수로만.
drop policy if exists label_law_confirms_team_select on public.label_law_confirms;
create policy label_law_confirms_team_select on public.label_law_confirms for select to authenticated using ((select public.is_eyum_member()));

-- 기록: 로그인(42501)·팀원(42501)을 먼저 확인하고, 나라·이름·기준 id를 검사(22023)한 뒤 새 행을 남긴다. 기존 행은 고치지 않는다.
create or replace function public.label_law_confirm_save(p_country_code text, p_name text, p_baseline text)
returns table (id uuid, confirmed_at timestamptz)
language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_id uuid; v_at timestamptz;
begin
  if auth.uid() is null then raise exception 'login required' using errcode = '42501'; end if;
  if not public.is_eyum_member() then raise exception 'team member required' using errcode = '42501'; end if;
  if upper(coalesce(p_country_code, '')) not in ('SG', 'FR') then raise exception 'invalid country' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 100 then raise exception 'invalid name' using errcode = '22023'; end if;
  if char_length(coalesce(p_baseline, '')) not between 1 and 100 then raise exception 'invalid baseline' using errcode = '22023'; end if;
  insert into public.label_law_confirms (country_code, confirmed_name, baseline, confirmed_by, confirmed_by_label)
    values (upper(p_country_code), btrim(p_name), p_baseline, auth.uid(), left(nullif(btrim(coalesce(auth.jwt() ->> 'email', '')), ''), 200))
    returning label_law_confirms.id, label_law_confirms.confirmed_at into v_id, v_at;
  return query select v_id, v_at;
end $$;
revoke all on function public.label_law_confirm_save(text, text, text) from public, anon;
grant execute on function public.label_law_confirm_save(text, text, text) to authenticated;
