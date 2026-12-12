-- 국가별 판본과 품목분류 자료. 앱 서버가 필요한 자료만 읽으며 원본 일괄 조회는 공개하지 않는다.
create table public.regulation_reference_data (
  country_code text not null check (country_code in ('sg', 'fr')),
  reference_key text not null check (length(reference_key) > 0),
  payload jsonb not null check (jsonb_typeof(payload) in ('object', 'array')),
  primary key (country_code, reference_key)
);

alter table public.regulation_reference_data enable row level security;
revoke all on public.regulation_reference_data from public, anon, authenticated, service_role;
grant select on public.regulation_reference_data to service_role;
