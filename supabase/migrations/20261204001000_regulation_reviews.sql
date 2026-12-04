-- 식품 규제 탭: 로그인 사용자별 진행 초안과 저장한 검토 결과(개인 이력).
-- 소유자는 Supabase Auth의 사용자 ID(auth.uid())다. 화면이 보낸 이메일·이름·사용자 ID로 정하지 않고,
-- 행 단위 접근 정책(RLS)과 트리거가 로그인 세션의 사용자로만 쓰고 읽게 한다.
-- 화면은 쓰기마다 ‘작성을 시작한 계정’(owner_id)을 함께 보낸다. 이 값은 소유권을 주지 않고, 요청을 인증한 계정(auth.uid())과
-- 다르면 쓰기를 거절하는 데만 쓴다(계정 전환 중 A가 쓴 내용이 B의 세션으로 나가 B 소유로 기록되는 것을 막음). 생략하면 거절한다(기본값 없음).
-- 국가 코드는 팀 DB 규칙의 ISO 2글자 대문자(SG, FR)를 쓴다. 제품은 /api/products의 code로 가리킨다.

-- 진행 초안: 사용자 × 제품코드 × 수출국마다 1개. 화면이 자동으로 덮어쓴다.
create table public.regulation_review_drafts (
  owner_id uuid not null references auth.users (id) on delete cascade,
  product_code text not null check (char_length(product_code) between 1 and 200),
  country_code text not null check (country_code in ('SG', 'FR')),
  draft jsonb not null check (jsonb_typeof(draft) = 'object' and pg_column_size(draft) <= 262144),
  draft_version integer not null default 1 check (draft_version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner_id, product_code, country_code)
);

-- 저장한 검토 결과: ‘검토 결과 저장’을 누를 때마다 1건. 저장 당시 화면 값(스냅샷)을 그대로 두고 수정하지 않는다.
-- request_id: 화면이 저장 요청 1번마다 만드는 ID. 같은 요청의 중복 전송·재시도는 같은 행이 된다.
create table public.regulation_review_results (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  request_id uuid not null,
  product_code text not null check (char_length(product_code) between 1 and 200),
  product_name text not null check (char_length(product_name) between 1 and 300),
  country_code text not null check (country_code in ('SG', 'FR')),
  pending_count integer not null check (pending_count >= 0),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object' and pg_column_size(snapshot) <= 524288),
  snapshot_version integer not null default 1 check (snapshot_version >= 1),
  saved_at timestamptz not null default now(),
  unique (owner_id, request_id)
);
create index regulation_review_results_owner_saved on public.regulation_review_results (owner_id, saved_at desc);

-- 소유자·시각은 서버가 정한다. owner_id가 로그인 사용자와 다르면 거절하고(42501), 시각은 현재 시각으로 바꾼다.
-- 초안을 고칠 때 소유자·제품·국가는 바꿀 수 없다.
create function public.regulation_review_draft_stamp()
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
    new.product_code := old.product_code;
    new.country_code := old.country_code;
    new.created_at := old.created_at;
    -- 같은 페이지(client)가 보낸 초안이 순서가 바뀌어 도착하면(페이지를 떠날 때의 요청과 보내던 요청) 예전 순번은 무시하고 기존 초안을 둔다.
    if jsonb_typeof(new.draft -> 'seq') = 'number' and jsonb_typeof(old.draft -> 'seq') = 'number'
      and new.draft ->> 'client' is not distinct from old.draft ->> 'client'
      and (new.draft ->> 'seq')::numeric < (old.draft ->> 'seq')::numeric then
      new.draft := old.draft;
      new.draft_version := old.draft_version;
      new.updated_at := old.updated_at;
      return new;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger regulation_review_drafts_stamp before insert or update on public.regulation_review_drafts
  for each row execute function public.regulation_review_draft_stamp();

create function public.regulation_review_result_stamp()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if auth.uid() is null then
    raise exception 'login required' using errcode = '42501';
  end if;
  if new.owner_id is distinct from auth.uid() then
    raise exception 'owner mismatch' using errcode = '42501';
  end if;
  new.saved_at := now();
  return new;
end;
$$;
create trigger regulation_review_results_stamp before insert on public.regulation_review_results
  for each row execute function public.regulation_review_result_stamp();

-- 권한: 로그인 사용자(authenticated)만, 필요한 동작만. 비로그인(anon)은 접근하지 않는다.
-- 초안은 읽기·추가·고치기(‘새 검토 시작’도 같은 행을 덮어쓴다), 결과는 읽기·추가만(고치기·지우기 없음 → 과거 결과가 바뀌지 않는다).
-- 삭제(초안·결과)는 이번 화면에 없어 권한을 주지 않는다. 계정이 지워지면 외래키로 함께 지워진다.
revoke all on public.regulation_review_drafts, public.regulation_review_results from public, anon, authenticated, service_role;
grant select, insert on public.regulation_review_drafts to authenticated;
-- 화면은 upsert(insert … on conflict do update)로 저장하므로 보낸 칸(소유자·제품·국가 포함)이 모두 갱신 대상에 들어간다.
-- 제품·국가는 트리거가 기존 값으로 되돌리고, 소유자는 로그인 사용자와 같을 때만 통과한다.
grant update (owner_id, product_code, country_code, draft, draft_version) on public.regulation_review_drafts to authenticated;
grant select on public.regulation_review_results to authenticated;
grant insert (owner_id, request_id, product_code, product_name, country_code, pending_count, snapshot, snapshot_version)
  on public.regulation_review_results to authenticated;
revoke all on function public.regulation_review_draft_stamp(), public.regulation_review_result_stamp()
  from public, anon, authenticated, service_role;

alter table public.regulation_review_drafts enable row level security;
alter table public.regulation_review_results enable row level security;

create policy regulation_review_drafts_own_select on public.regulation_review_drafts
  for select to authenticated using (owner_id = (select auth.uid()));
create policy regulation_review_drafts_own_insert on public.regulation_review_drafts
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy regulation_review_drafts_own_update on public.regulation_review_drafts
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create policy regulation_review_results_own_select on public.regulation_review_results
  for select to authenticated using (owner_id = (select auth.uid()));
create policy regulation_review_results_own_insert on public.regulation_review_results
  for insert to authenticated with check (owner_id = (select auth.uid()));
