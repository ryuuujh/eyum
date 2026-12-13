// 12/6 개발 묶음 A: Q(다시 채우기 기한)·E12/E13(소재국 기본값)·E14(국가 코드 검사)·C05(구분선)·C01(탭 숫자 안내) 검증.
// AI 호출·공유 DB 접근 없음(가상 데모 응답 파일과 순수 함수만 사용).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {empty_production,empty_party,empty_local_party,empty_exporter,exporter_default_country,local_party_default_country,exporter_entered,exporter_missing,required_missing,refill_expiry,with_auto_expiry} from '../services/workspace_state.ts';
import {review_production} from '../services/label_output.ts';
import {iso_country_codes,is_iso_country} from '../services/country_codes.ts';
const product=()=>map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
const src=file=>readFileSync(new URL(`../${file}`,import.meta.url),'utf8');
const entry=(value,confirmed=true)=>({value,confirmed});
const saved_input=()=>({...empty_production(product(),'fr','unit'),batch_id:'b1',export_id:'e1',manufactured_at:entry('2026-01-01'),expiry_at:entry('2026-12-31'),lot:entry('LOT-A'),
  local_parties:[{name:entry('Importer SARL'),address:entry('1 rue de Paris'),country:'FR',role:'importer'}],exporter:{name:entry('Hyeum'),address:entry('Seoul'),country:'KR'}});

// ───── A01 (Q) ─────
test('Q: 12개월 저장본(12/31)에서 제품 기간이 6개월로 바뀐 뒤 다시 채우면 2026-06-30, 다른 입력은 그대로',()=>{
 const saved=saved_input();
 assert.equal(with_auto_expiry(saved,'12개월'),saved,'기존 기간으로는 변화 없음');
 const out=refill_expiry(saved,'6개월');
 assert.deepEqual(out.input.expiry_at,{value:'2026-06-30',confirmed:true});
 assert.match(out.note,/재계산/);
 for(const k of ['manufactured_at','lot','local_parties','exporter','batch_id','export_id'])assert.deepEqual(out.input[k],saved[k],`${k} 보존`);
 assert.equal(saved.expiry_at.value,'2026-12-31','원본 객체는 바뀌지 않음');
});
test('Q: 기간이 같으면 그대로(note 없음), 제조일이 없으면 기한을 만들지 않고 입력 안내',()=>{
 const saved=saved_input();
 const same=refill_expiry(saved,'12개월');
 assert.equal(same.input,saved);assert.equal(same.note,null);
 const no_date={...saved,manufactured_at:entry('',false)};
 const out=refill_expiry(no_date,'6개월');
 assert.deepEqual(out.input.expiry_at,{value:'',confirmed:false});
 assert.match(out.note,/제조일/);
});
test('Q: 새 기간을 계산할 수 없으면(범위·개봉 후·미등록) 기한을 새로 만들지 않고 저장값 유지 + 확인 안내',()=>{
 const saved=saved_input();
 for(const bad of ['6~12개월','개봉 후 3개월','',null,'1.5년']){
  const out=refill_expiry(saved,bad);
  assert.equal(out.input,saved,String(bad));assert.deepEqual(out.input.expiry_at,saved.expiry_at);
  assert.match(out.note,/확인 필요/);
 }
});
test('Q: 연결 — 다시 채우기가 pinned를 풀고 refill_expiry를 쓰며, 저장본을 그냥 여는 경로(open_work)는 pinned를 유지',()=>{
 const ws=src('components/label_workspace.tsx');
 const refill=ws.slice(ws.indexOf('function refill()'),ws.indexOf('function select_product'));
 assert.ok(refill.includes('set_pinned(')&&refill.includes('delete next[key]')&&refill.includes('refill_expiry(context,selected?.date_period)'));
 assert.ok(!refill.includes('set_areas')&&!refill.includes('set_messages(old'),'면적 등 다른 입력은 건드리지 않음');
 const open=ws.slice(ws.indexOf('function apply_saved_work'),ws.indexOf('function delete_work'));
 assert.ok(open.includes('set_pinned(old=>({...old,[k]:true}))')&&!open.includes('refill_expiry'),'단순 불러오기는 저장 당시 기한 유지');
});

// ───── A02·A03 (E13·E12·C04·C06) ─────
test('새 사업자 기본 소재국: FR→FR, SG→SG, 수출자 KR. 이름·주소·역할은 비어 있음',()=>{
 assert.deepEqual(local_party_default_country,{fr:'FR',sg:'SG'});
 const fr=empty_local_party('fr'),sg=empty_local_party('sg');
 assert.equal(fr.country,'FR');assert.equal(sg.country,'SG');
 for(const p of [fr,sg]){assert.equal(p.role,'');assert.equal(p.name.value,'');assert.equal(p.address.value,'');}
 assert.equal(empty_exporter().country,exporter_default_country);assert.equal(exporter_default_country,'KR');
 assert.equal(empty_party().country,'','일반 빈 사업자는 기본값 없음(기존 저장본 보존)');
});
test('기본값은 새 입력칸에만: 빈 생산분·기존 사업자는 그대로, 기본값만으로 입력 완료가 되지 않음',()=>{
 const p=product();
 const empty=empty_production(p,'fr','unit');
 assert.deepEqual(empty.local_parties,[]);assert.equal(empty.exporter,null);
 assert.ok(required_missing(empty,'12개월',true).includes('현지 사업자'),'사업자 미입력은 계속 필수 빈칸');
 const only_default=empty_local_party('fr');
 const miss=required_missing({...empty,manufactured_at:entry('2026-11-01'),lot:entry('L'),local_parties:[only_default]},'12개월',true);
 assert.deepEqual(miss,['현지 사업자 사업자명','현지 사업자 주소'],'소재국 기본값만으로는 등록 완료가 아님(2026-12-11: 역할 선택 삭제)');
 // 2026-12-11(한 줄 고정): 예전 저장본에 두 번째 사업자가 빈 채로 남아 있어도 첫 한 곳만 검사한다(화면·라벨에 첫 한 곳만 나옴).
 const filled={...only_default,name:entry('Importer SARL'),address:entry('1 rue de Paris')};
 assert.deepEqual(required_missing({...empty,manufactured_at:entry('2026-11-01'),lot:entry('L'),local_parties:[filled,empty_local_party('fr')]},'12개월',true),[],'두 번째 빈 사업자는 사유 아님');
 // 기존(저장본) 사업자의 비어 있는 소재국은 덮어쓰지 않는다 — 기본값은 empty_local_party에서만 만든다.
 const legacy={...empty_party(),role:'importer',name:entry('X'),address:entry('Y')};
 assert.equal(legacy.country,'');
});
test('수출자: KR만 남은 상태는 입력으로 보지 않고, 이름·주소를 쓰거나 소재국을 고치면 입력으로 본다',()=>{
 assert.equal(exporter_entered(null),false);
 assert.equal(exporter_entered(empty_exporter()),false);
 assert.deepEqual(exporter_missing(empty_exporter()),[]);
 const typed={...empty_exporter(),name:entry('Hyeum')};
 assert.equal(exporter_entered(typed),true);
 assert.deepEqual(exporter_missing(typed),['제조원 주소']);
 const moved={...empty_exporter(),country:'JP'};
 assert.equal(exporter_entered(moved),true);
 assert.deepEqual(exporter_missing(moved),['제조원 사업자명','제조원 주소']);
 // 예전 저장본: 이름·주소는 있고 소재국이 빈 값이면 계속 요구(기본 KR로 덮지 않음)
 assert.deepEqual(exporter_missing({...empty_party(),name:entry('A'),address:entry('B')}),['제조원 소재국']);
 assert.deepEqual(exporter_missing({name:entry('A'),address:entry('B'),country:'KR'}),[]);
});
test('국가별 소재국 검증은 그대로: FR 사업자는 EU만, SG 사업자는 SG만(기본값을 고쳐도 기존 규칙 적용)',()=>{
 const p=product();
 const base=(country,party)=>({...empty_production(p,country,'unit'),batch_id:'b',export_id:'e',local_parties:[party]});
 const fr_ok=review_production(p,'fr','unit',base('fr',{...empty_local_party('fr'),name:entry('A'),address:entry('1 rue'),role:'importer'}));
 assert.ok(fr_ok.values.importer.startsWith('A'));
 const fr_de=review_production(p,'fr','unit',base('fr',{...empty_local_party('fr'),country:'DE',name:entry('A'),address:entry('1 Str'),role:'importer'}));
 assert.ok(fr_de.values.importer,'다른 EU 국가로 직접 수정 허용');
 const fr_us=review_production(p,'fr','unit',base('fr',{...empty_local_party('fr'),country:'US',name:entry('A'),address:entry('1 St'),role:'importer'}));
 assert.equal(fr_us.values.importer,'','EU 밖은 기존처럼 보류');
 const sg_ok=review_production(p,'sg','unit',base('sg',{...empty_local_party('sg'),name:entry('A'),address:entry('1 Road'),role:'importer'}));
 assert.ok(sg_ok.values.importer);
 const sg_fr=review_production(p,'sg','unit',base('sg',{...empty_local_party('sg'),country:'FR',name:entry('A'),address:entry('1 rue'),role:'importer'}));
 assert.equal(sg_fr.values.importer,'');
});

// ───── A04 (E14) ─────
test('국가 코드: ISO 두 글자 목록만 정상. 형식만 맞는 XX·ZZ·소문자·공백·세 글자는 거부',()=>{
 for(const ok of ['FR','SG','KR','DE','US','JP'])assert.equal(is_iso_country(ok),true,ok);
 for(const bad of ['XX','ZZ','AA','fr',' FR','FR ','','F','KOR','1A',null,undefined,12,'  '])assert.equal(is_iso_country(bad),false,String(bad));
 assert.equal(new Set(iso_country_codes).size,iso_country_codes.length,'중복 없음');
 assert.ok(iso_country_codes.every(c=>/^[A-Z]{2}$/.test(c)));
 assert.equal(iso_country_codes.length,249);
});
test('국가 코드 목록은 HOME 목록(world_countries.ts)과 같은 코드(복사본이 어긋나지 않게 비교)',()=>{
 const home=readFileSync(new URL('../../home/world_countries.ts',import.meta.url),'utf8');
 const block=/const codes = \(([\s\S]*?)\)\.split/.exec(home)[1];
 const home_codes=[...block.matchAll(/"([A-Z ]+)"/g)].flatMap(m=>m[1].trim().split(/\s+/));
 assert.deepEqual([...iso_country_codes].sort(),home_codes.sort());
});
test('잘못된 소재국 코드는 빈칸 목록·저장 제한·출력(수출자·사업자)에서 정상값으로 처리되지 않음',()=>{
 const p=product();
 const input={...saved_input(),exporter:{name:entry('Hyeum'),address:entry('Seoul'),country:'ZZ'},local_parties:[{name:entry('A'),address:entry('1 rue'),country:'XX',role:'importer'}]};
 const miss=required_missing(input,'12개월',true);
 assert.ok(miss.includes('제조원 소재국 코드 확인')&&miss.includes('현지 사업자 소재국 코드 확인'),miss.join());
 const out=review_production(p,'fr','unit',input);
 assert.equal(out.values.manufacturer,'','ZZ 제조원(예전 수출자 칸)은 라벨에 쓰지 않음');
 assert.equal(out.values.importer,'');
 const fine=review_production(p,'fr','unit',saved_input());
 assert.ok(fine.values.manufacturer.includes('Hyeum')&&fine.values.importer.includes('Importer SARL'),'정상 코드는 그대로(2026-12-13: 제조원 줄)');
});

// ───── A04·A05·A06 화면 연결 ─────
test('화면 연결: 국가 코드 목록·도움말·기본값 사용, 현지 사업자 한 줄 고정(추가·빼기·구분선 없음)',()=>{
 const form=src('components/production_form.tsx');
 assert.ok(!form.includes('label_country_codes')&&!form.includes('CountryInput'),'12/9: 소재국 입력칸 제거(라벨에 인쇄되지 않음 · 기본값만 내부 검증에 사용)');
 assert.ok(form.includes('empty_local_party(country)')&&form.includes('country:exporter_default_country}'));
 // 2026-12-11(담당자 결정): 사업자명·주소 한 줄로 고정 — [현지 사업자 추가]·[빼기]·확인 창·구분선을 없앴다.
 assert.ok(!form.includes('party_sep')&&!form.includes('>현지 사업자 추가<')&&!form.includes('>빼기<')&&!form.includes('window.confirm'),'추가·빼기 없음');
 const css=src('../../app/labels/labels.module.css');
 assert.ok(!/\.party_sep\s*\{/.test(css)&&!/\.local_add\s*\{/.test(css),'쓰지 않는 구분선·추가 버튼 스타일 삭제');
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes('missing_count={selected?.missing_fields.length??0}'),'탭 숫자 집계(제품 관리 미확인 항목 수)는 그대로');
 const head=src('components/label_header.tsx');
 assert.ok(head.includes('제품 관리 미확인 항목')&&head.includes('제조일·로트 번호·현지 사업자'));
});
test('수출자 소재국 KR 기본값 연결: 입력이 없을 때만 보여 주고 기존 값(party 있음)은 바꾸지 않음',()=>{
 const form=src('components/production_form.tsx');
 assert.ok(form.includes('party??{...empty_party(),country:exporter_default_country}'));
});
// 2026-12-12(담당자 요청)
test('수출자·주의 문구: 접기·상자·스위치 없이 체크 상자, 체크하면 입력칸, 풀면 값을 지움',()=>{
 const form=src('components/production_form.tsx');
 const fn=form.slice(form.indexOf('function ExporterInput'),form.indexOf('\n}\n',form.indexOf('function ExporterInput')));
 assert.ok(!form.includes('<details')&&!form.includes('<summary')&&!form.includes('<fieldset')&&!form.includes('function PartyInput'),'수출자 접기·상자 없음');
 assert.ok(fn.includes('const on=party!==null')&&fn.includes('type="checkbox" checked={on}')&&!fn.includes('role="switch"'),'체크 상자(스위치 아님) · 켜짐 = 수출자 값 있음');
 assert.ok(fn.includes('onChange(e.target.checked?p:null)'),'풀면 null(라벨에서 뺌)');
 assert.ok(fn.includes('{on&&<div className={styles.local_row}>')&&fn.includes('styles.local_parties'),'켜야 입력 줄, 현지 사업자와 같은 한 줄 배치');
 assert.ok(fn.includes('gap.includes(`제조원 ${label}`)')&&fn.includes('/>제조원 (선택)</label>'),'빨간 칸 기준(exporter_missing) 그대로 · 칸 이름 제조원');
 assert.ok(form.includes('<ExporterInput party={value.exporter} onChange={exporter=>set({exporter})}/>'));
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes("const note_on=note_open[key??'']??note_text.trim()!==''"),'주의 문구: 직접 켜고 끈 적 없으면 문구 유무');
 assert.ok(ws.includes('type="checkbox" checked={note_on}')&&ws.includes('{note_on&&<textarea'),'체크해야 입력칸');
 assert.ok(ws.includes("if(!next&&note_text.trim())apply_preview_edit('precaution','')"),'풀면 문구를 지워 라벨에서 뺌');
 const css=src('../../app/labels/labels.module.css');
 assert.ok(/\.opt_check\s*\{/.test(css)&&!/^\.party\s*\{/m.test(css),'체크 스타일 추가 · 쓰지 않는 상자 스타일 삭제');
});
