-- CoA 번역본: 임시 저장은 작성자만, 저장한 결과는 팀원 모두 (2026-12-10, PM 유정현 저장 기준).
-- 20261208000100_coa_shared_storage.sql 다음에 적용한다.
--   - 임시 저장본(shared = false): 만든 계정만 보고·이어서 고치고·지운다. 한 사람은 원본·언어마다 하나.
--   - 저장한 결과(shared = true): [검수 완료 저장]으로만 생긴다. 혜윰 팀원 모두 보고, 열어 고치고, 지울 수 있다. 원본·언어마다 하나.
--   - 다른 팀원이 저장한 결과를 열어 고친 뒤 [임시 저장]하면 내 임시 저장본이 새로 생긴다(저장한 결과는 그대로).
--     그 임시 저장본을 [검수 완료 저장]하면 저장한 결과에 덮어쓰고, 임시 저장본은 삭제 표시한다(coa_approve_translation).
--   - 원본은 등록할 때부터 팀원 모두에게 보인다(그대로). 원본 파일을 바꾸면 저장한 결과는 전처럼 '재검수 필요'.
-- 미정: 내가 임시 저장본을 고치는 동안 다른 팀원이 저장한 결과를 바꾼 경우 알림(지금은 마지막에 저장한 내용이 남음).

-- 1) 열: 저장한 결과인지 -------------------------------------------------------------------------------
alter table public.coa_translations add column shared boolean not null default false;

-- 이미 적용해 둔 DB가 있으면: 검수 완료·재검수 필요 번역본은 팀이 쓰던 결과이므로 저장한 결과로 옮긴다.
-- (사람·시각 트리거는 로그인 사용자가 필요해 이 한 번은 끈다)
alter table public.coa_translations disable trigger user;
update public.coa_translations set shared = true where status in ('approved', 'needs_rereview');
alter table public.coa_translations enable trigger user;

-- 저장한 결과의 상태는 검수 완료·재검수 필요만
alter table public.coa_translations add constraint coa_translations_shared_status
  check (not shared or status in ('approved', 'needs_rereview'));

-- 2) 하나만 두는 기준: 저장한 결과는 원본·언어마다, 임시 저장본은 원본·언어·작성자마다 ----------------------------
drop index public.coa_translations_live_lang;
create unique index coa_translations_live_shared on public.coa_translations (original_id, target_lang)
  where deleted_at is null and shared;
create unique index coa_translations_live_draft on public.coa_translations (original_id, target_lang, created_by)
  where deleted_at is null and not shared;

-- 3) 번역본 트리거: shared는 검수 완료 함수만 바꾼다. 저장한 결과를 화면이 직접 고치면 상태는 그대로
--    (번역 칸을 고치면 전처럼 재검수 필요). 나머지는 20261208000100과 같다.
create or replace function public.coa_translation_review_state()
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
    new.shared := case when tg_op = 'UPDATE' then old.shared else false end;
    new.pages_confirmed := case when tg_op = 'UPDATE' then old.pages_confirmed else '{}' end;
    if new.status = 'approved' and (tg_op = 'INSERT' or old.status <> 'approved') then
      raise exception 'approve with coa_approve_translation()' using errcode = '42501';
    end if;
    if direct and tg_op = 'UPDATE' and old.shared then
      new.status := old.status;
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

-- 4) 검수 완료 = 저장한 결과로 올리기 ----------------------------------------------------------------------
-- p_id가 저장한 결과면 그 행을 검수 완료한다(전과 같음).
-- p_id가 내 임시 저장본이면: 같은 원본·언어의 저장한 결과가 있으면 그 행에 번역 칸·이름·메모·국가를 덮어쓰고 임시 저장본은 삭제 표시,
--   없으면 임시 저장본을 저장한 결과로 바꾼다. 돌려주는 값은 저장한 결과의 ID (화면은 이 ID로 다시 읽는다).
-- 다른 사람의 임시 저장본은 검수 완료할 수 없다. 원본 파일 확인(p_file_id)은 전과 같다.
drop function public.coa_approve_translation(uuid, jsonb, uuid, integer[], jsonb);
create function public.coa_approve_translation(p_id uuid, p_blocks jsonb, p_file_id uuid, p_pages_confirmed integer[] default '{}', p_history jsonb default null)
returns uuid language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  t public.coa_translations%rowtype;
  o public.coa_originals%rowtype;
  target uuid;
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
  if not t.shared and t.created_by is distinct from auth.uid() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into o from public.coa_originals x where x.id = t.original_id for share;
  if o.deleted_at is not null then
    raise exception 'original deleted' using errcode = 'P0002';
  end if;
  if p_file_id is null or o.current_file_id is distinct from p_file_id then
    raise exception 'original file changed' using errcode = '40001', hint = 'reload the original and review again';
  end if;
  target := t.id;
  if not t.shared then
    -- 같은 원본·언어를 두 사람이 동시에 올려도 저장한 결과가 둘 생기지 않게 차례로
    perform pg_advisory_xact_lock(hashtextextended('coa:' || t.original_id::text || ':' || t.target_lang, 0));
    select x.id into target from public.coa_translations x
      where x.original_id = t.original_id and x.target_lang = t.target_lang and x.shared and x.deleted_at is null
      for update;
    target := coalesce(target, t.id);
  end if;
  perform set_config('eyum.coa_approve', target::text, true);
  update public.coa_translations x set
    blocks = p_blocks,
    pages_confirmed = coalesce(p_pages_confirmed, '{}'),
    status = 'approved',
    shared = true,
    history = coalesce(p_history, t.history),
    country_code = t.country_code,
    label = t.label,
    note = t.note,
    ai_model = t.ai_model
    where x.id = target;
  perform set_config('eyum.coa_approve', '', true);
  if target <> t.id then
    update public.coa_translations set deleted_at = now() where id = t.id;
  end if;
  return target;
end;
$$;
revoke all on function public.coa_approve_translation(uuid, jsonb, uuid, integer[], jsonb) from public, anon;
grant execute on function public.coa_approve_translation(uuid, jsonb, uuid, integer[], jsonb) to authenticated;

-- 5) 누가 보나: 저장한 결과는 팀원 모두, 임시 저장본은 만든 사람만 (삭제 표시한 행도 같은 기준) --------------------
drop policy coa_translations_member_select on public.coa_translations;
drop policy coa_translations_member_insert on public.coa_translations;
drop policy coa_translations_member_update on public.coa_translations;
create policy coa_translations_member_select on public.coa_translations for select to authenticated
  using ((select public.is_eyum_member()) and (shared or created_by = (select auth.uid())));
-- 화면이 넣는 행은 늘 임시 저장본 (shared 열은 팀원에게 주지 않음 → 기본값 false)
create policy coa_translations_member_insert on public.coa_translations for insert to authenticated
  with check ((select public.is_eyum_member()) and not shared);
create policy coa_translations_member_update on public.coa_translations for update to authenticated
  using ((select public.is_eyum_member()) and (shared or created_by = (select auth.uid())))
  with check ((select public.is_eyum_member()) and (shared or created_by = (select auth.uid())));

-- 검수 기록은 저장한 결과에만 생긴다 (그대로 팀원 모두 읽음)

-- 저장 순서(화면 → DB), 20261208000100의 '번역본 저장'·'검수 완료'를 대신한다:
--   목록: 저장한 결과 + 내 임시 저장본. 같은 원본·언어에 둘 다 있으면 화면에는 내 임시 저장본을 보인다(coa_db.ts).
--   임시 저장: 내 임시 저장본을 고침. 저장한 결과를 열어 둔 상태면 내 임시 저장본을 새로 넣는다.
--   검수 완료 저장: (처음이면 임시 저장본으로 넣은 뒤) coa_approve_translation → 돌려받은 저장한 결과 ID로 다시 읽음.
--   삭제: 저장한 결과는 팀원 누구나(모든 팀원의 목록에서 사라짐), 임시 저장본은 만든 사람만.
