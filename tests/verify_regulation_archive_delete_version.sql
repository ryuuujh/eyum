-- 격리 DB 전용. 작성자와 팀원이 같은 이력을 열고, 삭제 확인 중 팀원이 원본을 수정한다.
begin;
insert into auth.users (id, raw_app_meta_data) values
  ('da000000-0000-4000-8000-000000000001','{"eyum_member":true}'),
  ('da000000-0000-4000-8000-000000000002','{"eyum_member":true}');
set local role authenticated;

do $$
declare
  author_claims text := '{"sub":"da000000-0000-4000-8000-000000000001","app_metadata":{"eyum_member":true}}';
  member_claims text := '{"sub":"da000000-0000-4000-8000-000000000002","app_metadata":{"eyum_member":true}}';
  target uuid;
  initial_version uuid;
  checked_version uuid;
  restored_version uuid;
  attached_version uuid;
  initial_snapshot jsonb := '{"groups":[{"rows":[{"id":"ci","name":"CI","ready":false,"status":"필수"}]}]}';
  file_id uuid := gen_random_uuid();
  file_path text;
  check_request uuid := gen_random_uuid();
begin
  perform set_config('request.jwt.claims',author_claims,true);
  insert into public.regulation_review_results(owner_id,request_id,product_code,product_name,country_code,pending_count,snapshot)
    values (auth.uid(),gen_random_uuid(),'archive-version','시험 제품','SG',0,initial_snapshot)
    returning id into target;
  select archive_version into strict initial_version from public.regulation_review_archive where id=target;
  assert initial_version is not null;

  -- 다른 계정이 체크한 뒤 예전 확인창에서 삭제하면 원본과 기록이 남는다.
  perform set_config('request.jwt.claims',member_claims,true);
  perform public.edit_regulation_archive_item(target,auth.uid(),check_request,'ci','ready','false','true');
  select archive_version into strict checked_version from public.regulation_review_archive where id=target;
  assert checked_version <> initial_version;
  perform public.edit_regulation_archive_item(target,auth.uid(),check_request,'ci','ready','false','true');
  assert (select archive_version=checked_version from public.regulation_review_archive where id=target);
  perform set_config('request.jwt.claims',author_claims,true);
  begin
    perform public.delete_regulation_archive_result(target,auth.uid(),initial_version);
    assert false;
  exception when serialization_failure then assert sqlerrm='archive_result_changed'; end;
  assert (select snapshot#>'{groups,0,rows,0,ready}'='true'::jsonb from public.regulation_review_archive where id=target);
  assert (select count(*)=1 from public.regulation_archive_changes where result_id=target);

  -- 같은 상태로 돌아와도 중간 변경 기록은 새로 생긴다. 팀원이 삭제하는 경우도 이전 버전을 거절한다.
  perform set_config('request.jwt.claims',member_claims,true);
  perform public.edit_regulation_archive_item(target,auth.uid(),gen_random_uuid(),'ci','ready','true','false');
  select archive_version into strict restored_version from public.regulation_review_archive where id=target;
  assert restored_version not in (initial_version,checked_version);
  assert (select snapshot=initial_snapshot from public.regulation_review_archive where id=target);
  begin
    perform public.delete_regulation_archive_result(target,auth.uid(),initial_version);
    assert false;
  exception when serialization_failure then assert sqlerrm='archive_result_changed'; end;

  -- 첨부만 바뀐 경우와 버전 누락도 삭제하지 않는다.
  file_path := auth.uid()::text || '/' || file_id::text;
  insert into storage.objects(bucket_id,name) values ('regulation_evidence',file_path);
  perform public.edit_regulation_archive_item(target,auth.uid(),gen_random_uuid(),'ci','evidence',null,
    jsonb_build_object('id',file_id,'name','new.pdf'));
  perform set_config('request.jwt.claims',author_claims,true);
  begin
    perform public.delete_regulation_archive_result(target,auth.uid(),restored_version);
    assert false;
  exception when serialization_failure then assert sqlerrm='archive_result_changed'; end;
  begin
    perform public.delete_regulation_archive_result(target,auth.uid(),null);
    assert false;
  exception when serialization_failure then assert sqlerrm='archive_result_changed'; end;
  select archive_version into strict attached_version from public.regulation_review_archive where id=target;
  assert attached_version <> restored_version;
  assert (select snapshot#>>'{groups,0,rows,0,evidence,id}'=file_id::text from public.regulation_review_archive where id=target);
  assert (select count(*)=3 from public.regulation_archive_changes where result_id=target);
  assert public.regulation_collaboration_file_path(file_id,auth.uid(),'archive-version','SG')=file_path;
  assert exists (select from storage.objects where bucket_id='regulation_evidence' and name=file_path);

  -- 최신 버전으로 다시 확인한 한 건만 삭제한다. 변경 기록은 함께 지우고 증빙 원본은 보존한다.
  assert public.delete_regulation_archive_result(target,auth.uid(),attached_version);
  assert not exists (select from public.regulation_review_archive where id=target);
  assert not exists (select from public.regulation_archive_changes where result_id=target);
  assert exists (select from storage.objects where bucket_id='regulation_evidence' and name=file_path);
end $$;
rollback;
