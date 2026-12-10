-- ============================================================================
-- [실행하지 않은 초안 v2] 라벨 현지 사업자 — 기업 공용 목록 (2026-12-08, 박진혁)
--
-- * v1(12/7)은 개인 계정별 소유 구조였다. 유정현 답변("혜윰 직원이 다음 라벨에서도 다시 선택할 수 있도록 기업 공용 목록")에 맞춰 기업 단위로 바꿨다.
-- * supabase/migrations/ 에 넣지 않았다. 어떤 환경에서도 실행되지 않으며 팀 개발 DB를 바꾸지 않는다. 적용은 유정현·채주현이 권한·SQL을 검토한 뒤 유정현이 한다(docs/db_rules.md 절차).
-- * 라벨 앱 코드는 services/supabase_party_repository.ts. 이 SQL이 적용되기 전까지 앱은 모의 DB(tests/helpers/fake_supabase.mjs)로만 검증되며, 실제 기업 계정 간 공유는 적용 이후 검증한다.
--
-- ── 전제조건(적용 전에 계정·기업 담당이 정해야 함) ───────────────────────────────
--  현재 프로젝트에는 기업·직원 소속을 확인하는 구조가 없다(로그인은 Supabase Auth, 소속 표시는 사용자 메타데이터 `team`일 뿐이고 사용자가 고칠 수 있는 값이라 권한 근거로 쓰면 안 된다).
--  이 초안은 아래 "조직·구성원 표"가 있다고 가정한다. 이 표는 DB 관리자만 채운다(사용자 정책 없음 = 사용자가 자기 소속을 만들거나 바꿀 수 없음). 구조·이름은 협의 대상이다.
--  소속이 정해지지 않으면 안전하지 않은 임시 정책(예: 모든 로그인 사용자 공개)을 쓰지 않고 이 파일을 적용하지 않는다.
-- ============================================================================

-- ── [전제조건] 조직·구성원(제안, 계정 담당 확인 전 적용 금지) ─────────────────────
create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 200),
  created_at timestamptz not null default now()
);
create table if not exists public.organization_members (
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'active', 'disabled')),   -- 승인된(active) 직원만 공용 목록을 쓴다
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
-- 사용자 정책을 만들지 않는다: 일반 사용자는 읽기·쓰기 모두 못 한다(아래 함수만 읽는다).

-- 로그인 사용자의 "승인된 단일 기업". 없거나(미소속·미승인) 둘 이상이면 거절한다. 기업 ID는 클라이언트가 보내지 않고 여기서만 정해진다.
create or replace function public.label_current_org_id() returns uuid
language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare v_count integer; v_org uuid;
begin
  if auth.uid() is null then raise exception 'login required' using errcode = '42501'; end if;
  select count(*), min(m.org_id::text)::uuid into v_count, v_org
    from public.organization_members m where m.user_id = auth.uid() and m.status = 'active';
  if v_count <> 1 then raise exception 'organization membership required' using errcode = '42501'; end if;
  return v_org;
end $$;
create or replace function public.label_is_org_member(p_org uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select exists (select 1 from public.organization_members m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active');
$$;

-- ── 사업자 판정 지문·소재국 규칙(라벨 앱 services/local_party_store.ts·label_output.ts와 같은 규칙) ──────────────
-- 지문 = 수출국|소재국 코드|정규화한 이름|정규화한 주소(대소문자·공백·쉼표·마침표·하이픈 차이는 무시, 역할은 제외). 앱의 지문은 화면 표시용이고 중복 판정은 항상 DB 지문이 한다.
create or replace function public.label_party_loose(p text) returns text language sql immutable as $$
  select btrim(regexp_replace(lower(regexp_replace(normalize(coalesce(p, ''), NFKC), '[\x01-\x1f\x7f]', ' ', 'g')), '[\s,.\-·]+', ' ', 'g'));
$$;
create or replace function public.label_party_fingerprint(p_label_country text, p_country_code text, p_name text, p_address text) returns text
language sql immutable as $$
  select lower(p_label_country) || '|' || upper(btrim(p_country_code)) || '|' || public.label_party_loose(p_name) || '|' || public.label_party_loose(p_address);
$$;
-- 프랑스 = EU 회원국 코드, 싱가포르 = SG, 한국 주소 제외.
create or replace function public.label_local_party_eligible(p_label_country text, p_country_code text, p_address text) returns boolean
language sql immutable as $$
  select (case p_label_country
            when 'FR' then p_country_code in ('AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','GR','HU','IE','IT','LV','LT','LU','MT','NL','PL','PT','RO','SK','SI','ES','SE')
            when 'SG' then p_country_code = 'SG'
            else false end)
         and p_address !~* '(대한민국|서울|\m(south korea|republic of korea|korea|seoul)\M)';
$$;

-- ── 기업 공용 사업자 ─────────────────────────────────────────────────────────────
create table if not exists public.label_local_parties (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations (id) on delete restrict,
  label_country text not null check (label_country in ('FR', 'SG')),          -- 라벨 수출국(국가별 조회). 새 수출국은 값과 규칙을 사람이 추가한다.
  country_code  text not null check (country_code ~ '^[A-Z]{2}$'),            -- 사업자 소재국(ISO 3166-1 alpha-2). 앱의 ISO 목록과 같은 목록으로 앱이 먼저 검증
  default_role  text not null default '' check (default_role in ('', 'importer', 'food_business_operator', 'distributor', 'agent')),
  name          text not null check (char_length(name) between 1 and 120),
  address       text not null check (char_length(address) between 1 and 300),
  fingerprint   text not null,
  created_by    uuid not null references auth.users (id),
  updated_by    uuid not null references auth.users (id),
  last_used_by  uuid not null references auth.users (id),
  use_count     integer not null default 1 check (use_count >= 1),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  last_used_at  timestamptz not null default now(),
  constraint label_local_parties_unique unique (org_id, label_country, fingerprint),     -- 기업 단위 중복 저장·동시 등록 방지
  constraint label_local_parties_eligible check (public.label_local_party_eligible(label_country, country_code, address)),
  constraint label_local_parties_role_country check (
    (label_country = 'FR' and default_role in ('', 'importer', 'food_business_operator')) or
    (label_country = 'SG' and default_role in ('', 'importer', 'distributor', 'agent')))
);
create index if not exists label_local_parties_org_country_idx on public.label_local_parties (org_id, label_country, last_used_at desc);

alter table public.label_local_parties enable row level security;
revoke all on public.label_local_parties from anon, authenticated;
grant select on public.label_local_parties to authenticated;
-- 같은 기업의 승인된 직원만 조회. 다른 기업 직원·미인증은 0건. 직접 쓰기 정책은 만들지 않는다(수정·삭제 권한은 팀 권한 체계 확정 전까지 부여하지 않음 — 쓰기는 아래 함수로만).
create policy label_local_parties_org_select on public.label_local_parties for select to authenticated using (public.label_is_org_member(org_id));

-- 사업자 등록·재사용: 기업은 DB가 정하고(label_current_org_id), 지문도 DB가 만든다. 같은 사업자면 새 행을 만들지 않고 사용 기록(마지막 사용 시각·사용자·횟수)만 갱신한다.
-- 이미 있는 사업자의 이름·주소·기본 역할은 라벨에서 썼다는 이유로 바꾸지 않는다(다른 직원의 업무에 영향). 라벨별 역할 변경은 라벨 저장본에만 남는다.
create or replace function public.label_party_use(p_owner_id uuid, p_label_country text, p_country_code text, p_role text, p_name text, p_address text)
returns table (id uuid, created boolean)
language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_org uuid; v_name text; v_address text; v_role text; v_fp text;
begin
  -- 요청을 보낸 계정(p_owner_id)과 지금 인증된 계정이 다르면(저장 도중 계정 전환) 거절한다. 권한을 주는 값이 아니라 거절 조건으로만 쓴다.
  if p_owner_id is distinct from auth.uid() then raise exception 'owner mismatch' using errcode = '42501'; end if;
  v_org := public.label_current_org_id();          -- 미인증·미소속·미승인이면 42501
  v_name := btrim(regexp_replace(normalize(coalesce(p_name, ''), NFKC), '[\x01-\x1f\x7f\s]+', ' ', 'g'));
  v_address := btrim(regexp_replace(normalize(coalesce(p_address, ''), NFKC), '[\x01-\x1f\x7f\s]+', ' ', 'g'));
  v_role := case when p_role in ('importer', 'food_business_operator', 'distributor', 'agent') then p_role else '' end;
  if v_role = 'food_business_operator' and p_label_country <> 'FR' then v_role := ''; end if;
  if v_role in ('distributor', 'agent') and p_label_country <> 'SG' then v_role := ''; end if;
  v_fp := public.label_party_fingerprint(p_label_country, p_country_code, v_name, v_address);
  return query
    with up as (
      insert into public.label_local_parties as t (org_id, label_country, country_code, default_role, name, address, fingerprint, created_by, updated_by, last_used_by)
      values (v_org, p_label_country, upper(btrim(p_country_code)), v_role, v_name, v_address, v_fp, auth.uid(), auth.uid(), auth.uid())
      on conflict (org_id, label_country, fingerprint)
      do update set last_used_at = now(), last_used_by = auth.uid(), use_count = t.use_count + 1
      returning t.id as row_id, (t.xmax = 0) as row_created)
    select up.row_id, up.row_created from up;
end $$;
revoke all on function public.label_party_use(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.label_party_use(uuid, text, text, text, text, text) to authenticated;
