-- 격리된 모의 Storage 테이블 전용. 실제 파일은 앱에서 Storage API로만 정리한다.
begin;
insert into auth.users(id,raw_app_meta_data) values
 ('eb000000-0000-4000-8000-000000000001','{"eyum_member":true}'),
 ('eb000000-0000-4000-8000-000000000002','{"eyum_member":true}'),
 ('eb000000-0000-4000-8000-000000000003','{"eyum_member":true}');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"eb000000-0000-4000-8000-000000000001","app_metadata":{"eyum_member":true}}',true);
insert into public.regulation_review_results(owner_id,request_id,product_code,product_name,country_code,pending_count,snapshot)
 values(auth.uid(),gen_random_uuid(),'cleanup-test','가상 제품','SG',0,
 '{"groups":[{"rows":[{"id":"ci","name":"CI","ready":false,"status":"필수"}]}],"pending_count":0}');
do $$
declare
  rid uuid;
  team_b text := '{"sub":"eb000000-0000-4000-8000-000000000002","app_metadata":{"eyum_member":true}}';
  team_c text := '{"sub":"eb000000-0000-4000-8000-000000000003","app_metadata":{"eyum_member":true}}';
  b_id uuid := gen_random_uuid();
  c_id uuid := gen_random_uuid();
  draft_id uuid := gen_random_uuid();
  b_path text;
  c_path text;
  draft_path text;
  affected int;
begin
  select id into strict rid from public.regulation_review_archive where product_code='cleanup-test';
  -- 같은 CI에 두 명이 파일을 올린다. 서로의 업로드는 미연결일 때도 정리할 수 없다.
  perform set_config('request.jwt.claims',team_c,true);
  c_path := auth.uid()::text || '/' || c_id;
  insert into storage.objects(bucket_id,name,owner_id) values('regulation_evidence',c_path,auth.uid()::text);
  perform set_config('request.jwt.claims',team_b,true);
  delete from storage.objects where bucket_id='regulation_evidence' and name=c_path;
  assert not found;
  b_path := auth.uid()::text || '/' || b_id;
  insert into storage.objects(bucket_id,name,owner_id) values('regulation_evidence',b_path,auth.uid()::text);
  perform public.edit_regulation_archive_item(rid,auth.uid(),b_id,'ci','evidence',null,
    jsonb_build_object('id',b_id,'name','B.pdf'));
  -- B가 이력 작성자는 아니지만 B 자신의 업로드다. 연결 후 본인도 지울 수 없다.
  delete from storage.objects where bucket_id='regulation_evidence' and name=b_path;
  assert not found;

  perform set_config('request.jwt.claims',team_c,true);
  begin
    perform public.edit_regulation_archive_item(rid,auth.uid(),c_id,'ci','evidence',null,
      jsonb_build_object('id',c_id,'name','C.pdf'));
    assert false;
  exception when serialization_failure then assert sqlerrm='archive_item_changed'; end;
  -- 일반 증빙은 현재 체크리스트에서 분리해도 이미 저장된 이력에서 쓸 수 있다.
  draft_path := auth.uid()::text || '/' || draft_id;
  insert into storage.objects(bucket_id,name,owner_id) values('regulation_evidence',draft_path,auth.uid()::text);
  insert into public.regulation_evidence_files(owner_id,id,product_code,country_code,doc_key,entry,object_path,file_name,mime_type,size_bytes)
    values(auth.uid(),draft_id,'cleanup-test','SG','ci','ci',draft_path,'draft.pdf','application/pdf',1);
  perform public.detach_regulation_evidence(draft_id);

  assert (select count(*)=3 from storage.objects where bucket_id='regulation_evidence' and name in(b_path,c_path,draft_path));
  delete from storage.objects where bucket_id='regulation_evidence' and name in(b_path,c_path,draft_path);
  get diagnostics affected = row_count;
  assert affected = 1;
  assert not exists (select from storage.objects where bucket_id='regulation_evidence' and name=c_path);
  assert (select count(*)=2 from storage.objects where bucket_id='regulation_evidence' and name in(b_path,draft_path));
  assert (select snapshot#>>'{groups,0,rows,0,evidence,id}'=b_id::text from public.regulation_review_archive where id=rid);
  assert (select count(*)=1 from public.regulation_archive_changes where result_id=rid);
end $$;
rollback;
