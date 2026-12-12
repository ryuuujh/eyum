-- 격리 DB 전용. 20261212000800 적용 뒤 실행한다. 자동 저장과 종료 요청은 같은 upsert를 쓴다.
begin;
insert into auth.users (id) values
  ('0d000000-0000-4000-8000-000000000001'),
  ('0d000000-0000-4000-8000-000000000002');

create function pg_temp.write_test_draft(payload jsonb, country text default 'FR')
returns uuid language sql as $$
  insert into public.regulation_review_drafts(owner_id, product_code, country_code, draft, draft_version)
  values(auth.uid(), 'test-draft', country, payload, 2)
  on conflict (owner_id, product_code, country_code) do update set
    owner_id = excluded.owner_id, product_code = excluded.product_code, country_code = excluded.country_code,
    draft = excluded.draft, draft_version = excluded.draft_version
  returning revision;
$$;

create function pg_temp.expect_draft_conflict(payload jsonb, country text default 'FR')
returns void language plpgsql as $$
begin
  perform pg_temp.write_test_draft(payload, country);
  raise exception 'expected draft_changed';
exception when serialization_failure then
  assert sqlerrm = 'draft_changed';
end $$;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"0d000000-0000-4000-8000-000000000001"}',true);
do $$
declare
  a jsonb := '{"client":"a","seq":100,"base_revision":null,"ready":["ci"]}';
  b jsonb := '{"client":"b","seq":200,"base_revision":null,"ready":[]}';
  v1 uuid;
  v2 uuid;
  v3 uuid;
  v4 uuid;
  other_country uuid;
begin
  -- 둘 다 빈 초안을 읽은 뒤 A가 먼저 생성한다. 뒤늦은 B는 더 큰 순번으로도 쓸 수 없다.
  v1 := pg_temp.write_test_draft(a);
  perform pg_temp.expect_draft_conflict(b);
  perform pg_temp.expect_draft_conflict(b - 'base_revision');
  perform pg_temp.expect_draft_conflict(b - 'client');
  perform pg_temp.expect_draft_conflict(b - 'seq');
  assert (select draft = a and revision = v1 from public.regulation_review_drafts where product_code = 'test-draft');

  -- 같은 창의 재전송·늦은 종료 요청은 무시한다. 순번이 같고 내용이 다르면 거절한다.
  assert pg_temp.write_test_draft(a) = v1;
  assert pg_temp.write_test_draft(a || '{"seq":99,"ready":[]}'::jsonb) = v1;
  perform pg_temp.expect_draft_conflict(a || '{"ready":[]}'::jsonb);
  v2 := pg_temp.write_test_draft(a || '{"seq":101,"ready":["ci","pl"]}'::jsonb);
  assert v2 <> v1;
  perform pg_temp.expect_draft_conflict(b || jsonb_build_object('base_revision', v1));

  -- B가 최신 값을 다시 읽은 뒤에는 쓸 수 있다. 옛 A의 요청은 다시 A로 전환된 뒤에도 차단한다.
  b := b || jsonb_build_object('base_revision', v2);
  v3 := pg_temp.write_test_draft(b);
  assert v3 not in (v1, v2);
  perform pg_temp.expect_draft_conflict(a || '{"seq":900}'::jsonb);
  v4 := pg_temp.write_test_draft(a || jsonb_build_object('base_revision', v3));
  assert v4 not in (v1, v2, v3);
  perform pg_temp.expect_draft_conflict(a || '{"seq":901,"ready":[]}'::jsonb);
  perform pg_temp.expect_draft_conflict(b || '{"seq":999}'::jsonb);

  -- 기존 행의 버전을 다른 국가의 새 행 생성에 사용할 수 없다.
  perform pg_temp.expect_draft_conflict(b, 'SG');
  other_country := pg_temp.write_test_draft(a, 'SG');
  assert other_country <> v4;
  perform pg_temp.expect_draft_conflict(b || jsonb_build_object('base_revision', other_country));
  assert (select revision = v4 and draft -> 'ready' = '["ci"]'::jsonb
          from public.regulation_review_drafts where product_code = 'test-draft' and country_code = 'FR');

  -- 본인도 DB 버전을 임의로 지정하지 못하고, 직접 UPDATE에도 같은 비교가 적용된다.
  assert not has_column_privilege(current_user, 'public.regulation_review_drafts', 'revision', 'INSERT');
  assert not has_column_privilege(current_user, 'public.regulation_review_drafts', 'revision', 'UPDATE');
  begin
    update public.regulation_review_drafts set draft = b where product_code = 'test-draft' and country_code = 'FR';
    assert false;
  exception when serialization_failure then assert sqlerrm = 'draft_changed'; end;

  perform set_config('request.jwt.claims','{"sub":"0d000000-0000-4000-8000-000000000002"}',true);
  assert not exists (select from public.regulation_review_drafts where product_code = 'test-draft');
  assert pg_temp.write_test_draft(a) <> v4;
end $$;
rollback;
