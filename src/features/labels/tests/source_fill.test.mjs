// 12/3 PM 결정: 빈 칸 대신 제품 관리 확인값 원문을 미리 채운다. 번역이 필요한 줄은 보류(pending)로 남아 실제 부착용 출력이 막힌다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft,edit_draft} from '../services/label_generator.ts';
import {fill_from_product} from '../services/source_fill.ts';
import {review_production,apply_production} from '../services/label_output.ts';
import {empty_production} from '../services/workspace_state.ts';
const raw=()=>JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'));
const confirm=(r,key,value)=>{const f=r.fields.find(x=>x.key===key);if(f.status!=='confirmed'){r.summary.usable++;r.summary.missing--;}Object.assign(f,{raw:value,value,status:'confirmed',status_label:'확인됨',usable:true});return r;};
const ready=(name_en)=>{const r=raw();if(name_en)confirm(r,'product.name_en',name_en);confirm(r,'product.cooking_en','Add hot water and stir.');confirm(r,'product.storage_text','서늘한 곳에 보관');const g=r.fields.find(x=>x.key==='component.대파 참깨 고명.ingredients');Object.assign(g,{status:'confirmed',status_label:'확인됨',usable:true});r.summary.usable++;r.summary.needs_check--;return map_product(validate_product(r));};
const row=(d,k)=>d.rows.find(r=>r.key===k);

test('싱가포르 개별포장: 영어 원문은 자동 생성, 한국어 원문은 번역 필요',()=>{
 const p=ready(),d=fill_from_product(p,generate_draft(p,'sg','unit'));
 assert.equal(row(d,'instructions').text,'Add hot water and stir.');assert.equal(row(d,'instructions').status,'candidate');assert.equal(row(d,'instructions').source_fill.translate,false);
 // 12/4 PR #26 의견 3: 냉동 + 상세 보관 문구가 확인돼 있으면 'Keep frozen.'으로 덮지 않고 상세 원문을 번역 필요로 둔다
 assert.equal(row(d,'storage').text,'서늘한 곳에 보관');assert.equal(row(d,'storage').status,'pending');assert.equal(row(d,'storage').source_fill.translate,true);
 const ing=row(d,'ingredients');assert.equal(ing.status,'pending');assert.equal(ing.source_fill.translate,true);
 // 12/9(발견 사항 50): 모든 원재료에 유효한 등록 영문명이 있으면 AI 없이 영문명으로 후보를 만든다(구성품명·원산지는 한국어 그대로 번역 필요).
 assert.equal(ing.text,'조랭이떡: Rice flour (태국산), Millet flour (프랑스산) / 대파 참깨 고명: Dried green onion (대만산), Roasted sesame seeds (인도산) / 사과 고추 소스: Apple puree (폴란드산), Water (태국산), Chili powder (튀르키예산)');
 assert.equal(row(d,'allergens').text,'함유: 참깨');assert.equal(row(d,'allergens').status,'pending');
 assert.equal(row(d,'precaution').text,'');
});
test('프랑스: 영어 원문도 번역 필요로 채움 (모의 번역 사전에 없는 제품명)',()=>{
 const p=ready('Cup Tteokbokki'),d=fill_from_product(p,generate_draft(p,'fr','unit'));
 for(const k of ['product_name','instructions','ingredients'])assert.equal(row(d,k).source_fill?.translate,true,k);
 assert.equal(row(d,'product_name').text,'Cup Tteokbokki');assert.equal(row(d,'product_name').status,'pending');
});
test('외박스: 보관 문구는 채우지 않고, 조리 방법은 개별포장과 같은 값(2026-12-12)',()=>{
 const p=ready(),d=fill_from_product(p,generate_draft(p,'sg','outer')),u=fill_from_product(p,generate_draft(p,'sg','unit'));
 assert.equal(row(d,'instructions').text,'Add hot water and stir.');assert.equal(row(d,'instructions').text,row(u,'instructions').text);assert.equal(row(d,'storage').text,'');
 assert.ok(row(d,'ingredients').text);
});
test('확인되지 않은 원재료가 있으면 원재료 줄을 채우지 않음',()=>{
 const p=map_product(validate_product(raw())),d=fill_from_product(p,generate_draft(p,'sg','unit'));
 assert.equal(row(d,'ingredients').text,'');assert.equal(row(d,'instructions').text,'');
});
test('직접 수정하면 원문 표시가 사라지고 직접 수정 상태',()=>{
 const p=ready(),d=edit_draft(fill_from_product(p,generate_draft(p,'fr','unit')),'ingredients','Ingrédients : riz');
 assert.equal(row(d,'ingredients').status,'edited');assert.equal(row(d,'ingredients').source_fill,undefined);
});
test('교차접촉 "해당 없음"은 알레르기 문구에 넣지 않음',()=>{
 const r=raw();confirm(r,'component.조랭이떡.cross_contact','해당 없음');confirm(r,'component.사과 고추 소스.cross_contact','밀을 사용한 시설에서 제조');
 for(const c of ['조랭이떡','대파 참깨 고명','사과 고추 소스']){const f=r.fields.find(x=>x.key===`component.${c}.ingredients`);if(f.status!=='confirmed'){if(f.status==='needs_check')r.summary.needs_check--;else r.summary.missing--;r.summary.usable++;Object.assign(f,{status:'confirmed',status_label:'확인됨',usable:true});}}
 const p=map_product(validate_product(r)),d=fill_from_product(p,generate_draft(p,'sg','unit'));
 assert.equal(row(d,'allergens').text,['함유: 참깨','교차접촉: 밀을 사용한 시설에서 제조'].join('\n'));
});
test('원산지: 완제품 제조국을 현지어로, 목록에 없으면 한국어 원문 + 번역 필요',()=>{
 const r=raw();confirm(r,'product.finished_country','대한민국');const p=map_product(validate_product(r));
 assert.equal(row(fill_from_product(p,generate_draft(p,'fr','unit')),'origin').text,'Corée du Sud');
 const sg=row(fill_from_product(p,generate_draft(p,'sg','unit')),'origin');assert.equal(sg.text,'Republic of Korea');assert.equal(sg.status,'candidate');
 const r2=raw();confirm(r2,'product.finished_country','몰디브');const q=map_product(validate_product(r2));
 const o=row(fill_from_product(q,generate_draft(q,'fr','unit')),'origin');assert.equal(o.text,'몰디브');assert.equal(o.source_fill.translate,true);
});
// 2026-12-13(담당자 결정): 제조원 줄은 [제조원 (선택)] 입력으로만 채운다 — 제품 관리 제조원 이름으로 미리 채우지 않는다.
test('제조원: 제품 관리 이름으로 미리 채우지 않음(한글·영문 모두)',()=>{
 for(const name of ['(주)가상떡공방','Hyeum Co., Ltd.'])for(const c of ['fr','sg']){
  const r=raw();confirm(r,'product.manufacturer_name',name);const p=map_product(validate_product(r));
  const m=row(fill_from_product(p,generate_draft(p,c,'unit')),'manufacturer');assert.equal(m.text,'',`${name} ${c}`);assert.equal(m.source_fill,undefined);
 }
});
const entry=(value)=>({value,confirmed:true});
test('라벨 필수 사항 바로 반영: 입력하면 채우고, 비우면 비우고, 직접 수정한 줄은 유지 · 제조원은 [제조원 (선택)] 입력만',()=>{
 const r=raw();confirm(r,'product.manufacturer_name','Hyeum Co., Ltd.');const p=map_product(validate_product(r));
 const base=fill_from_product(p,generate_draft(p,'sg','unit'));
 const input={...empty_production(p,'sg','unit'),batch_id:'B',export_id:'E',manufactured_at:entry('2026-11-01'),lot:entry('L-1')};
 const pr=review_production(p,'sg','unit',input);
 const live=apply_production(base,pr);
 assert.equal(row(live,'lot').text,'L-1');assert.equal(row(live,'production_date').text,'','2026-12-12: 제조일은 라벨에 넣지 않음');assert.equal(live.production_signature,pr.signature);
 assert.equal(row(live,'manufacturer').text,'','제조원 입력이 없으면 빈 줄(선택 항목이라 라벨에서 빠짐)');
 const old={...base,rows:base.rows.map(x=>x.key==='manufacturer'?{...x,text:'Old maker',source_fill:{field:'product.manufacturer_name',language:'en',translate:false}}:x)};
 assert.equal(row(apply_production(old,pr),'manufacturer').text,'','예전 저장본의 제품 관리 제조원 미리 채움도 쓰지 않음');
 const maker=review_production(p,'sg','unit',{...input,exporter:{name:entry('Hyeum'),address:entry('1 Seoul-ro, Republic of Korea'),country:'KR'}});
 assert.equal(row(apply_production(base,maker),'manufacturer').text,'Hyeum\n1 Seoul-ro, Republic of Korea');
 const cleared=apply_production(live);assert.equal(row(cleared,'lot').text,'');assert.equal(cleared.production_signature,undefined);
 const edited=apply_production(edit_draft(base,'lot','MY-LOT'),pr);assert.equal(row(edited,'lot').text,'MY-LOT');
 assert.throws(()=>apply_production(generate_draft(p,'fr','unit'),pr));
});

// 12/3 박진혁(채주현 답변): 외박스 입수량·순중량·총중량 연동 준비. fields[] export.* + packs.outer 일치, usable·확인됨만 사용.
import {outer_values} from '../services/source_fill.ts';
const with_outer=(fields,packs={units_per_ctn:12,net_kg:1.992,gross_kg:2.5},unit_confirmed=true)=>{
 const r=raw();Object.assign(r.packs.outer,packs);
 if(unit_confirmed){const f=r.fields.find(x=>x.key==='product.net_content_value');if(f.status==='needs_check'){r.summary.needs_check--;r.summary.usable++;}Object.assign(f,{raw:{value:166,unit:'g'},value:'166 g',status:'confirmed',status_label:'확인됨',usable:true});}
 for(const [key,f] of Object.entries(fields)){
  const status=f.status??'confirmed',usable=status==='confirmed'||status==='not_applicable';
  r.fields.push({key,scope:'export',component:null,field:key.split('.')[1],label:key,value:f.raw==null||Number.isNaN(f.raw)?null:String(f.raw),raw:f.raw??null,status,status_label:f.label??'확인됨',usable});
  r.summary.total++;if(usable)r.summary.usable++;if(status==='needs_check')r.summary.needs_check++;if(status==='missing'||status==='on_hold')r.summary.missing++;
 }
 return map_product(validate_product(r));
};
const ok3={'export.units_per_ctn':{raw:12},'export.ctn_net_kg':{raw:1.992},'export.ctn_gross_kg':{raw:2.5}};
test('외박스 수치: 라벨 응답에 export 필드가 없으면(현재 상태) 채우지 않고 반영 대기 사유',()=>{
 const p=map_product(validate_product(raw()));const d=fill_from_product(p,generate_draft(p,'sg','outer'));
 for(const k of ['count','net_weight','gross']){assert.equal(row(d,k).text,'');assert.equal(row(d,k).status,'pending');assert.match(row(d,k).reason,/라벨 응답에 외박스 수치 미제공\(export\.units_per_ctn·ctn_net_kg·ctn_gross_kg\) · 제품 관리 반영 대기/);}
});
test('외박스 수치: 확인됨·사용 가능·포장 정보와 일치하면 자동 반영(SG 점, FR 쉼표), 개별포장에는 쓰지 않음',()=>{
 const p=with_outer(ok3);
 const sg=fill_from_product(p,generate_draft(p,'sg','outer'));
 assert.deepEqual(['count','net_weight','gross'].map(k=>[row(sg,k).text,row(sg,k).status]),[['12','candidate'],['1.992 kg','candidate'],['2.5 kg','candidate']]);
 assert.equal(row(sg,'count').source_fill.field,'export.units_per_ctn');
 const fr=fill_from_product(p,generate_draft(p,'fr','outer'));assert.equal(row(fr,'net_weight').text,'1,992 kg');assert.equal(row(fr,'gross').text,'2,5 kg');
 const unit=fill_from_product(p,generate_draft(p,'sg','unit'));assert.equal(row(unit,'count'),undefined);
});
test('외박스 수치: 해당 없음·미확인·사용 불가는 숫자로 바꾸지 않음',()=>{
 const na=outer_values(with_outer({...ok3,'export.units_per_ctn':{raw:null,status:'not_applicable',label:'해당 없음',usable:false}}),'sg');
 assert.equal(na.count.text,null);assert.match(na.count.reason,/해당 없음/);assert.notEqual(na.count.text,'0');
 const nc=outer_values(with_outer({...ok3,'export.ctn_gross_kg':{raw:2.5,status:'needs_check',label:'확인 필요',usable:false}}),'sg');
 assert.equal(nc.gross.text,null);assert.match(nc.gross.reason,/확인 필요/);
 const ms=outer_values(with_outer({...ok3,'export.ctn_net_kg':{raw:null,status:'missing',label:'미확인'}}),'sg');
 assert.equal(ms.net_weight.text,null);assert.match(ms.net_weight.reason,/미확인/);
 // 해당 없음은 usable=true로 오지만(검증기 규칙) 숫자가 아니므로 채우지 않는다. 확인됨인데 usable=false 같은 모순 응답은 검증기가 거부한다.
});
test('외박스 수치: 비정상 값·포장 정보 불일치·총중량<순중량·순중량 계산 불일치는 채우지 않음',()=>{
 // 0·음수: 포장 정보에 오면 검증기가 거부하고, 필드에만 오면(포장 정보와 불일치) 채우지 않음
 assert.equal(outer_values(with_outer({...ok3,'export.units_per_ctn':{raw:0}},{units_per_ctn:0,net_kg:1.992,gross_kg:2.5}),'sg').count.text,null,'0은 쓰지 않음');
 assert.throws(()=>with_outer({...ok3,'export.units_per_ctn':{raw:-1}},{units_per_ctn:-1,net_kg:1.992,gross_kg:2.5}),'음수 포장 정보는 검증기가 거부');
 assert.equal(outer_values(with_outer({...ok3,'export.units_per_ctn':{raw:-1}}),'sg').count.text,null,'필드만 음수면 채우지 않음');
 assert.equal(outer_values(with_outer({...ok3,'export.units_per_ctn':{raw:'12'}}),'sg').count.text,null,'문자 숫자는 쓰지 않음');
 assert.throws(()=>with_outer(ok3,{units_per_ctn:'12',net_kg:1.992,gross_kg:2.5}),/outer.units_per_ctn/,'포장 정보의 숫자 아님은 검증기가 거부');
 assert.equal(outer_values(with_outer({...ok3,'export.units_per_ctn':{raw:12.5}},{units_per_ctn:12.5,net_kg:1.992,gross_kg:2.5}),'sg').count.text,null,'입수량은 정수');
 const mis=outer_values(with_outer(ok3,{units_per_ctn:24,net_kg:1.992,gross_kg:2.5}),'sg');assert.equal(mis.count.text,null);assert.match(mis.count.reason,/포장 정보.*불일치/);
 const g=outer_values(with_outer({...ok3,'export.ctn_gross_kg':{raw:1.5}},{units_per_ctn:12,net_kg:1.992,gross_kg:1.5}),'sg');
 for(const k of ['count','net_weight','gross']){assert.equal(g[k].text,null,k);assert.match(g[k].reason,/총중량이 순중량보다 작음 · 외박스 수치 전체 보류/);}
 // 데모 응답과 같은 값(12개 × 166 g ≈ 1.992 kg인데 순중량 122 kg) → 순중량 불일치
 const demo=outer_values(with_outer({'export.units_per_ctn':{raw:12},'export.ctn_net_kg':{raw:122},'export.ctn_gross_kg':{raw:1222}},{units_per_ctn:12,net_kg:122,gross_kg:1222}),'sg');
 // 교차 검사가 하나라도 맞지 않으면 어느 값이 틀렸는지 모르므로 세 값 모두 보류(일부만 검증된 것처럼 보이지 않게), 허용 범위는 자체 기준임을 사유에 표시
 for(const k of ['count','net_weight','gross']){assert.equal(demo[k].text,null,k);assert.match(demo[k].reason,/입수량 × 개별 내용량.*불일치\(자체 검토 허용 범위 1% 또는 0\.01 kg 초과 · 법적 허용 기준 아님\) · 외박스 수치 전체 보류/);}
 // 반올림 범위(1% 또는 0.01 kg) 안은 일치로 봄, 개별 내용량이 확인되지 않으면 계산 비교 없이 필드값 사용
 assert.equal(outer_values(with_outer({...ok3,'export.ctn_net_kg':{raw:2}},{units_per_ctn:12,net_kg:2,gross_kg:2.5}),'sg').net_weight.text,'2 kg');
 assert.equal(outer_values(with_outer({...ok3,'export.ctn_net_kg':{raw:122}},{units_per_ctn:12,net_kg:122,gross_kg:1222},false),'sg').net_weight.text,'122 kg');
});

test('보관: 상세 문구가 없을 때만 냉동 정형 문구(Keep frozen / À conserver congelé) 유지, 있으면 상세 원문(FR·SG 공통)',()=>{
 const r=raw();confirm(r,'product.cooking_en','Add hot water and stir.');const p=map_product(validate_product(r));
 assert.equal(row(fill_from_product(p,generate_draft(p,'sg','unit')),'storage').text,'Keep frozen.');
 assert.equal(row(fill_from_product(p,generate_draft(p,'fr','unit')),'storage').text,'À conserver congelé.');
 const r2=raw();confirm(r2,'product.storage_text','영하 18도 이하 보관, 해동 후 재냉동 금지');const q=map_product(validate_product(r2));
 for(const c of ['sg','fr']){const s=row(fill_from_product(q,generate_draft(q,c,'unit')),'storage');assert.equal(s.text,'영하 18도 이하 보관, 해동 후 재냉동 금지');assert.equal(s.source_fill.translate,true);}
});

test('미확인 원재료 구성품의 알레르기 후보는 "함유"로 단정하지 않음(라벨 줄은 보류)',()=>{
 const p=map_product(validate_product(raw()));const d=fill_from_product(p,generate_draft(p,'sg','unit'));
 assert.equal(row(d,'allergens').text,'');assert.equal(row(d,'allergens').status,'pending');
});
