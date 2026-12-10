-- CoA 번역 탭: 원본·번역본을 혜윰 팀원이 함께 쓰는 저장소 (초안, 2026-12-08).
-- 협의(유정현·주상준, 2026-12-08):
--   - 같은 혜윰 팀원은 모두 CoA 원본·번역본을 열고 고치고 지울 수 있다(원본 파일 교체 포함). 관리자·팀원 구분은 없다.
--   - 고친 사람·시각, 지운 사람·시각을 남긴다. 지우기는 실제로 지우지 않고 삭제 표시만 한다(deleted_at). 표시를 지우면 복구된다.
--   - 원본 파일은 지우거나 덮어쓰지 않는다. 교체는 새 파일 한 건 추가이고 예전 파일은 남는다 → 삭제한 CoA를 복구하면 첨부파일도 그대로 열린다.
--   - 검수 완료 뒤 번역 내용을 고치거나 원본 파일을 바꾸면 기존 검수 기록(coa_reviews)은 남기고 번역본은 '재검수 필요'(needs_rereview)가 된다.
--     삭제 표시해 둔 번역본도 같다(복구해도 옛 검수 완료가 살아나지 않음). 고친 사람은 승인자가 되지 않는다.
--   - 검수 완료는 coa_approve_translation() 함수로만 한다. 번역본 표를 직접 고쳐 '검수 완료'로 만들 수 없다 (PR #44 리뷰).
--   - 원본 등록·파일 교체는 coa_register_original()·coa_replace_original_file() 함수로 한 번에 한다.
--     중간에 실패(같은 파일 중복 등)하면 원본·파일 기록이 하나도 남지 않는다 (PR #44 리뷰: 전에는 빈 원본이 남았다).
--   - HOME '이어서 할 작업'은 따로 저장하지 않고 이 표에서 계산한다.
-- 팀원 판별: Supabase 계정의 app_metadata.eyum_member = true (관리자만 바꿀 수 있는 칸, 제품 탭의 app_metadata.product_writer와 같은 방식).
--   표시 이름·지정 절차는 협의 필요. HOME 일정·메모 마이그레이션도 같은 함수(is_eyum_member)를 쓴다.
-- 파일: 비공개 버킷 coa_files, 경로 '<원본 ID>/<파일 ID>'(원래 파일명은 경로에 넣지 않는다). 20MB 이하,
--   PDF·이미지(PNG·JPG·WEBP)·Word(.docx)·Excel(.xlsx)·TXT·CSV. 버킷 설정은 정현님이 준비하는 공간과 맞춰 조정한다.
-- 사람 열(created_by 등)은 로그인 사용자 ID(auth.users)다. 화면에 보일 이름은 계정 정보(user_metadata의 이름)에서 읽는다.
-- 시각·사람 열은 서버(트리거)가 정한다. 화면이 보낸 값은 쓰지 않는다.

-- 팀원 여부 ------------------------------------------------------------------------------------------
-- HOME 마이그레이션(20261208000200_home_shared_events_notes.sql)에도 같은 내용이 있어, 어느 쪽이 먼저 적용돼도 되게 create or replace
create or replace function public.is_eyum_member()
returns boolean language sql stable set search_path = pg_catalog, public as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'eyum_member') = 'true', false)
$$;
revoke all on function public.is_eyum_member() from public, anon;
grant execute on function public.is_eyum_member() to authenticated;

-- 파일 보관 공간 --------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('coa_files', 'coa_files', false, 20971520, array[
  'application/pdf', 'image/png', 'image/jpeg', 'image/webp',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain', 'text/csv'
])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- 원본 성적서 ----------------------------------------------------------------------------------------
-- 국가와 무관하게 한 번만 등록한다. 지금 파일은 current_file_id(파일 기록은 coa_files에 쌓인다).
create table public.coa_originals (
  id uuid primary key,
  product_code text not null check (char_length(product_code) between 1 and 200),
  -- 등록할 때 보인 제품 이름(표시용). 제품은 product_code로 가리킨다
  product_name text not null default '' check (char_length(product_name) <= 200),
  title text not null check (char_length(title) between 1 and 200),
  current_file_id uuid,
  -- 지금 파일의 SHA-256 (같은 파일 중복 등록 막기, 트리거가 채움)
  file_hash text check (file_hash ~ '^[0-9a-f]{64}$'),
  pages integer check (pages between 1 and 2000),
  -- 글자층이 없어 읽지 못한 PDF 쪽 (이미지 쪽)
  missing_pages integer[] not null default '{}',
  read_version integer not null default 1 check (read_version >= 1),
  -- 언어 코드(ISO 639-1 두 글자) / unknown / 목록에 없어 직접 적은 언어 'x:이름'
  source_lang text not null default 'unknown' check (source_lang ~ '^([a-z]{2}|unknown|x:.{1,40})$'),
  lang_by text not null default 'rule' check (lang_by in ('rule', 'ai', 'person')),
  read_status text not null check (read_status in ('extracted', 'ocr_required', 'failed')),
  read_method text check (read_method in ('pdf_text', 'office_text', 'plain_text', 'ai_ocr', 'manual')),
  read_note text not null default '' check (char_length(read_note) <= 1000),
  -- 파일에서 읽어 낸 글자 (원본 파일 대조 기준). 이미지 원본은 null
  source_text text check (char_length(source_text) <= 1000000),
  lot_no text check (char_length(lot_no) <= 100),
  note text not null default '' check (char_length(note) <= 2000),
  pinned boolean not null default false,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_by uuid not null references auth.users (id),
  updated_at timestamptz not null default now(),
  deleted_by uuid references auth.users (id),
  deleted_at timestamptz,
  check ((deleted_at is null) = (deleted_by is null))
);
create unique index coa_originals_live_hash on public.coa_originals (file_hash) where deleted_at is null and file_hash is not null;
create index coa_originals_live_recent on public.coa_originals (updated_at desc) where deleted_at is null;

-- 원본 파일 (쌓기만 한다: 교체는 새 행, 고치기·지우기 없음) -------------------------------------------------
create table public.coa_files (
  id uuid primary key,
  original_id uuid not null references public.coa_originals (id) on delete restrict,
  object_path text not null unique,
  file_name text not null check (char_length(file_name) between 1 and 200),
  mime_type text not null check (mime_type in (
    'application/pdf', 'image/png', 'image/jpeg', 'image/webp',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/plain', 'text/csv')),
  size_bytes bigint not null check (size_bytes between 1 and 20971520),
  file_hash text not null check (file_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);
create index coa_files_original on public.coa_files (original_id, created_at);

alter table public.coa_originals
  add constraint coa_originals_current_file foreign key (current_file_id) references public.coa_files (id);

-- 번역본 (원본 하나에 언어별로 하나) ----------------------------------------------------------------------
create table public.coa_translations (
  id uuid primary key,
  original_id uuid not null references public.coa_originals (id) on delete restrict,
  target_lang text not null check (target_lang ~ '^([a-z]{2}|x:.{1,40})$'),
  -- 사용 국가 (ISO 2글자, 고르지 않았으면 null)
  country_code text check (country_code ~ '^[A-Z]{2}$'),
  label text not null default '' check (char_length(label) <= 200),
  note text not null default '' check (char_length(note) <= 2000),
  -- 검수 완료 때 원본과 직접 대조했다고 확인한 이미지 쪽
  pages_confirmed integer[] not null default '{}',
  -- 번역 칸(문단·표·서명 칸, 칸 이미지·펜 그림 포함). 형식은 화면 코드(coa_document.ts DocBlock)와 같다
  blocks jsonb not null check (jsonb_typeof(blocks) = 'array'),
  -- 임시 저장 / 검수 대기 / 보완 필요 / 검수 완료 / 재검수 필요
  status text not null default 'draft' check (status in ('draft', 'review', 'needs_fix', 'approved', 'needs_rereview')),
  -- 재검수 필요가 된 까닭: 번역 내용을 고침 / 원본 파일을 바꿈
  rereview_reason text check (rereview_reason in ('translation_edited', 'original_replaced')),
  ai_model text check (char_length(ai_model) <= 100),
  -- 처음 저장한 뒤 번역 내용을 고친 마지막 시각 (보관함 '수정' 표시)
  edited_at timestamptz,
  -- 마지막 검수 완료 (재검수 필요·임시 저장이 되어도 남는다. 검수 기록 전체는 coa_reviews)
  approved_by uuid references auth.users (id),
  approved_at timestamptz,
  -- 화면의 작업 기록(저장·상태 바꿈 등). 검수 기록은 coa_reviews가 기준이다
  history jsonb not null default '[]' check (jsonb_typeof(history) = 'array'),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_by uuid not null references auth.users (id),
  updated_at timestamptz not null default now(),
  deleted_by uuid references auth.users (id),
  deleted_at timestamptz,
  check ((deleted_at is null) = (deleted_by is null)),
  check ((status = 'needs_rereview') = (rereview_reason is not null))
);
create unique index coa_translations_live_lang on public.coa_translations (original_id, target_lang) where deleted_at is null;
create index coa_translations_live_recent on public.coa_translations (updated_at desc) where deleted_at is null;

-- 검수 기록 (검수 완료할 때마다 한 행, 쌓기만 한다) ---------------------------------------------------------
-- 그때의 번역 내용·원본 파일을 함께 남겨, 뒤에 고치거나 원본을 바꿔도 무엇을 검수했는지 알 수 있다.
create table public.coa_reviews (
  id bigint generated always as identity primary key,
  translation_id uuid not null references public.coa_translations (id) on delete restrict,
  original_id uuid not null references public.coa_originals (id) on delete restrict,
  file_id uuid references public.coa_files (id),
  target_lang text not null,
  blocks jsonb not null,
  pages_confirmed integer[] not null default '{}',
  approved_by uuid not null references auth.users (id),
  approved_at timestamptz not null default now()
);
create index coa_reviews_translation on public.coa_reviews (translation_id, approved_at);

-- 트리거: 사람·시각·삭제 표시 ----------------------------------------------------------------------------
-- 삭제 표시: deleted_at을 채워 보내면 지금 사람·시각으로, 비워 보내면 복구(둘 다 비움), 그대로면 이전 값 유지
create function public.coa_stamp_row()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if auth.uid() is null then
    raise exception 'login required' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
    new.deleted_by := null;
    new.deleted_at := null;
  else
    new.id := old.id;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    if new.deleted_at is null then
      new.deleted_by := null;
    elsif old.deleted_at is null then
      new.deleted_by := auth.uid();
      new.deleted_at := now();
    else
      new.deleted_by := old.deleted_by;
      new.deleted_at := old.deleted_at;
    end if;
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;

-- 원본: 지금 파일은 이 원본의 파일이어야 하고, 지문을 함께 옮긴다
create function public.coa_original_file_check()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
declare
  hash text;
begin
  if new.current_file_id is null then
    if tg_op = 'UPDATE' and old.current_file_id is not null then
      raise exception 'file cannot be removed' using errcode = '22023';
    end if;
    new.file_hash := null;
    return new;
  end if;
  if tg_op = 'INSERT' or new.current_file_id is distinct from old.current_file_id then
    select f.file_hash into hash from public.coa_files f where f.id = new.current_file_id and f.original_id = new.id;
    if hash is null then
      raise exception 'file does not belong to this original' using errcode = '22023';
    end if;
    new.file_hash := hash;
  else
    new.file_hash := old.file_hash;
  end if;
  return new;
end;
$$;

-- 원본 파일을 바꾸면(처음 연결은 제외) 그 원본의 검수 완료 번역본을 '재검수 필요'로.
-- 삭제 표시한 번역본도 바꾼다 (PR #44 리뷰: 지워 둔 동안 원본을 바꾸고 복구하면 옛 검수 완료가 남았다. 삭제 표시는 그대로 둔다)
-- 팀원에게 주지 않은 열(rereview_reason)을 고치므로 서버 권한으로 실행한다 (고친 사람·시각은 번역본 트리거가 로그인 사용자로 남김)
create function public.coa_original_replaced()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if old.current_file_id is not null and new.current_file_id is distinct from old.current_file_id then
    update public.coa_translations
      set status = 'needs_rereview', rereview_reason = 'original_replaced'
      where original_id = new.id and status = 'approved';
  end if;
  return null;
end;
$$;

-- 파일: 올린 사람·시각, 경로 '<원본>/<파일>', 버킷에 먼저 올라가 있어야 한다
create function public.coa_file_stamp()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if auth.uid() is null then
    raise exception 'login required' using errcode = '42501';
  end if;
  if new.object_path is distinct from (new.original_id::text || '/' || new.id::text) then
    raise exception 'object path mismatch' using errcode = '22023';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'coa_files' and o.name = new.object_path) then
    raise exception 'object missing' using errcode = '22023';
  end if;
  new.created_by := auth.uid();
  new.created_at := now();
  return new;
end;
$$;

-- 번역본: 원본·언어는 바꾸지 않는다. 고친 시각, 검수 완료, 재검수 필요를 정한다
-- 검수 완료는 coa_approve_translation()만 찍는다 (그 함수는 서버 권한으로 실행돼 current_user가 로그인 역할이 아니고,
-- 이번 거래에서 그 번역본 ID를 eyum.coa_approve에 적는다). 화면이 표를 직접 고친 저장은 (PR #44 리뷰)
--   - '검수 완료'로 바꿀 수 없다 (거절)
--   - 검수 완료본의 번역(blocks)을 바꾸면 보낸 상태와 상관없이 '재검수 필요'. 고친 사람은 승인자가 되지 않는다
--   - 쪽 대조 확인(pages_confirmed)은 바꿀 수 없다 (검수 완료 함수가 정한다)
-- 복구(삭제 표시 해제)할 때 검수 완료본이면, 마지막 검수 때의 원본 파일이 지금 파일과 다른지 다시 본다 (다르면 재검수 필요)
create function public.coa_translation_review_state()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
declare
  direct boolean := current_user in ('authenticated', 'anon');
  edited boolean := tg_op = 'UPDATE' and new.blocks is distinct from old.blocks;
  restored boolean := tg_op = 'UPDATE' and old.deleted_at is not null and new.deleted_at is null;
  approving boolean := not direct and new.status = 'approved' and coalesce(current_setting('eyum.coa_approve', true), '') = new.id::text;
  reviewed_file uuid;
  current_file uuid;
begin
  if tg_op = 'UPDATE' then
    new.original_id := old.original_id;
    new.target_lang := old.target_lang;
    new.edited_at := case when edited then now() else old.edited_at end;
  else
    new.edited_at := null;
  end if;
  if not approving then
    new.pages_confirmed := case when tg_op = 'UPDATE' then old.pages_confirmed else '{}' end;
    if new.status = 'approved' and (tg_op = 'INSERT' or old.status <> 'approved') then
      raise exception 'approve with coa_approve_translation()' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and old.status = 'approved' and edited then
      new.status := 'needs_rereview';
      new.rereview_reason := 'translation_edited';
    end if;
  end if;
  if restored and new.status = 'approved' and not approving then
    select r.file_id into reviewed_file from public.coa_reviews r where r.translation_id = new.id order by r.approved_at desc, r.id desc limit 1;
    select o.current_file_id into current_file from public.coa_originals o where o.id = new.original_id;
    if reviewed_file is distinct from current_file then
      new.status := 'needs_rereview';
      new.rereview_reason := 'original_replaced';
    end if;
  end if;
  if approving then
    new.approved_by := auth.uid();
    new.approved_at := now();
  elsif tg_op = 'UPDATE' then
    new.approved_by := old.approved_by;
    new.approved_at := old.approved_at;
  else
    new.approved_by := null;
    new.approved_at := null;
  end if;
  if new.status = 'needs_rereview' then
    new.rereview_reason := coalesce(new.rereview_reason, case when tg_op = 'UPDATE' then old.rereview_reason end, 'translation_edited');
  else
    new.rereview_reason := null;
  end if;
  return new;
end;
$$;

-- 검수 완료가 새로 찍히면 그때의 내용·원본 파일을 검수 기록에 남긴다 (화면은 이 표에 직접 쓰지 않는다)
create function public.coa_translation_log_review()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if new.status = 'approved' and (tg_op = 'INSERT' or new.approved_at is distinct from old.approved_at) then
    insert into public.coa_reviews (translation_id, original_id, file_id, target_lang, blocks, pages_confirmed, approved_by, approved_at)
    select new.id, new.original_id, o.current_file_id, new.target_lang, new.blocks, new.pages_confirmed, new.approved_by, new.approved_at
    from public.coa_originals o where o.id = new.original_id;
  end if;
  return null;
end;
$$;

-- 검수 완료 (화면의 [검수 완료]): 그때의 번역 칸·쪽 대조 확인을 저장하고 승인자·시각을 지금 사람으로 찍는다.
-- p_file_id = 검수한 사람이 화면에서 대조한 원본 파일(열 때 읽은 current_file_id). 그사이 다른 사람이 원본 파일을 바꿨으면 거절한다
-- (PR #44 2차 리뷰: 교체 전 화면에서 승인하면 새 파일에 옛 검수 결과가 붙었음). 원본 행을 잠가 검수 완료와 교체가 엇갈리지 않게 한다.
-- 지운 번역본·지운 원본의 번역본은 검수 완료할 수 없다. 처음 저장이면 먼저 임시 저장(insert)한 뒤 부른다.
create function public.coa_approve_translation(p_id uuid, p_blocks jsonb, p_file_id uuid, p_pages_confirmed integer[] default '{}', p_history jsonb default null)
returns timestamptz language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  t public.coa_translations%rowtype;
  o public.coa_originals%rowtype;
  stamped timestamptz;
begin
  if auth.uid() is null or not public.is_eyum_member() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_blocks is null or jsonb_typeof(p_blocks) <> 'array' then
    raise exception 'blocks must be an array' using errcode = '22023';
  end if;
  if p_history is not null and jsonb_typeof(p_history) <> 'array' then
    raise exception 'history must be an array' using errcode = '22023';
  end if;
  select * into t from public.coa_translations where id = p_id for update;
  if not found or t.deleted_at is not null then
    raise exception 'translation not found' using errcode = 'P0002';
  end if;
  select * into o from public.coa_originals x where x.id = t.original_id for share;
  if o.deleted_at is not null then
    raise exception 'original deleted' using errcode = 'P0002';
  end if;
  if p_file_id is null or o.current_file_id is distinct from p_file_id then
    raise exception 'original file changed' using errcode = '40001', hint = 'reload the original and review again';
  end if;
  perform set_config('eyum.coa_approve', p_id::text, true);
  update public.coa_translations
    set blocks = p_blocks, pages_confirmed = coalesce(p_pages_confirmed, '{}'), status = 'approved', history = coalesce(p_history, history)
    where id = p_id
    returning approved_at into stamped;
  perform set_config('eyum.coa_approve', '', true);
  return stamped;
end;
$$;

-- 새 원본 등록: 원본 기록 + 파일 기록 + 지금 파일 연결을 한 거래로 (파일은 먼저 버킷 '<원본 ID>/<파일 ID>'에 올려 둔다).
-- 같은 파일(지문)의 원본이 이미 있으면 아무것도 남기지 않고 거절한다(23505, detail = 있는 원본 ID).
-- 로그인 사용자 권한으로 실행한다(security invoker) — 표 권한·행 보안이 그대로 걸린다.
create function public.coa_register_original(p_original jsonb, p_file jsonb)
returns uuid language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  o public.coa_originals%rowtype := jsonb_populate_record(null::public.coa_originals, p_original);
  file_id uuid := (p_file ->> 'id')::uuid;
  hash text := p_file ->> 'file_hash';
  existing uuid;
begin
  if o.id is null or file_id is null then
    raise exception 'original id and file id required' using errcode = '22023';
  end if;
  select x.id into existing from public.coa_originals x where x.file_hash = hash and x.deleted_at is null limit 1;
  if existing is not null then
    raise exception 'duplicate file' using errcode = '23505', detail = existing::text;
  end if;
  insert into public.coa_originals (id, product_code, product_name, title, pages, missing_pages, read_version, source_lang, lang_by,
    read_status, read_method, read_note, source_text, lot_no, note, pinned)
  values (o.id, o.product_code, coalesce(o.product_name, ''), o.title, o.pages, coalesce(o.missing_pages, '{}'), coalesce(o.read_version, 1),
    coalesce(o.source_lang, 'unknown'), coalesce(o.lang_by, 'rule'), o.read_status, o.read_method, coalesce(o.read_note, ''), o.source_text,
    o.lot_no, coalesce(o.note, ''), coalesce(o.pinned, false));
  insert into public.coa_files (id, original_id, object_path, file_name, mime_type, size_bytes, file_hash)
  values (file_id, o.id, o.id::text || '/' || file_id::text, p_file ->> 'file_name', p_file ->> 'mime_type', (p_file ->> 'size_bytes')::bigint, hash);
  -- 동시에 같은 파일을 등록하면 여기서 지문 중복(coa_originals_live_hash)으로 거절되고 위 두 기록도 함께 취소된다
  update public.coa_originals set current_file_id = file_id where id = o.id;
  return o.id;
end;
$$;

-- 원본 파일 교체: 파일 기록 추가 + 지금 파일 연결 + 새 파일에서 읽은 내용(p_read, 꼭 보냄)을 한 거래로.
-- 읽은 내용(쪽수·이미지 쪽·읽기 규칙 버전·추출 상태·방법·안내·원문·LOT·원본 언어)은 모두 새 파일 것으로 바꾼다. p_read에 없는 값은
-- 비우거나 처음 값(언어 unknown·자동)으로 — 이전 파일의 원문·LOT·추출 상태·언어가 남지 않게 (PR #44 2차 리뷰).
-- 지운 원본·같은 파일·다른 원본에 이미 있는 파일이면 아무것도 남기지 않고 거절한다. 검수 완료 번역본은 트리거가 재검수 필요로 바꾼다.
create function public.coa_replace_original_file(p_original_id uuid, p_file jsonb, p_read jsonb)
returns uuid language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  file_id uuid := (p_file ->> 'id')::uuid;
  hash text := p_file ->> 'file_hash';
  current_hash text;
  existing uuid;
  r public.coa_originals%rowtype := jsonb_populate_record(null::public.coa_originals, coalesce(p_read, '{}'));
begin
  if p_read is null or jsonb_typeof(p_read) <> 'object' or r.read_status is null then
    raise exception 'read result of the new file required' using errcode = '22023';
  end if;
  select x.file_hash into current_hash from public.coa_originals x where x.id = p_original_id and x.deleted_at is null;
  if not found then
    raise exception 'original not found' using errcode = 'P0002';
  end if;
  if current_hash = hash then
    raise exception 'same file' using errcode = '22023';
  end if;
  select x.id into existing from public.coa_originals x where x.file_hash = hash and x.deleted_at is null and x.id <> p_original_id limit 1;
  if existing is not null then
    raise exception 'duplicate file' using errcode = '23505', detail = existing::text;
  end if;
  insert into public.coa_files (id, original_id, object_path, file_name, mime_type, size_bytes, file_hash)
  values (file_id, p_original_id, p_original_id::text || '/' || file_id::text, p_file ->> 'file_name', p_file ->> 'mime_type', (p_file ->> 'size_bytes')::bigint, hash);
  update public.coa_originals x set
    current_file_id = file_id,
    pages = r.pages,
    missing_pages = coalesce(r.missing_pages, '{}'),
    read_version = coalesce(r.read_version, 1),
    read_status = r.read_status,
    read_method = r.read_method,
    read_note = coalesce(r.read_note, ''),
    source_text = r.source_text,
    lot_no = r.lot_no,
    source_lang = coalesce(r.source_lang, 'unknown'),
    lang_by = case when r.source_lang is null then 'rule' else coalesce(r.lang_by, 'rule') end
    where x.id = p_original_id;
  return file_id;
end;
$$;

-- 트리거 이름은 알파벳 순서로 실행된다: a_ 사람·시각 → b_ 파일·검수 상태
create trigger a_coa_originals_stamp before insert or update on public.coa_originals
  for each row execute function public.coa_stamp_row();
create trigger b_coa_originals_file before insert or update on public.coa_originals
  for each row execute function public.coa_original_file_check();
create trigger c_coa_originals_replaced after update on public.coa_originals
  for each row execute function public.coa_original_replaced();
create trigger a_coa_files_stamp before insert on public.coa_files
  for each row execute function public.coa_file_stamp();
create trigger a_coa_translations_stamp before insert or update on public.coa_translations
  for each row execute function public.coa_stamp_row();
create trigger b_coa_translations_review before insert or update on public.coa_translations
  for each row execute function public.coa_translation_review_state();
create trigger c_coa_translations_log after insert or update on public.coa_translations
  for each row execute function public.coa_translation_log_review();

revoke all on function public.coa_stamp_row(), public.coa_original_file_check(), public.coa_original_replaced(), public.coa_file_stamp(),
  public.coa_translation_review_state(), public.coa_translation_log_review() from public, anon, authenticated, service_role;
revoke all on function public.coa_approve_translation(uuid, jsonb, uuid, integer[], jsonb), public.coa_register_original(jsonb, jsonb),
  public.coa_replace_original_file(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.coa_approve_translation(uuid, jsonb, uuid, integer[], jsonb), public.coa_register_original(jsonb, jsonb),
  public.coa_replace_original_file(uuid, jsonb, jsonb) to authenticated;

-- 권한: 팀원은 읽기·추가·고치기(삭제 표시·복구 포함). 실제 지우기(delete)는 아무에게도 주지 않는다 -----------------
revoke all on public.coa_originals, public.coa_files, public.coa_translations, public.coa_reviews from public, anon, authenticated, service_role;
grant select on public.coa_originals, public.coa_files, public.coa_translations, public.coa_reviews to authenticated;
grant insert (id, product_code, product_name, title, current_file_id, pages, missing_pages, read_version, source_lang, lang_by,
  read_status, read_method, read_note, source_text, lot_no, note, pinned) on public.coa_originals to authenticated;
grant update (product_code, product_name, title, current_file_id, pages, missing_pages, read_version, source_lang, lang_by,
  read_status, read_method, read_note, source_text, lot_no, note, pinned, deleted_at) on public.coa_originals to authenticated;
grant insert (id, original_id, object_path, file_name, mime_type, size_bytes, file_hash) on public.coa_files to authenticated;
-- pages_confirmed(쪽 대조 확인)는 검수 완료 함수만 정한다
grant insert (id, original_id, target_lang, country_code, label, note, blocks, status, ai_model, history)
  on public.coa_translations to authenticated;
grant update (country_code, label, note, blocks, status, ai_model, history, deleted_at)
  on public.coa_translations to authenticated;

alter table public.coa_originals enable row level security;
alter table public.coa_files enable row level security;
alter table public.coa_translations enable row level security;
alter table public.coa_reviews enable row level security;

-- 삭제 표시한 행도 팀원에게 보인다(복구할 수 있게). 화면 목록은 deleted_at is null만 보인다
create policy coa_originals_member_select on public.coa_originals for select to authenticated using ((select public.is_eyum_member()));
create policy coa_originals_member_insert on public.coa_originals for insert to authenticated with check ((select public.is_eyum_member()));
create policy coa_originals_member_update on public.coa_originals for update to authenticated
  using ((select public.is_eyum_member())) with check ((select public.is_eyum_member()));
create policy coa_files_member_select on public.coa_files for select to authenticated using ((select public.is_eyum_member()));
create policy coa_files_member_insert on public.coa_files for insert to authenticated with check ((select public.is_eyum_member()));
create policy coa_translations_member_select on public.coa_translations for select to authenticated using ((select public.is_eyum_member()));
create policy coa_translations_member_insert on public.coa_translations for insert to authenticated with check ((select public.is_eyum_member()));
create policy coa_translations_member_update on public.coa_translations for update to authenticated
  using ((select public.is_eyum_member())) with check ((select public.is_eyum_member()));
create policy coa_reviews_member_select on public.coa_reviews for select to authenticated using ((select public.is_eyum_member()));

-- 버킷 파일: 팀원만 올리고 연다. 덮어쓰기 정책은 두지 않는다(지운 CoA를 복구하면 파일도 그대로 열린다).
-- 지우기는 내가 올렸지만 어느 원본에도 연결되지 않은 파일만 (등록·교체가 실패했을 때 올려 둔 파일 정리. 연결된 파일은 못 지운다)
create policy coa_files_objects_member_select on storage.objects for select to authenticated
  using (bucket_id = 'coa_files' and (select public.is_eyum_member()));
create policy coa_files_objects_member_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'coa_files' and (select public.is_eyum_member()));
create policy coa_files_objects_unlinked_delete on storage.objects for delete to authenticated
  using (bucket_id = 'coa_files' and (select public.is_eyum_member()) and owner_id = (select auth.uid())::text
    and not exists (select 1 from public.coa_files f where f.object_path = objects.name));

-- 저장 순서(화면 → DB):
--   새 원본: 같은 지문(file_hash)의 원본이 있는지 먼저 확인 → 파일을 coa_files/<원본 ID>/<파일 ID>로 올림
--            → coa_register_original(원본, 파일) 한 번. 실패하면 올린 파일을 지운다(연결 안 된 내 파일만 지울 수 있음)
--   원본 교체: 새 파일 올림 → 새 파일 글자 읽기·언어 판단 → coa_replace_original_file(원본 ID, 파일, 읽은 내용) 한 번
--            (원문·LOT·추출 상태·언어가 새 파일 것으로 바뀌고, 검수 완료 번역본은 자동으로 재검수 필요)
--   번역본 저장: coa_translations 추가·고침 (상태는 임시 저장·검수 대기·보완 필요·재검수 필요만)
--   검수 완료: coa_approve_translation(번역본 ID, 칸, 화면에서 대조한 원본 파일 ID, 쪽 대조 확인, 작업 기록) — 처음이면 먼저 임시 저장으로 추가한 뒤.
--            그사이 원본 파일이 바뀌었으면 거절(40001) → 화면은 원본을 다시 읽고 다시 대조하게 한다
--   삭제: deleted_at에 아무 시각이나 넣어 보냄(서버가 지금 시각·사람으로 바꿈) / 복구: deleted_at을 null로
--   원본을 지워도 번역본 행은 그대로 두고, 화면은 지운 원본의 번역본을 함께 숨긴다(복구하면 함께 보임)
-- 미정: 지운 자료를 완전히 정리하는 시점, 지운 자료를 보고 복구하는 화면, 같은 원본을 동시에 고칠 때의 충돌 처리, blocks 안 이미지(data URL) 크기 한도.
