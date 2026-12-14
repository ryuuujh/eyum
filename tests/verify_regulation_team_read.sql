-- 로컬 전용. 규제 마이그레이션과 is_eyum_member()가 적용된 격리 DB에서 실행한다.
begin;
insert into auth.users (id, raw_app_meta_data) values
  ('0a000000-0000-4000-8000-000000000001', '{"eyum_member":true}'),
  ('0a000000-0000-4000-8000-000000000002', '{"eyum_member":true}'),
  ('0a000000-0000-4000-8000-000000000003', '{}');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"0a000000-0000-4000-8000-000000000001","app_metadata":{"eyum_member":true}}',true);
insert into public.regulation_review_results (owner_id,request_id,product_code,product_name,country_code,pending_count,snapshot)
  values (auth.uid(),'0a000000-0000-4000-8000-000000000005','test-team-read','시연','SG',0,'{}');
insert into public.regulation_review_drafts (owner_id,product_code,country_code,draft)
  values (auth.uid(),'test-team-read','SG','{"client":"team-read","seq":1,"base_revision":null}');
select set_config('test.delete_target',(select id::text from public.regulation_review_archive where product_code='test-team-read'),true);
select set_config('test.delete_version',(select archive_version::text from public.regulation_review_archive where product_code='test-team-read'),true);
insert into storage.objects (bucket_id,name) values
  ('regulation_evidence',auth.uid()::text || '/0a000000-0000-4000-8000-000000000004'),
  ('regulation_evidence',auth.uid()::text || '/orphan');
insert into public.regulation_evidence_files (owner_id,id,product_code,country_code,doc_key,entry,object_path,file_name,mime_type,size_bytes)
  values (auth.uid(),'0a000000-0000-4000-8000-000000000004','test-team-read','SG','ci','ci',
    auth.uid()::text || '/0a000000-0000-4000-8000-000000000004','test.pdf','application/pdf',1);

-- 비팀원도 개인 이력 저장은 가능하다. 이 계정의 결과는 팀이 볼 수 없다.
select set_config('request.jwt.claims','{"sub":"0a000000-0000-4000-8000-000000000003"}',true);
insert into public.regulation_review_results (owner_id,request_id,product_code,product_name,country_code,pending_count,snapshot)
  values (auth.uid(),gen_random_uuid(),'test-team-read','시연','SG',0,'{}');
do $$ begin
  assert not public.delete_regulation_archive_result(current_setting('test.delete_target')::uuid,auth.uid(),current_setting('test.delete_version')::uuid);
  assert (select count(*)=1 and bool_and(owner_id=auth.uid()) from public.regulation_review_results where product_code='test-team-read');
  assert (select count(*)=1 and bool_and(owner_id=auth.uid()) from public.regulation_review_archive where product_code='test-team-read');
  assert public.regulation_archive_evidence_path('0a000000-0000-4000-8000-000000000004','0a000000-0000-4000-8000-000000000001','test-team-read','SG') is null;
  assert not exists (select from public.regulation_evidence_files where product_code='test-team-read');
  assert not exists (select from storage.objects where bucket_id='regulation_evidence' and name like '0a000000-0000-4000-8000-000000000001/%');
end $$;

-- 이력 삭제는 작성자와 팀원 모두 현재 버전을 넘기는 보관함 RPC를 통해서만 가능하다.
select set_config('request.jwt.claims','{"sub":"0a000000-0000-4000-8000-000000000002","app_metadata":{"eyum_member":true}}',true);
insert into public.regulation_review_results (owner_id,request_id,product_code,product_name,country_code,pending_count,snapshot)
  values (auth.uid(),'0a000000-0000-4000-8000-000000000005','test-team-same-request','시연','SG',0,'{}');
do $$ begin
  -- 이전 화면이 쓰는 원본 SELECT·중복 재시도는 별도 owner 필터 없이도 본인 범위다.
  assert not exists (select from public.regulation_evidence_files where product_code='test-team-read');
  assert not exists (select from public.regulation_review_results where product_code='test-team-read');
  assert (select count(*)=1 and bool_and(owner_id=auth.uid()) from public.regulation_review_results where request_id='0a000000-0000-4000-8000-000000000005');
  assert (select count(*)=1 and bool_and(owner_id='0a000000-0000-4000-8000-000000000001') from public.regulation_review_archive where product_code='test-team-read');
  assert public.regulation_archive_evidence_path('0a000000-0000-4000-8000-000000000004','0a000000-0000-4000-8000-000000000001','test-team-read','SG')
    = '0a000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000004';
  assert public.regulation_archive_evidence_path('0a000000-0000-4000-8000-000000000004','0a000000-0000-4000-8000-000000000001','test-team-read','FR') is null;
  assert (select count(*)=1 and bool_and(name not like '%/orphan') from storage.objects where bucket_id='regulation_evidence' and name like '0a000000-0000-4000-8000-000000000001/%');
  assert not exists (select from public.regulation_review_drafts where product_code='test-team-read');
  assert not has_table_privilege(current_user,'public.regulation_review_results','DELETE');
  assert to_regprocedure('public.delete_regulation_archive_result(uuid,uuid)') is null;
  begin
    delete from public.regulation_review_results where product_code='test-team-same-request';
    assert false;
  exception when insufficient_privilege then null; end;
  assert not has_table_privilege(current_user,'public.regulation_evidence_files','DELETE');
  assert not has_table_privilege(current_user,'public.regulation_review_archive','DELETE');
end $$;

-- 작성자 권한 회수 후 공유가 중단된다.
reset role;
update auth.users set raw_app_meta_data='{}' where id='0a000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$ begin
  assert not public.delete_regulation_archive_result(current_setting('test.delete_target')::uuid,auth.uid(),current_setting('test.delete_version')::uuid);
  assert not exists (select from public.regulation_review_archive where product_code='test-team-read');
  assert public.regulation_archive_evidence_path('0a000000-0000-4000-8000-000000000004','0a000000-0000-4000-8000-000000000001','test-team-read','SG') is null;
  assert not exists (select from storage.objects where bucket_id='regulation_evidence' and name like '0a000000-0000-4000-8000-000000000001/%');
end $$;

-- 열람자 권한 회수 후, 예전 JWT에 팀원 표시가 남아 있어도 공유 조회 불가.
reset role;
update auth.users set raw_app_meta_data='{"eyum_member":true}' where id='0a000000-0000-4000-8000-000000000001';
update auth.users set raw_app_meta_data='{}' where id='0a000000-0000-4000-8000-000000000002';
set local role authenticated;
do $$ begin
  assert not public.delete_regulation_archive_result(current_setting('test.delete_target')::uuid,auth.uid(),current_setting('test.delete_version')::uuid);
  assert not exists (select from public.regulation_review_archive where product_code='test-team-read');
  assert public.regulation_archive_evidence_path('0a000000-0000-4000-8000-000000000004','0a000000-0000-4000-8000-000000000001','test-team-read','SG') is null;
end $$;
reset role;
update auth.users set raw_app_meta_data='{"eyum_member":true}' where id='0a000000-0000-4000-8000-000000000002';
set local role authenticated;
do $$ declare
  target uuid := current_setting('test.delete_target')::uuid;
  seen_version uuid := current_setting('test.delete_version')::uuid;
begin
  begin perform public.delete_regulation_archive_result(target,'0a000000-0000-4000-8000-000000000001',seen_version); assert false;
  exception when insufficient_privilege then null; end;
  assert public.delete_regulation_archive_result(target,auth.uid(),seen_version);
  assert not public.delete_regulation_archive_result(target,auth.uid(),seen_version);
  assert exists (select from public.regulation_review_archive where product_code='test-team-same-request');
  assert exists (select from storage.objects where name='0a000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000004');
end $$;
reset role;
set local role anon;
do $$ begin
  assert not has_function_privilege(current_user,'public.delete_regulation_archive_result(uuid,uuid,uuid)','EXECUTE');
  assert not has_table_privilege(current_user,'public.regulation_review_results','SELECT');
  assert not has_table_privilege(current_user,'public.regulation_evidence_files','SELECT');
  assert not has_table_privilege(current_user,'public.regulation_review_archive','SELECT');
  assert not has_function_privilege(current_user,'public.regulation_archive_evidence_path(uuid,uuid,text,text)','EXECUTE');
end $$;
rollback;
