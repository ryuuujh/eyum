-- 격리 DB 전용. 실제 운영 마이그레이션 위에 두 팀원과 비팀원을 만든다.
begin;
insert into auth.users(id,raw_app_meta_data) values
 ('ea000000-0000-4000-8000-000000000001','{"eyum_member":true}'),
 ('ea000000-0000-4000-8000-000000000002','{"eyum_member":true}'),
 ('ea000000-0000-4000-8000-000000000003','{}');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"ea000000-0000-4000-8000-000000000001","app_metadata":{"eyum_member":true}}',true);
insert into public.regulation_review_results(owner_id,request_id,product_code,product_name,country_code,pending_count,snapshot)
 values(auth.uid(),gen_random_uuid(),'archive-test','가상 제품','FR',1,
 '{"groups":[{"rows":[{"id":"ci","name":"CI","ready":false,"status":"필수","evidence":{"id":"old","name":"old.pdf"}},{"id":"comp","name":"COMP","status":"필수","documents":[{"id":"a","name":"자료 A","ready":false},{"id":"b","name":"자료 B","targets":["?"]}]},{"id":"pending","name":"미확정","status":"판정 대기"}]}],"hs_notes":[{"code":"19019099","memo":"저장 당시"}],"pending_count":1}');
select set_config('test.result',(select id::text from public.regulation_review_archive where product_code='archive-test'),true);
select set_config('request.jwt.claims','{"sub":"ea000000-0000-4000-8000-000000000002","app_metadata":{"eyum_member":true}}',true);
do $$
declare rid uuid := current_setting('test.result')::uuid; actor uuid:=auth.uid(); req uuid:=gen_random_uuid();
  fid uuid:=gen_random_uuid(); old jsonb; updated jsonb; expected jsonb; f jsonb;
begin
  select snapshot into strict old from public.regulation_review_archive where id=rid;
  updated := public.edit_regulation_archive_item(rid,actor,req,'comp:a','ready','false','true');
  expected := jsonb_set(old,'{groups,0,rows,1,documents,0,ready}','true');
  assert updated=expected;
  assert public.edit_regulation_archive_item(rid,actor,req,'comp:a','ready','false','true')=expected;
  begin perform public.edit_regulation_archive_item(rid,actor,gen_random_uuid(),'comp:a','ready','false','false'); assert false;
  exception when serialization_failure then null; end;
  begin perform public.edit_regulation_archive_item(rid,actor,gen_random_uuid(),'comp:b','ready',null,'true'); assert false;
  exception when no_data_found then null; end;
  begin perform public.edit_regulation_archive_item(rid,actor,gen_random_uuid(),'pending','ready',null,'true'); assert false;
  exception when no_data_found then null; end;
  insert into storage.objects(bucket_id,name) values('regulation_evidence',actor::text||'/'||fid);
  f := jsonb_build_object('id',fid,'name','new.pdf','archive',true);
  updated := public.edit_regulation_archive_item(rid,actor,gen_random_uuid(),'ci','evidence',old#>'{groups,0,rows,0,evidence}',f);
  expected := jsonb_set(expected,'{groups,0,rows,0,evidence}',f);
  assert updated=expected;
  assert (select snapshot=expected from public.regulation_review_archive where id=rid);
  assert (select count(*)=2 from public.regulation_archive_changes where result_id=rid);
  assert (select previous_value=old#>'{groups,0,rows,0,evidence}' and next_value=f from public.regulation_archive_changes where result_id=rid and field='evidence');
  perform set_config('test.file',fid::text,true);
end $$;
select set_config('request.jwt.claims','{"sub":"ea000000-0000-4000-8000-000000000001","app_metadata":{"eyum_member":true}}',true);
do $$ begin
  assert public.regulation_collaboration_file_path(current_setting('test.file')::uuid,auth.uid(),'archive-test','FR') is not null;
  assert exists(select from storage.objects where name like '%/'||current_setting('test.file'));
  assert (select count(*)=2 from public.regulation_archive_changes where result_id=current_setting('test.result')::uuid);
  begin perform public.edit_regulation_archive_item(current_setting('test.result')::uuid,auth.uid(),gen_random_uuid(),'ci','ready','false','true'); assert false;
  exception when no_data_found then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"ea000000-0000-4000-8000-000000000003"}',true);
do $$ begin
  assert not exists(select from public.regulation_archive_changes);
  assert not exists(select from storage.objects where name like '%/'||current_setting('test.file'));
  begin perform public.edit_regulation_archive_item(current_setting('test.result')::uuid,auth.uid(),gen_random_uuid(),'ci','ready','false','true'); assert false;
  exception when no_data_found then null; end;
end $$;
rollback;
