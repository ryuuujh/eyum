// 12/7 채주현 피드백 7·8 + 기업 요청: 포장별 현지 사업자(최초 이어받기 후 독립)와 사업자 재사용 목록(모의 저장소). 프랑스·싱가포르, 개별포장·외박스 모두.
// 모의 저장소(메모리)만 사용한다. 공유 DB 접근·실제 AI 호출·외부 전송 없음.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync,readdirSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {empty_production,empty_local_party,snapshot_on_switch,carry_production} from '../services/workspace_state.ts';
import {review_production} from '../services/label_output.ts';
import {draft_key} from '../services/label_generator.ts';
import {build_ai_request,build_note_request} from '../services/ai_translation.ts';
import {create_party_store,local_party_repository,party_fingerprint,label_party_fingerprint,party_from_saved,party_origin,party_option_value,party_pick,party_save_message,parties_key,parties_limit} from '../services/local_party_store.ts';
import {is_iso_country} from '../services/country_codes.ts';
const product=()=>map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
const src=file=>readFileSync(new URL(`../${file}`,import.meta.url),'utf8');
const entry=value=>({value,confirmed:true});
const countries=['fr','sg'];
// 국가별 현지 사업자 3명(역할·이름·주소·소재국 코드가 서로 다름)
const parties=c=>c==='fr'
 ?[{role:'importer',name:entry('Importateur Alpha SARL'),address:entry('1 rue de Paris, 75001 Paris'),country:'FR'},{role:'food_business_operator',name:entry('Beta Distribution GmbH'),address:entry('Hauptstr. 5, 10115 Berlin'),country:'DE'},{role:'importer',name:entry('Gamma Import SAS'),address:entry('3 quai du Port, 13002 Marseille'),country:'FR'}]
 :[{role:'importer',name:entry('Alpha Imports Pte Ltd'),address:entry('1 Raffles Place, Singapore 048616'),country:'SG'},{role:'distributor',name:entry('Beta Foods Pte Ltd'),address:entry('2 Orchard Road, Singapore 238801'),country:'SG'},{role:'agent',name:entry('Gamma Agency Pte Ltd'),address:entry('3 Marina Blvd, Singapore 018980'),country:'SG'}];
const ctx=(p,c,pack,over={})=>({...empty_production(p,c,pack),batch_id:'b1',export_id:'e1',manufactured_at:entry('2026-01-01'),lot:entry('L-1'),local_parties:parties(c),...over});
const memory=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>{m.set(k,v);},raw:()=>m.get(parties_key)};};

// ───── 1. 포장별 현지 사업자: 최초 이어받기 → 이후 독립 ─────
for(const c of countries)for(const [from,to] of [['unit','outer'],['outer','unit']])test(`${c} ${from}→${to}: 처음 전환할 때 한 번만 복사(복수 사업자 역할·이름·주소·소재국 코드 그대로), 이후 포장별 독립`,()=>{
 const p=product(),fk=draft_key(p,c,from),tk=draft_key(p,c,to);
 const contexts={[fk]:ctx(p,c,from)};
 const copied=snapshot_on_switch(contexts,{},fk,tk,to);
 assert.notEqual(copied,contexts);assert.deepEqual(copied[tk].local_parties,parties(c),'복수 사업자 그대로');assert.equal(copied[tk].pack,to);assert.equal(copied[tk].lot.value,'L-1');
 assert.notEqual(copied[tk].local_parties,copied[fk].local_parties,'배열 참조를 공유하지 않음');copied[tk].local_parties.forEach((x,i)=>assert.notEqual(x,copied[fk].local_parties[i]));
 // 이후 이 포장에서 추가·수정·삭제해도 다른 포장은 그대로
 const edited={...copied[tk],local_parties:[{...copied[tk].local_parties[0],role:'',name:entry('Changed'),address:entry('Elsewhere 9'),country:c==='fr'?'IT':'SG'},...copied[tk].local_parties.slice(2),empty_local_party(c)]};
 const next={...copied,[tk]:edited};
 assert.deepEqual(next[fk].local_parties,parties(c),'원래 포장 사업자는 바뀌지 않음');
 assert.equal(edited.local_parties.length,3);assert.equal(edited.local_parties[0].name.value,'Changed');
 // 원래 포장을 나중에 고쳐도 이미 복사된 포장은 따라 바뀌지 않는다(두 번째 전환에서 다시 덮지 않음)
 const unit_changed={...next,[fk]:{...next[fk],local_parties:[next[fk].local_parties[0]]}};
 const again=snapshot_on_switch(unit_changed,{},fk,tk,to);assert.equal(again,unit_changed,'이미 입력한 포장은 덮어쓰지 않음');assert.equal(again[tk].local_parties.length,3);
 // 두 포장 모두 검토 결과가 각자 입력대로(FR EU·SG 규칙 유지)
 const r_from=review_production(p,c,from,{...next[fk],local_parties:parties(c)});assert.ok(r_from.values.importer.includes(parties(c)[0].name.value));
});
test('이미 입력했거나 저장본(불러온 작업)인 포장은 최초 이어받기로도 덮어쓰지 않고, 식별자가 없거나 원본이 없으면 복사하지 않는다',()=>{
 for(const c of countries){
  const p=product(),fk=draft_key(p,c,'unit'),tk=draft_key(p,c,'outer');
  const own=ctx(p,c,'outer',{local_parties:[parties(c)[1]]});
  const typed={[fk]:ctx(p,c,'unit'),[tk]:own};assert.equal(snapshot_on_switch(typed,{},fk,tk,'outer'),typed);assert.deepEqual(typed[tk].local_parties,[parties(c)[1]]);
  const saved={[fk]:ctx(p,c,'unit')};assert.equal(snapshot_on_switch(saved,{[tk]:true},fk,tk,'outer'),saved,'불러온 저장본(pinned)이면 복사 안 함');
  const noids={[fk]:{...ctx(p,c,'unit'),batch_id:'',export_id:''}};assert.equal(snapshot_on_switch(noids,{},fk,tk,'outer'),noids);
  assert.equal(snapshot_on_switch({},{},fk,tk,'outer').hasOwnProperty(tk),false);assert.equal(snapshot_on_switch({[fk]:ctx(p,c,'unit')},{},null,tk,'outer').hasOwnProperty(tk),false);
  assert.equal(snapshot_on_switch({[fk]:ctx(p,c,'unit')},{},fk,fk,'unit').hasOwnProperty(tk),false);
 }
});
test('화면 연결: 포장 버튼은 switch_pack(최초 전환 때 한 번 복사), 안내 문구는 이후 따로 관리됨을 알리고, 기존 이어받기(carry_production)·초기화·저장본 불러오기 규칙은 유지',()=>{
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes('on_pack={switch_pack}')&&ws.includes('snapshot_on_switch(contexts,pinned,key,to_key,next)'));
 assert.ok(ws.includes('이후 이 포장의 입력은 따로 관리되어')&&ws.includes('carried_context = key && !contexts[key] && !pinned[key]'));
 assert.ok(ws.includes('set_pinned(old=>({...old,[k]:true}))')&&ws.includes('set_contexts(old=>({...old,[key]:cleared}))'),'저장본 불러오기·초기화 동작 유지');
 const p=product();assert.deepEqual(carry_production(ctx(p,'fr','unit'),'outer').local_parties,parties('fr'));
});

// ───── 2. 현지 사업자 재사용 목록(모의 저장소) ─────
test('지문: 대소문자·공백·쉼표·마침표 차이는 같은 사업자, 수출국·소재국 코드·이름·주소가 다르면 다른 사업자(역할은 지문에 없음)',()=>{
 const a=party_fingerprint('fr',{name:'Importateur  Alpha SARL',address:'1 rue de Paris, 75001 Paris',country_code:'FR'});
 assert.equal(a,party_fingerprint('fr',{name:'importateur alpha sarl',address:'1 Rue de Paris 75001 Paris.',country_code:'fr'}));
 for(const other of [{label:'sg'},{name:'Other'},{address:'2 rue de Paris, 75001 Paris'},{country_code:'DE'}]){
  assert.notEqual(a,party_fingerprint(other.label??'fr',{name:other.name??'Importateur Alpha SARL',address:other.address??'1 rue de Paris, 75001 Paris',country_code:other.country_code??'FR'}));
 }
});
for(const c of countries)test(`${c}: 저장은 중복 없이 한 번만 남기고(구두점·대소문자 변형도 같은 사업자) 저장된 이름·주소는 바꾸지 않으며 사용 기록·역할만 갱신`,()=>{
 const b=memory(),store=create_party_store(b,(()=>{let n=0;return()=>`party-${++n}`;})());
 const r1=store.save_used(c,parties(c),new Date('2026-12-07T01:00:00Z'));
 assert.equal(r1.ok,true);assert.equal(r1.created,c==='fr'?3:3);assert.equal(r1.updated,0);assert.deepEqual(r1.skipped,[]);
 const list=store.list(c);assert.equal(list.length,3);assert.ok(list.every(x=>x.use_count===1&&x.label_country===c));
 // 같은 사업자를 구두점·대소문자만 달리 다시 쓰면 새로 만들지 않는다
 const variant={...parties(c)[0],name:entry(parties(c)[0].name.value.toUpperCase()),address:entry(parties(c)[0].address.value.replace(/,/g,'')),role:c==='fr'?'food_business_operator':'distributor'};
 const r2=store.save_used(c,[variant],new Date('2026-12-08T01:00:00Z'));assert.equal(r2.created,0);assert.equal(r2.updated,1);
 const after=store.list(c);assert.equal(after.length,3,'중복 저장 없음');
 const hit=after.find(x=>x.use_count===2);assert.equal(hit.name,parties(c)[0].name.value,'저장된 이름은 그대로');assert.equal(hit.address,parties(c)[0].address.value,'저장된 주소는 그대로');assert.equal(hit.role,variant.role);assert.equal(after[0].id,hit.id,'최근 사용이 맨 위');
 assert.equal(hit.last_used_at,'2026-12-08T01:00:00.000Z');assert.equal(hit.created_at,'2026-12-07T01:00:00.000Z');
});
test('국가별 조회: 프랑스 라벨에서 저장한 사업자는 싱가포르 목록에 나오지 않는다(수출국별 분리)',()=>{
 const store=create_party_store(memory());
 store.save_used('fr',parties('fr'));store.save_used('sg',parties('sg'));
 assert.deepEqual(store.list('fr').map(x=>x.country_code).sort(),['DE','FR','FR']);assert.deepEqual(store.list('sg').map(x=>x.country_code),['SG','SG','SG']);
 assert.ok(store.list('fr').every(x=>x.label_country==='fr')&&store.list('sg').every(x=>x.label_country==='sg'));
 const id=store.list('sg')[0].id;assert.equal(store.remove(id),true);assert.equal(store.list('sg').length,2);assert.equal(store.list('fr').length,3,'다른 국가 목록은 그대로');
});
test('저장하지 않는 사업자: 빈 이름·주소, ISO 목록에 없는 코드, 그 수출국의 현지 사업자가 될 수 없는 소재국·한국 주소, 너무 긴 글 — 사유와 함께 건너뛴다',()=>{
 const store=create_party_store(memory());
 const bad=[
  {...parties('fr')[0],name:entry('')},{...parties('fr')[0],address:entry('   ')},{...parties('fr')[0],country:'ZZ'},{...parties('fr')[0],country:'fr'},
  {...parties('fr')[0],country:'US'},{...parties('fr')[0],address:entry('Seoul, Republic of Korea')},{...parties('fr')[0],name:entry('x'.repeat(121))},{...parties('fr')[0],address:entry('y'.repeat(301))},
 ];
 const r=store.save_used('fr',bad);assert.equal(r.created,0);assert.equal(r.skipped.length,bad.length);assert.equal(store.list('fr').length,0);
 assert.ok(r.skipped.every(s=>typeof s.reason==='string'&&s.reason.length>0));
 assert.equal(store.save_used('sg',[{...parties('sg')[0],country:'FR'}]).created,0,'SG 라벨에 프랑스 사업자는 저장 안 함');
 assert.equal(store.save_used('fr',[{...parties('fr')[0],country:'DE'}]).created,1,'프랑스 라벨에 다른 EU 국가 사업자는 가능');
 assert.ok(!is_iso_country('ZZ'));
});
test('저장소 오류에도 화면 입력은 그대로: 쓰기 실패·저장소 없음·깨진 값·200명 초과',()=>{
 const failing={getItem:()=>null,setItem:()=>{throw new Error('quota');}};
 const r=create_party_store(failing).save_used('fr',parties('fr'));assert.equal(r.ok,false);
 assert.equal(create_party_store(null).save_used('fr',parties('fr')).ok,false);assert.deepEqual(create_party_store(null).list('fr'),[]);
 assert.deepEqual(create_party_store({getItem:()=>'{broken',setItem(){}}).list('fr'),[]);
 const garbage=create_party_store({getItem:()=>JSON.stringify([{id:1},null,{id:'x',label_country:'fr',role:'',name:'n',address:'a',country_code:'ZZ',created_at:'',updated_at:'',last_used_at:'',use_count:1}]),setItem(){}});assert.deepEqual(garbage.list('fr'),[]);
 // 한도(200명): 한도에 이르면 새 사업자는 저장하지 않고 기존 사업자는 자동 삭제하지 않는다
 const b=memory(),store=create_party_store(b);
 for(let i=0;i<parties_limit;i++)store.save_used('fr',[{role:'importer',name:entry(`Company ${i}`),address:entry(`${i} Rue Test, Paris`),country:'FR'}],new Date(Date.UTC(2026,11,1,0,0,i)));
 assert.equal(store.list('fr').length,parties_limit);
 const over=store.save_used('fr',[{role:'importer',name:entry('Company NEW'),address:entry('1 Rue Nouvelle, Paris'),country:'FR'}]);
 assert.equal(over.created,0);assert.equal(over.limit_reached,true);assert.match(over.skipped[0].reason,/저장 한도\(200명\)/);
 assert.equal(store.list('fr').length,parties_limit);assert.ok(store.list('fr').some(x=>x.name==='Company 0'),'가장 오래 안 쓴 사업자도 지우지 않음');assert.ok(!store.list('fr').some(x=>x.name==='Company NEW'));
 // 한도에서도 이미 있는 사업자는 사용 기록 갱신 가능, 한도를 넘는 기존 목록(이전 버전 등)도 아무것도 지우지 않는다
 const upd=store.save_used('fr',[{role:'importer',name:entry('Company 5'),address:entry('5 Rue Test, Paris'),country:'FR'}]);assert.equal(upd.updated,1);assert.equal(upd.limit_reached,false);
 const legacy=JSON.parse(b.raw());legacy.push({...legacy[0],id:'legacy-extra',name:'Legacy',address:'9 Rue Vieille, Paris'});b.setItem(parties_key,JSON.stringify(legacy));
 const again=create_party_store(b);assert.equal(again.list('fr').length,parties_limit+1);again.save_used('fr',[{role:'importer',name:entry('Company 6'),address:entry('6 Rue Test, Paris'),country:'FR'}]);assert.equal(JSON.parse(b.raw()).length,parties_limit+1,'어떤 사업자도 삭제하지 않음');
});
for(const c of countries)test(`${c}: 저장된 사업자와 라벨 입력 구분 — 불러오면 saved, 라벨에서 고치면 modified, 저장하면 새 사업자로(원래 저장본은 그대로)`,()=>{
 const store=create_party_store(memory());store.save_used(c,[parties(c)[0]]);
 const saved=store.list(c)[0],loaded=party_from_saved(saved);
 assert.equal(party_origin(c,loaded),'saved');assert.equal(loaded.saved_id,saved.id);assert.equal(loaded.country,saved.country_code);assert.equal(loaded.role,saved.role);
 assert.equal(party_origin(c,parties(c)[0]),'none','직접 입력한 사업자는 구분 없음');
 const edited={...loaded,address:entry(loaded.address.value+' 2F')};assert.equal(party_origin(c,edited),'modified');
 assert.equal(label_party_fingerprint(c,loaded),loaded.saved_fp);
 const r=store.save_used(c,[edited]);assert.equal(r.created,1,'바뀐 값은 새 사업자');
 const list=store.list(c);assert.equal(list.length,2);assert.ok(list.some(x=>x.id===saved.id&&x.address===saved.address),'원래 저장된 사업자는 그대로');
 // 불러온 라벨 입력은 검토에서 일반 사업자와 똑같이 처리(저장 표시 필드는 출력에 영향 없음)
 const p=product();const out=review_production(p,c,'unit',{...ctx(p,c,'unit'),local_parties:[{...loaded,role:parties(c)[0].role}]});assert.ok(out.values.importer.includes(saved.name));
});
test('재사용 저장소 인터페이스(비동기)와 개인정보: 저장 필드는 사업자명·주소·소재국·역할·사용 기록뿐이며 AI 요청에 사업자 정보가 없다',async()=>{
 const b=memory(),repo=local_party_repository(create_party_store(b));
 const r=await repo.save_used('fr',parties('fr'));assert.equal(r.created,3);assert.equal((await repo.list('fr')).length,3);assert.equal(await repo.remove((await repo.list('fr'))[0].id),true);assert.equal((await repo.list('fr')).length,2);
 const keys=new Set(JSON.parse(b.raw()).flatMap(x=>Object.keys(x)));
 assert.deepEqual([...keys].sort(),['address','country_code','created_at','id','label_country','last_used_at','name','role','updated_at','use_count']);
 const p=product();for(const c of countries){
  const body=JSON.stringify([build_ai_request(p,c),build_note_request(c,'개봉 후 즉시 섭취')]);
  for(const x of parties(c))assert.ok(!body.includes(x.name.value)&&!body.includes(x.address.value),'사업자 정보는 AI로 보내지 않음');
 }
 const ai_src=src('services/ai_translation.ts')+src('server/ai_translate_server.ts')+src('../../app/api/labels/translate_note/route.ts');
 assert.ok(!ai_src.includes('local_party')&&!ai_src.includes('party_store'),'AI 경로는 사업자 저장소를 읽지 않음');
});

// ───── 3. 국가 코드·기본값 유지 ─────
test('기본값 유지: 현지 사업자 FR·SG, 수출자 KR, 모두 수정 가능하며 소재국은 ISO 목록 코드만 정상(AI가 만들지 않음)',()=>{
 assert.equal(empty_local_party('fr').country,'FR');assert.equal(empty_local_party('sg').country,'SG');
 const form=src('components/production_form.tsx');assert.ok(form.includes('exporter_default_country')&&!form.includes('is_iso_country'),'12/9: 소재국 입력칸 제거');
 const store=create_party_store(memory());assert.equal(store.save_used('fr',[{...parties('fr')[0],country:'XX'}]).created,0);
 const cc=src('services/country_codes.ts');assert.ok(!/fetch\(|openai|import .* from '(?!\.)/.test(cc.replace(/\/\/.*$/gm,'')),'국가 코드 목록은 외부·AI 경로 없이 고정 목록');
});

// ───── 4. 연결·DB 초안(실행하지 않음) ─────
test('화면 연결: 사업자명 칸 목록(datalist)은 목록에서 고른 경우에만 채우고 직접 입력은 덮지 않으며, 저장은 [저장](final)에서만 한다',()=>{
 const form=src('components/production_form.tsx');
 assert.ok(form.includes("inputType==='insertReplacementText'")&&form.includes('!p.address.value.trim()&&!p.saved_id')&&form.includes('id="label_saved_parties"')&&form.includes("party_origin(country,p)!=='none'")&&form.includes('party_pick(saved,e.target.value)')&&form.includes('party_option_value(saved,s)'));
 assert.ok(form.includes('저장된 사업자를 불러왔어요')&&form.includes('저장된 사업자를 이 라벨에서 고쳤어요'));
 const ws=src('components/label_workspace.tsx');
 assert.equal((ws.match(/party_repo\.save_used/g)||[]).length,1);
 const block=ws.slice(ws.indexOf('async function save_work'),ws.indexOf('// 12/3 PM: 내보내기'));
 assert.ok(block.includes("state==='final'&&cc&&party_repo&&party_can_save&&production?.input.local_parties?.length")&&block.includes('party_repo.save_used(cc,sent,now)'),'확정 저장에서만');
 assert.ok(!block.includes('재사용 목록 저장\''),'결과 전에는 성공 문구를 붙이지 않음');
 assert.ok(ws.includes('party_repo.list(cc)')&&ws.includes('saved_parties={country_code&&party_repo?saved_by[country_code]??[]:[]}'),'수출국별 목록');
});
test('DB 초안(v2, 기업 공용): 실행하지 않은 SQL(supabase/migrations 밖)에 기업 단위 RLS·중복 방지·ISO 형식 검사가 있고 공개 권한·직접 쓰기 정책은 없다. 공유 DB 마이그레이션 목록은 그대로',()=>{
 const sql=src('db_draft/label_local_parties.sql');
 assert.ok(sql.includes('[실행하지 않은 초안 v2]')&&sql.includes('enable row level security')&&sql.includes('unique (org_id, label_country, fingerprint)')&&sql.includes("country_code ~ '^[A-Z]{2}$'"));
 assert.ok(sql.includes('for select')&&!/for (insert|update|delete)/.test(sql),'공용 사업자에는 직접 쓰기·수정·삭제 정책이 없다(권한 체계 확정 전)');
 assert.ok(!/grant\s+(insert|update|delete|all)[^;]*\s+to\s+(anon|public|authenticated)/i.test(sql)&&!/service_role/i.test(sql));
 const migrations=readdirSync(new URL('../../../../supabase/migrations/',import.meta.url));
 assert.ok(!migrations.some(f=>/label.*part|local_part/i.test(f)),'공용 사업자는 공유 DB 마이그레이션에 추가하지 않음(12/9: label_works 저장은 정식 마이그레이션이 생겼지만 공용 사업자 권한은 별도 협의 전 변경 금지)');
 assert.ok(existsSync(new URL('../db_draft/label_local_parties.sql',import.meta.url)));
});

// ───── STEP 1 보완(12/7): 저장 결과 안내·동명 구분·국가 전환 응답·역할만 변경·한도 ─────
for(const c of countries)test(`${c}: 저장 결과 메시지 — 성공·기존 갱신·건너뜀·한도·실패를 정확히 구분하고 실패를 성공으로 표시하지 않는다`,()=>{
 const ok=create_party_store(memory()),r1=ok.save_used(c,parties(c));
 assert.match(party_save_message(r1),/현지 사업자 3명 재사용 목록 저장\(새로 3명\)/);
 const r2=ok.save_used(c,[parties(c)[0]]);assert.match(party_save_message(r2),/1명 재사용 목록 저장\(기존 1명 사용 기록 갱신\)/);
 const mixed=create_party_store(memory()).save_used(c,[parties(c)[0],{...parties(c)[1],country:'ZZ'},{...parties(c)[2],address:entry('')}]);
 assert.match(party_save_message(mixed),/1명 재사용 목록 저장\(새로 1명\) · 2명은 재사용 목록에 저장하지 않았어요\(소재국 코드가 목록에 없음 \/ 사업자명·주소가 비어 있음\)/);
 const fail=create_party_store({getItem:()=>null,setItem:()=>{throw new Error('quota');}}).save_used(c,parties(c));
 assert.equal(fail.ok,false);assert.equal(fail.created,0);assert.match(party_save_message(fail),/저장 실패/);assert.doesNotMatch(party_save_message(fail),/목록 저장\(/,'실패를 성공으로 표시하지 않음');
 assert.equal(party_save_message(create_party_store(memory()).save_used(c,[])),'','저장할 사업자가 없으면 안내 없음');
 const full=memory(),fs=create_party_store(full);for(let i=0;i<parties_limit;i++)fs.save_used(c,[{role:'',name:entry(`N${i}`),address:entry(`${i} ${c==='fr'?'Rue':'Road'} X`),country:c==='fr'?'FR':'SG'}]);
 const lim=fs.save_used(c,[parties(c)[0]]);assert.match(party_save_message(lim),/가득 찼어요\(200명\).*기존 사업자는 지우지 않아요/);assert.doesNotMatch(party_save_message(lim),/명 재사용 목록 저장\(/);
});
for(const c of countries)test(`${c}: 이름이 같고 주소·소재국이 다른 사업자는 목록에서 구분해 정확히 고를 수 있다`,()=>{
 const store=create_party_store(memory()),other=c==='fr'?'DE':'SG';
 const a={role:'importer',name:entry('Alpha Trading'),address:entry(c==='fr'?'1 rue A, Paris':'1 Road A, Singapore 100001'),country:c==='fr'?'FR':'SG'};
 const b={role:'importer',name:entry('alpha trading'),address:entry(c==='fr'?'Hauptstr. 9, Berlin':'2 Road B, Singapore 200002'),country:other};
 const solo={role:'importer',name:entry('Solo Imports'),address:entry(c==='fr'?'7 rue S, Lyon':'7 Road S, Singapore 700007'),country:c==='fr'?'FR':'SG'};
 store.save_used(c,[a,b,solo],new Date('2026-12-07T00:00:00Z'));const list=store.list(c);assert.equal(list.length,3);
 const options=list.map(s=>party_option_value(list,s));assert.equal(new Set(options).size,3,'값이 서로 다름');
 const dup=list.filter(s=>s.name.toLowerCase()==='alpha trading');assert.equal(dup.length,2);
 for(const s of dup){assert.ok(party_option_value(list,s).includes(s.address)&&party_option_value(list,s).includes(`(${s.country_code})`));assert.equal(party_pick(list,party_option_value(list,s)).id,s.id,'고른 항목을 정확히 찾음');}
 const soloS=list.find(s=>s.name==='Solo Imports');assert.equal(party_option_value(list,soloS),'Solo Imports','이름이 하나뿐이면 이름만');assert.equal(party_pick(list,'Solo Imports').id,soloS.id);
 assert.equal(party_pick(list,'Alpha Trading'),undefined,'이름만으로는 동명 사업자를 고르지 않음');assert.equal(party_pick(list,'없는 사업자'),undefined);
 // 고른 값으로 불러온 사업자의 주소·소재국이 서로 바뀌지 않는다
 const picked=party_from_saved(party_pick(list,party_option_value(list,dup[0])));assert.equal(picked.address.value,dup[0].address);assert.equal(picked.country,dup[0].country_code);
});
for(const c of countries)test(`${c}: 저장된 사업자의 역할만 바꾸면 role_changed, 이름·주소·소재국을 고치면 modified(우선), 저장하면 역할만 갱신하고 새 사업자를 만들지 않는다`,()=>{
 const store=create_party_store(memory());store.save_used(c,[parties(c)[0]]);
 const saved=store.list(c)[0],loaded=party_from_saved(saved);
 assert.equal(party_origin(c,loaded),'saved');
 const other_role=(c==='fr'?['importer','food_business_operator']:['importer','distributor']).find(r=>r!==loaded.role);
 const role_only={...loaded,role:other_role};assert.equal(party_origin(c,role_only),'role_changed');
 assert.equal(party_origin(c,{...role_only,address:entry(role_only.address.value+' 2F')}),'modified','주소도 바뀌면 modified가 우선');
 assert.equal(party_origin(c,{...loaded,role:''}),'role_changed','역할을 비워도 변경');assert.equal(party_origin(c,{...loaded,name:entry(loaded.name.value.toUpperCase())}),'saved','대소문자만 다른 이름은 같은 사업자');
 const r=store.save_used(c,[role_only]);assert.equal(r.created,0);assert.equal(r.updated,1);
 const after=store.list(c);assert.equal(after.length,1);assert.equal(after[0].role,other_role);assert.equal(after[0].name,saved.name);assert.equal(after[0].address,saved.address);
 assert.equal(party_origin(c,{...role_only,saved_role:other_role}),'saved');
 assert.ok(src('components/production_form.tsx').includes('저장된 사업자의 역할만 바꿨어요'));
});
test('국가 전환: 사업자 목록은 수출국별로 따로 기억되어 늦게 온 이전 국가 응답이 지금 국가의 목록을 덮지 않는다',()=>{
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes('const [saved_by,set_saved_by]=useState<Record<string,SavedParty[]>>({})')&&ws.includes('set_saved_by(old=>({...old,[cc]:list}))'));
 assert.ok(!ws.includes('set_saved_parties'),'국가 구분 없는 단일 목록 상태 없음');
 // 같은 갱신식을 흉내 내 순서가 뒤바뀐 응답을 확인
 const apply=(state,cc,list)=>({...state,[cc]:list});let state={};state=apply(state,'sg',['SG-list']);state=apply(state,'fr',['FR-list-late']);
 assert.deepEqual(state.sg,['SG-list'],'프랑스 응답이 싱가포르 목록을 덮지 않음');assert.deepEqual(state.fr,['FR-list-late']);
 assert.ok(ws.includes("old[k]===text?{...old,[k]:`${text} · ${note}`}:old"),'저장 결과 안내는 그 사이 메시지가 바뀌었으면 덮지 않음');
});
