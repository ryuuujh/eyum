-- PR #42 3차 리뷰 · 통합 검토 4번 확인 (로컬 DB 전용, 끝에 rollback). 활성 HS 코드표에 4911.10-9000이 있어야 한다.
-- psql -v ON_ERROR_STOP=1 -f tests/verify_accessory_concurrent_edit.sql
begin;
do $$
declare
  r jsonb; acc uuid; opt uuid; opt2 uuid; msg text;
begin
  r := public.accessory_flow('{"action":"register","name":"가상 카탈로그 동시편집","material":"종이"}');
  acc := (r->>'id')::uuid; opt := (r->>'optionId')::uuid;

  -- 1) A가 HS 찾기 화면을 연 뒤(재질 종이) B가 재질을 금속으로 고침 → A의 확정은 막히고 금속이 남는다
  perform public.accessory_save_info(jsonb_build_object(
    'option', jsonb_build_object('id',acc,'optionId',opt,'optionName','','code',(select management_code from public.accessory_options where id=opt),'material','금속','purpose','','shape','','size',''),
    'expect', jsonb_build_object('id',acc,'optionCount',1,'options',jsonb_build_array(jsonb_build_object('optionId',opt,'material','종이','purpose','','optionName','')))));
  begin
    perform public.accessory_flow(jsonb_build_object('action','hs','id',acc,'optionId',opt,'name','가상 카탈로그 동시편집','material','종이',
      'hs6','491110','hsk10','4911109000','by','시험','why','옛 화면','expect',jsonb_build_object('material','종이','purpose','')));
    raise exception 'FAIL 1: 옛 화면 확정이 통과함';
  exception when others then
    get stacked diagnostics msg = message_text;
    if msg not like 'accessory_changed_meanwhile%' then raise; end if;
  end;
  if (select material from public.accessory_options where id=opt) <> '금속' then raise exception 'FAIL 1: 재질이 되돌아감'; end if;
  if (select hs6 from public.accessory_options where id=opt) is not null then raise exception 'FAIL 1: HS가 확정됨'; end if;

  -- 2) 새로 고친 화면(재질 금속)에서는 확정된다
  perform public.accessory_flow(jsonb_build_object('action','hs','id',acc,'optionId',opt,'name','가상 카탈로그 동시편집','material','금속',
    'hs6','491110','hsk10','4911109000','by','시험','why','새 화면','expect',jsonb_build_object('material','금속','purpose','')));
  if (select hs6 from public.accessory_options where id=opt) <> '491110' then raise exception 'FAIL 2: 확정 안 됨'; end if;

  -- 3) A가 상세를 수정하는 중 B가 옵션을 추가(기존 옵션에 이름 '금속판'을 붙임) → A의 저장은 막히고 옵션 이름 · 재질이 남는다
  perform public.accessory_flow(jsonb_build_object('action','add_option','id',acc,'optionName','종이판','defaultName','금속판','material','종이'));
  begin
    perform public.accessory_save_info(jsonb_build_object(
      'option', jsonb_build_object('id',acc,'optionId',opt,'optionName','','code',(select management_code from public.accessory_options where id=opt),'material','플라스틱','purpose','','shape','','size',''),
      'expect', jsonb_build_object('id',acc,'optionCount',1,'options',jsonb_build_array(jsonb_build_object('optionId',opt,'material','금속','purpose','','optionName','')))));
    raise exception 'FAIL 3: 옵션 추가 뒤 옛 저장이 통과함';
  exception when others then
    get stacked diagnostics msg = message_text;
    if msg not like 'accessory_changed_meanwhile%' then raise; end if;
  end;
  if (select option_name from public.accessory_options where id=opt) <> '금속판' then raise exception 'FAIL 3: 옵션 이름이 사라짐'; end if;
  if (select material from public.accessory_options where id=opt) <> '금속' then raise exception 'FAIL 3: 재질이 바뀜'; end if;

  -- 4) 통합 검토 4번 A: A가 HS 화면을 연 뒤(이름 그대로 · HS 4911.10 확정 상태) B가 물품 이름만 바꿈 → A의 옛 화면 확정은 막힌다
  perform public.accessory_action(jsonb_build_object('action','rename','id',acc,'name','가상 금속 명판','nameEn','','description',''));
  begin
    perform public.accessory_flow(jsonb_build_object('action','hs','id',acc,'optionId',opt,'name','가상 카탈로그 동시편집','material','금속',
      'hs6','491110','hsk10','4911109000','by','시험','why','옛 화면',
      'expect',jsonb_build_object('name','가상 카탈로그 동시편집','material','금속','purpose','','hs6','491110','hsk10','4911109000','state','confirmed')));
    raise exception 'FAIL 4: 이름이 바뀐 뒤 옛 화면 확정이 통과함';
  exception when others then
    get stacked diagnostics msg = message_text;
    if msg not like 'accessory_changed_meanwhile%' then raise; end if;
  end;

  -- 5) 통합 검토 4번 B: A가 HS 화면을 열어 둔 사이(HS 없음) B가 새 옵션에 HS를 확정 → A의 옛 화면 '보류'는 막히고 확정이 남는다
  select id into opt2 from public.accessory_options where accessory_id=acc and id<>opt;
  perform public.accessory_flow(jsonb_build_object('action','hs','id',acc,'optionId',opt2,'name','가상 금속 명판','material','종이',
    'hs6','491110','hsk10','4911109000','by','B','why','먼저 확정',
    'expect',jsonb_build_object('name','가상 금속 명판','material','종이','purpose','','hs6',null,'hsk10',null,'state','missing')));
  begin
    perform public.accessory_flow(jsonb_build_object('action','hs','id',acc,'optionId',opt2,
      'expect',jsonb_build_object('name','가상 금속 명판','material','종이','purpose','','hs6',null,'hsk10',null,'state','missing')));
    raise exception 'FAIL 5: 옛 화면 보류가 통과함';
  exception when others then
    get stacked diagnostics msg = message_text;
    if msg not like 'accessory_changed_meanwhile%' then raise; end if;
  end;
  if (select hs6 from public.accessory_options where id=opt2) <> '491110' then raise exception 'FAIL 5: 확정이 사라짐'; end if;
  if exists (select 1 from public.field_status where entity_type='accessory_option' and entity_id=opt2 and field_key='hs6' and status='on_hold') then raise exception 'FAIL 5: 보류로 덮임'; end if;

  -- 6) 새로 연 화면(지금 값과 같은 expect)에서는 보류도 정상 저장, expect 없는 옛 방식 호출도 그대로 동작
  perform public.accessory_flow(jsonb_build_object('action','hs','id',acc,'optionId',opt2,
    'expect',jsonb_build_object('name','가상 금속 명판','material','종이','purpose','','hs6','491110','hsk10','4911109000','state','confirmed')));
  if not exists (select 1 from public.field_status where entity_type='accessory_option' and entity_id=opt2 and field_key='hs6' and status='on_hold') then raise exception 'FAIL 6: 새 화면 보류가 안 됨'; end if;
  perform public.accessory_flow(jsonb_build_object('action','hs','id',acc,'optionId',opt));
  raise notice 'verify_accessory_concurrent_edit: 모두 통과';
end $$;
rollback;
