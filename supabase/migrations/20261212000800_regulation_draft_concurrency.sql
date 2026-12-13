-- 같은 계정의 여러 창이 같은 제품·국가 초안을 쓰는 경우 마지막으로 읽은 버전을 비교한다.
-- draft_version은 JSON 형식의 버전이므로 행을 구분하는 revision은 따로 둔다.
alter table public.regulation_review_drafts
  add column revision uuid not null default gen_random_uuid();

-- revision은 DB만 발급한다. 기존 update 권한도 열 단위이므로 revision은 갱신할 수 없다.
revoke insert on public.regulation_review_drafts from authenticated;
grant insert (owner_id, product_code, country_code, draft, draft_version, created_at, updated_at)
  on public.regulation_review_drafts to authenticated;

create or replace function public.regulation_review_draft_stamp()
returns trigger language plpgsql set search_path = '' as $$
begin
  if auth.uid() is null or new.owner_id is distinct from auth.uid() then
    raise exception 'owner mismatch' using errcode = '42501';
  end if;

  -- INSERT ... ON CONFLICT도 BEFORE INSERT를 거친다. 실제로 추가된 경우에만 최초 작성인지 검사한다.
  if tg_when = 'AFTER' then
    if new.draft -> 'base_revision' is distinct from 'null'::jsonb then
      raise exception 'draft_changed' using errcode = '40001';
    end if;
    return null;
  end if;

  -- 예전 창이 비교 정보 없이 저장하거나 종료 요청을 보내도 최신 초안을 덮어쓰지 않는다.
  if jsonb_typeof(new.draft -> 'client') is distinct from 'string'
    or btrim(new.draft ->> 'client') = ''
    or jsonb_typeof(new.draft -> 'seq') is distinct from 'number'
    or coalesce(jsonb_typeof(new.draft -> 'base_revision'), '') not in ('string', 'null') then
    raise exception 'draft_changed' using errcode = '40001';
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

    -- 같은 창이 같은 원본에서 이어 쓰는 경우에만 로컬 순번이 의미가 있다.
    -- 응답 유실·종료 요청이 뒤늦게 도착해도 이전 값, 시간, 버전을 모두 보존한다.
    if new.draft -> 'client' = old.draft -> 'client'
      and new.draft -> 'base_revision' = old.draft -> 'base_revision'
      and jsonb_typeof(old.draft -> 'seq') = 'number' then
      if (new.draft ->> 'seq')::numeric < (old.draft ->> 'seq')::numeric
        or (new.draft = old.draft and new.draft_version = old.draft_version) then
        return old;
      end if;
      if new.draft -> 'seq' = old.draft -> 'seq' then
        raise exception 'draft_changed' using errcode = '40001';
      end if;
    elsif new.draft ->> 'base_revision' is distinct from old.revision::text then
      raise exception 'draft_changed' using errcode = '40001';
    end if;
    new.revision := gen_random_uuid();
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger regulation_review_drafts_first_write after insert on public.regulation_review_drafts
  for each row execute function public.regulation_review_draft_stamp();
