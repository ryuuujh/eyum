-- 격리 DB 전용. 작성자가 원본을 읽은 뒤 저장하기 전에 팀원이 체크하거나 증빙을 첨부한다.
begin;
insert into auth.users (id, raw_app_meta_data) values
  ('dc000000-0000-4000-8000-000000000001','{"eyum_member":true}'),
  ('dc000000-0000-4000-8000-000000000002','{"eyum_member":true}');
set local role authenticated;

do $$
declare
  author_claims text := '{"sub":"dc000000-0000-4000-8000-000000000001","app_metadata":{"eyum_member":true}}';
  member_claims text := '{"sub":"dc000000-0000-4000-8000-000000000002","app_metadata":{"eyum_member":true}}';
  author uuid;
  original uuid;
  first_version uuid;
  checked_version uuid;
  latest_version uuid;
  request_key uuid := gen_random_uuid();
  file_id uuid := gen_random_uuid();
  file_path text;
  edits jsonb := '{"ci":true,"eu_comp:doc":false}';
  invalid jsonb;
  latest jsonb;
  expected jsonb;
  saved jsonb;
  copy_id uuid;
  copy_rpc regprocedure := 'public.copy_regulation_archive_result(uuid,uuid,uuid,uuid,jsonb,text)';
begin
  assert not has_function_privilege('anon',copy_rpc,'execute');
  assert not has_function_privilege('service_role',copy_rpc,'execute');
  perform set_config('request.jwt.claims',author_claims,true);
  author := auth.uid();
  insert into public.regulation_review_results
    (owner_id,request_id,product_code,product_name,country_code,pending_count,title,snapshot)
  values (author,gen_random_uuid(),'archive-copy','시험 제품','FR',1,'원본','{
    "groups":[{"rows":[
      {"id":"ci","name":"CI","status":"필수","ready":false},
      {"id":"pl","name":"PL","status":"필수","ready":false},
      {"id":"eu_comp","name":"COMP","status":"필수","documents":[
        {"id":"doc","name":"증명서","ready":true},
        {"id":"unknown","name":"대상 미확정","targets":["?"]},
        {"id":"dup","name":"중복 A"},{"id":"dup","name":"중복 B"}
      ]},
      {"id":"pending","name":"검토 중","status":"판정 대기"}
    ]}],
    "pending_count":1,
    "hs_notes":[{"code":"19019099","name":"Other","memo":"저장 당시 메모"}]
  }') returning id,archive_version into original,first_version;

  -- 같은 팀이라도 타인의 원본에서 사본을 만들거나 작성자를 사칭할 수 없다.
  perform set_config('request.jwt.claims',member_claims,true);
  assert public.copy_regulation_archive_result(original,auth.uid(),request_key,first_version,edits,'사본') is null;
  begin
    perform public.copy_regulation_archive_result(original,author,request_key,first_version,edits,'사본');
    assert false;
  exception when insufficient_privilege then null; end;

  -- 다른 항목의 체크만 바뀐 경우와 증빙만 바뀐 경우 모두 이전 버전의 저장을 거절한다.
  perform public.edit_regulation_archive_item(original,auth.uid(),gen_random_uuid(),'pl','ready','false','true');
  perform set_config('request.jwt.claims',author_claims,true);
  begin
    perform public.copy_regulation_archive_result(original,author,request_key,first_version,edits,'사본');
    assert false;
  exception when serialization_failure then assert sqlerrm='archive_source_changed'; end;
  assert not exists (select from public.regulation_review_results where request_id=request_key);
  select archive_version into strict checked_version from public.regulation_review_archive where id=original;

  perform set_config('request.jwt.claims',member_claims,true);
  file_path := auth.uid()::text || '/' || file_id::text;
  insert into storage.objects(bucket_id,name) values ('regulation_evidence',file_path);
  perform public.edit_regulation_archive_item(original,auth.uid(),gen_random_uuid(),'ci','evidence',null,
    jsonb_build_object('id',file_id,'name','new.pdf'));
  perform set_config('request.jwt.claims',author_claims,true);
  begin
    perform public.copy_regulation_archive_result(original,author,request_key,checked_version,edits,'사본');
    assert false;
  exception when serialization_failure then assert sqlerrm='archive_source_changed'; end;
  begin
    perform public.copy_regulation_archive_result(original,author,request_key,null,edits,'사본');
    assert false;
  exception when serialization_failure then assert sqlerrm='archive_source_changed'; end;
  assert not exists (select from public.regulation_review_results where request_id=request_key);

  -- 유효한 항목이 섞여 있어도 잘못된 변경 일부만 적용한 사본은 만들지 않는다.
  select archive_version,snapshot into strict latest_version,latest from public.regulation_review_archive where id=original;
  for invalid in select value from jsonb_array_elements('[
    {}, [], {"ci":"true"}, {"ci":null}, {"ci":true,"missing":false},
    {"pending":true}, {"eu_comp":true}, {"eu_comp:unknown":true}, {"eu_comp:dup":true}
  ]') loop
    begin
      perform public.copy_regulation_archive_result(original,author,request_key,latest_version,invalid,'사본');
      assert false, invalid;
    exception when invalid_parameter_value then null; end;
  end loop;
  assert not exists (select from public.regulation_review_results where request_id=request_key);

  -- 같은 요청 ID로 최신 버전을 다시 제출한다. 두 체크 외에는 판정·HS 메모·팀원 작업까지 모두 동일해야 한다.
  assert latest#>'{groups,0,rows,1,ready}'='true'::jsonb;
  assert latest#>>'{groups,0,rows,0,evidence,id}'=file_id::text;
  expected := jsonb_set(jsonb_set(latest,'{groups,0,rows,0,ready}','true'),
    '{groups,0,rows,2,documents,0,ready}','false');
  saved := public.copy_regulation_archive_result(original,author,request_key,latest_version,edits,'사본');
  copy_id := (saved->>'id')::uuid;
  assert copy_id <> original;
  assert saved = (select jsonb_build_object('id',id,'owner_id',owner_id,'product_code','archive-copy',
    'product_name','시험 제품','country_code','FR','pending_count',1,'saved_at',saved_at,'title','사본')
    from public.regulation_review_results where id=copy_id and owner_id=author and request_id=request_key
      and snapshot=expected and title='사본');
  assert (select snapshot=latest and archive_version=latest_version and title='원본'
    from public.regulation_review_archive where id=original);
  assert (select count(*)=2 from public.regulation_archive_changes where result_id=original);

  -- 성공 응답을 잃은 후 원본이 바뀌거나 삭제되어도 기존 사본을 우선 반환한다. 다른 계정에는 노출하지 않는다.
  perform set_config('request.jwt.claims',member_claims,true);
  assert public.copy_regulation_archive_result(original,auth.uid(),request_key,latest_version,edits,'사본') is null;
  perform public.edit_regulation_archive_item(original,auth.uid(),gen_random_uuid(),'pl','ready','true','false');
  perform set_config('request.jwt.claims',author_claims,true);
  assert public.copy_regulation_archive_result(original,author,request_key,latest_version,edits,'사본')=saved;
  select archive_version into strict latest_version from public.regulation_review_archive where id=original;
  assert public.delete_regulation_archive_result(original,author,latest_version);
  assert public.copy_regulation_archive_result(original,author,request_key,first_version,edits,'사본')=saved;
  assert public.copy_regulation_archive_result(original,author,gen_random_uuid(),latest_version,edits,'사본') is null;
  assert (select count(*)=1 from public.regulation_review_results where product_code='archive-copy');
  assert (select snapshot=expected from public.regulation_review_archive where id=copy_id);
  assert public.regulation_collaboration_file_path(file_id,author,'archive-copy','FR')=file_path;
end $$;
rollback;
