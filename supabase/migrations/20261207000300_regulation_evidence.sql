-- 식품 규제 탭 ③ 체크리스트: 서류별 증빙 파일(로그인 사용자 개인 자료).
-- 앞선 20261204001000_regulation_reviews.sql과 같은 원칙을 따른다.
--   - 소유자는 로그인 세션의 사용자(auth.uid())다. 화면이 보낸 owner_id는 소유권을 주지 않고, 다르면 거절하는 데만 쓴다.
--   - 본인 행·본인 파일만 읽고 추가한다. 고치기·지우기 권한은 없다. 교체는 새 파일 한 건 추가이고, 저장한 검토 결과가 가리키는
--     예전 파일은 그대로 남아 이력에서 계속 열린다.
--   - 국가 코드는 ISO 2글자 대문자(SG, FR), 제품은 /api/products의 code.
-- 파일: 비공개 버킷 regulation_evidence, 경로 ‘<사용자 ID>/<파일 ID>’(원래 파일명은 경로에 넣지 않는다). 10MB 이하, PDF·이미지·XLSX·DOCX.
-- 적용 순서: 20261204001000_regulation_reviews.sql 다음. 이 파일 하나로 버킷·테이블·트리거·권한·정책을 함께 만든다.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('regulation_evidence', 'regulation_evidence', false, 10485760, array[
  'application/pdf', 'image/png', 'image/jpeg', 'image/webp',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- 증빙 연결 정보: 파일 한 개마다 1행. id는 화면이 파일을 고를 때 만든 UUID(다시 시도해도 같다 → 중복 없음).
-- doc_key: 행·서류 식별자(ci, sfa_meat_fat:meat_fat_flow_chart …), entry: 대상 범위까지 붙은 기록(‘준비 완료’ 체크와 같은 값).
-- 제품·국가·entry가 모두 같아야 같은 서류의 증빙이다. 지금 증빙은 그중 마지막 행이다.
create table public.regulation_evidence_files (
  id uuid primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  product_code text not null check (char_length(product_code) between 1 and 200),
  country_code text not null check (country_code in ('SG', 'FR')),
  doc_key text not null check (doc_key ~ '^[a-z0-9_]{1,40}(:[a-z0-9_]{1,40})?$'),
  entry text not null check (entry ~ '^[a-z0-9_]{1,40}(:[a-z0-9_]{1,40})?(@[a-z0-9]{1,16})?$' and split_part(entry, '@', 1) = doc_key),
  object_path text not null unique,
  file_name text not null check (char_length(file_name) between 1 and 200),
  mime_type text not null check (mime_type in (
    'application/pdf', 'image/png', 'image/jpeg', 'image/webp',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document')),
  size_bytes bigint not null check (size_bytes between 1 and 10485760),
  created_at timestamptz not null default now()
);
create index regulation_evidence_files_owner_product on public.regulation_evidence_files (owner_id, product_code, country_code, entry, created_at);

-- 소유자·경로·시각은 서버가 정한다. 경로는 ‘<소유자>/<id>’여야 하고, 그 파일이 버킷에 먼저 올라가 있어야 한다(빈 연결 정보 방지).
create function public.regulation_evidence_stamp()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if auth.uid() is null then
    raise exception 'login required' using errcode = '42501';
  end if;
  if new.owner_id is distinct from auth.uid() then
    raise exception 'owner mismatch' using errcode = '42501';
  end if;
  if new.object_path is distinct from (new.owner_id::text || '/' || new.id::text) then
    raise exception 'object path mismatch' using errcode = '22023';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'regulation_evidence' and o.name = new.object_path) then
    raise exception 'object missing' using errcode = '22023';
  end if;
  new.created_at := now();
  return new;
end;
$$;
create trigger regulation_evidence_files_stamp before insert on public.regulation_evidence_files
  for each row execute function public.regulation_evidence_stamp();

revoke all on public.regulation_evidence_files from public, anon, authenticated, service_role;
grant select on public.regulation_evidence_files to authenticated;
grant insert (id, owner_id, product_code, country_code, doc_key, entry, object_path, file_name, mime_type, size_bytes)
  on public.regulation_evidence_files to authenticated;
revoke all on function public.regulation_evidence_stamp() from public, anon, authenticated, service_role;

alter table public.regulation_evidence_files enable row level security;
create policy regulation_evidence_files_own_select on public.regulation_evidence_files
  for select to authenticated using (owner_id = (select auth.uid()));
create policy regulation_evidence_files_own_insert on public.regulation_evidence_files
  for insert to authenticated with check (owner_id = (select auth.uid()));

-- 버킷 파일 권한: 로그인 사용자가 자기 폴더(첫 경로 = 자기 사용자 ID)에만 올리고 읽는다. 고치기(덮어쓰기)·지우기 정책은 두지 않는다.
create policy regulation_evidence_objects_own_select on storage.objects
  for select to authenticated
  using (bucket_id = 'regulation_evidence' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy regulation_evidence_objects_own_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'regulation_evidence' and (storage.foldername(name))[1] = (select auth.uid())::text);
