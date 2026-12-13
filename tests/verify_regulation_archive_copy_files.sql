-- 격리 DB와 모의 Storage 전용. 새 사본의 체크·증빙, 원본 보존, 파일 연결의 원자성을 확인한다.
begin;
insert into auth.users(id, raw_app_meta_data) values
  ('dc130000-0000-4000-8000-000000000001','{"eyum_member":true}'),
  ('dc130000-0000-4000-8000-000000000002','{"eyum_member":true}'),
  ('dc130000-0000-4000-8000-000000000003','{}');
set local role authenticated;

do $$
declare
  owner_claims text := '{"sub":"dc130000-0000-4000-8000-000000000001","app_metadata":{"eyum_member":true}}';
  member_claims text := '{"sub":"dc130000-0000-4000-8000-000000000002","app_metadata":{"eyum_member":true}}';
  outsider_claims text := '{"sub":"dc130000-0000-4000-8000-000000000003","app_metadata":{}}';
  rpc regprocedure := 'public.copy_regulation_archive_with_files(uuid,uuid,uuid,uuid,jsonb,text,jsonb)';
  author uuid;
  country text;
  product text;
  group_id text;
  original uuid;
  revision uuid;
  request_key uuid;
  draft_id uuid;
  other_id uuid;
  new_id uuid;
  doc_id uuid;
  draft_path text;
  new_path text;
  doc_path text;
  old_snapshot jsonb;
  new_file jsonb;
  replacement jsonb;
  doc_file jsonb;
  saved jsonb;
  combined jsonb;
  invalid jsonb;
  expected jsonb;
begin
  assert has_function_privilege('authenticated',rpc,'execute');
  assert not has_function_privilege('anon',rpc,'execute');
  assert not has_function_privilege('service_role',rpc,'execute');
  foreach country in array array['SG','FR'] loop
    perform set_config('request.jwt.claims',owner_claims,true);
    author := auth.uid();
    product := 'copy-files-' || country;
    group_id := case country when 'SG' then 'sfa_meat_fat' else 'eu_comp' end;
    request_key := gen_random_uuid();
    draft_id := gen_random_uuid();
    other_id := gen_random_uuid();
    new_id := gen_random_uuid();
    doc_id := gen_random_uuid();
    draft_path := author::text || '/' || draft_id;
    new_path := author::text || '/' || new_id;
    doc_path := author::text || '/' || doc_id;
    insert into storage.objects(bucket_id,name,owner_id) values
      ('regulation_evidence',draft_path,author::text),
      ('regulation_evidence',new_path,author::text),
      ('regulation_evidence',doc_path,author::text);
    insert into public.regulation_evidence_files
      (owner_id,id,product_code,country_code,doc_key,entry,object_path,file_name,mime_type,size_bytes)
      values(author,draft_id,product,country,'ci','ci',draft_path,'before.pdf','application/pdf',100);
    old_snapshot := jsonb_set('{
      "groups":[{"rows":[
        {"id":"ci","name":"CI","status":"필수","ready":false},
        {"id":"pl","name":"PL","status":"필수","ready":false},
        {"id":"group","name":"묶음","status":"필수","documents":[
          {"id":"doc","name":"하위 서류","ready":false},
          {"id":"unknown","name":"대상 불명","targets":["?"]},
          {"id":"dup","name":"중복 A"},{"id":"dup","name":"중복 B"}
        ]},
        {"id":"pending","name":"미확정 서류","status":"판정 대기"}
      ]}],
      "pending_count":1,
      "hs_notes":[{"code":"19019099","name":"Other","memo":"기존 메모"}]
    }','{groups,0,rows,2,id}',to_jsonb(group_id));
    old_snapshot := jsonb_set(old_snapshot,'{groups,0,rows,0,evidence}',jsonb_build_object('id',draft_id,'name','before.pdf'));
    insert into public.regulation_review_results
      (owner_id,request_id,product_code,product_name,country_code,pending_count,title,snapshot)
      values(author,gen_random_uuid(),product,'가상 제품',country,1,'원본',old_snapshot)
      returning id,archive_version into original,revision;
    new_file := jsonb_build_object('id',new_id,'name','교체.pdf','archive',true);
    doc_file := jsonb_build_object('id',doc_id,'name','공정도.png','archive',true);

    -- 팀원은 작성자의 사본 저장 권한을 받지 않는다. 팀원이 수정한 원본의 이전 버전도 거절한다.
    perform set_config('request.jwt.claims',member_claims,true);
    insert into storage.objects(bucket_id,name,owner_id)
      values('regulation_evidence',auth.uid()::text || '/' || other_id,auth.uid()::text);
    assert public.copy_regulation_archive_with_files(original,auth.uid(),request_key,revision,'{}','사본',
      jsonb_build_object('ci',new_file)) is null;
    begin
      perform public.copy_regulation_archive_with_files(original,author,request_key,revision,'{}','사본',
        jsonb_build_object('ci',new_file));
      assert false;
    exception when insufficient_privilege then null; end;
    perform public.edit_regulation_archive_item(original,auth.uid(),gen_random_uuid(),'pl','ready','false','true');
    perform set_config('request.jwt.claims',owner_claims,true);
    begin
      perform public.copy_regulation_archive_with_files(original,author,request_key,revision,'{}','사본',
        jsonb_build_object('ci',new_file));
      assert false;
    exception when serialization_failure then assert sqlerrm='archive_source_changed'; end;
    select archive_version,snapshot into strict revision,old_snapshot from public.regulation_review_archive where id=original;
    assert old_snapshot#>'{groups,0,rows,1,ready}'='true'::jsonb;

    -- 잘못된 대상, 없는 파일, 다른 경로의 파일, 초안 재사용, 같은 파일 두 번 사용 모두 전체 롤백.
    for invalid in select value from jsonb_array_elements(jsonb_build_array(
      '{}'::jsonb, '[]'::jsonb, 'null'::jsonb, '{"ci":false}'::jsonb,
      jsonb_build_object('pending',new_file), jsonb_build_object('missing',new_file),
      jsonb_build_object(group_id,new_file), jsonb_build_object(group_id||':unknown',new_file),
      jsonb_build_object(group_id||':dup',new_file), jsonb_build_object('ci',new_file,'pl',new_file),
      jsonb_build_object('ci',new_file - 'id'), jsonb_build_object('ci',new_file - 'archive'),
      jsonb_build_object('ci',new_file || '{"id":"invalid"}'),
      jsonb_build_object('ci',new_file || '{"name":"   "}'),
      jsonb_build_object('ci',new_file || '{"name":"../path.pdf"}'),
      jsonb_build_object('ci',new_file || jsonb_build_object('name',repeat('가',201))),
      jsonb_build_object('ci',new_file || jsonb_build_object('id',gen_random_uuid())),
      jsonb_build_object('ci',new_file || jsonb_build_object('id',other_id)),
      jsonb_build_object('ci',new_file || jsonb_build_object('id',draft_id))
    )) loop
      begin
        perform public.copy_regulation_archive_with_files(original,author,request_key,revision,'{}','사본',invalid);
        assert false, invalid;
      exception when invalid_parameter_value then null; end;
    end loop;
    begin
      perform public.copy_regulation_archive_with_files(original,author,request_key,revision,'{"ci":"true"}','사본',
        jsonb_build_object('ci',new_file));
      assert false;
    exception when invalid_parameter_value then null; end;
    assert regulation_private.can_remove_unlinked_evidence(new_path);
    assert not exists(select from public.regulation_review_results where request_id=request_key);

    -- 파일만 교체. 원래 증빙과 본인 초안 연결, 팀원 체크, HS 후보와 메모까지 비교한다.
    replacement := jsonb_build_object('ci',new_file);
    saved := public.copy_regulation_archive_with_files(original,author,request_key,revision,'{}','교체',replacement);
    expected := jsonb_set(old_snapshot,'{groups,0,rows,0,evidence}',new_file);
    assert (select snapshot=expected and id<>original and title='교체' and owner_id=author
      from public.regulation_review_results where id=(saved->>'id')::uuid);
    assert (select snapshot=old_snapshot and archive_version=revision from public.regulation_review_archive where id=original);
    assert (select count(*)=1 and bool_and(id=draft_id and not detached)
      from public.regulation_evidence_files where product_code=product);
    assert not regulation_private.can_remove_unlinked_evidence(new_path);
    assert public.regulation_collaboration_file_path(new_id,author,product,country)=new_path;
    begin
      perform public.copy_regulation_archive_with_files(original,author,gen_random_uuid(),revision,'{}','재사용',
        jsonb_build_object('pl',new_file));
      assert false;
    exception when invalid_parameter_value then null; end;

    -- 묶음 안에 체크와 첨부를 동시에 적용하고 별도 행에 증빙도 추가한다.
    new_id := gen_random_uuid();
    new_path := author::text || '/' || new_id;
    new_file := jsonb_build_object('id',new_id,'name','목록.pdf','archive',true);
    insert into storage.objects(bucket_id,name,owner_id) values('regulation_evidence',new_path,author::text);
    combined := public.copy_regulation_archive_with_files(original,author,gen_random_uuid(),revision,
      jsonb_build_object(group_id||':doc',true),'동시 저장',jsonb_build_object(group_id||':doc',doc_file,'pl',new_file));
    expected := jsonb_set(old_snapshot,'{groups,0,rows,2,documents,0,ready}','true');
    expected := jsonb_set(expected,'{groups,0,rows,2,documents,0,evidence}',doc_file);
    expected := jsonb_set(expected,'{groups,0,rows,1,evidence}',new_file);
    assert (select snapshot=expected from public.regulation_review_archive where id=(combined->>'id')::uuid);
    assert (select count(*)=3 from public.regulation_review_results where product_code=product);
    perform set_config('request.jwt.claims',member_claims,true);
    assert public.regulation_collaboration_file_path(doc_id,author,product,country)=doc_path;
    assert public.regulation_collaboration_file_path(new_id,author,product,country)=new_path;
    assert public.regulation_collaboration_file_path(doc_id,author,product,'XX') is null;
    perform set_config('request.jwt.claims',outsider_claims,true);
    assert public.regulation_collaboration_file_path(doc_id,author,product,country) is null;

    -- 원본이 사라진 후 응답 유실 재시도도 최초 요청으로 이미 만든 사본 하나만 반환한다.
    perform set_config('request.jwt.claims',owner_claims,true);
    assert public.delete_regulation_archive_result(original,author,revision);
    assert public.copy_regulation_archive_with_files(original,author,request_key,revision,'{}','교체',replacement)=saved;
    assert public.copy_regulation_archive_with_files(original,author,gen_random_uuid(),revision,'{}','교체',replacement) is null;
    assert (select count(*)=2 from public.regulation_review_results where product_code=product);
  end loop;
end $$;
rollback;
