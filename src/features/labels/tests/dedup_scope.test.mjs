// S2-B: 팀원 기능과 중복되는 입력 정리 후에도 데이터 무결성·국가별 규칙이 유지되는지 검증한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft} from '../services/label_generator.ts';
import {source_references} from '../services/source_reference.ts';
import {review_production,attach_production,build_output} from '../services/label_output.ts';
import {empty_production,ensure_ids,make_id,change_batch,with_product_terms,product_date_type,product_manufacturer_name} from '../services/workspace_state.ts';
import {review_ingredients} from '../services/ingredient_review.ts';
import {review_allergens} from '../services/allergen_review.ts';
import {review_nutrition} from '../services/nutrition_review.ts';
import {review_nutrition_label} from '../services/nutrition_label.ts';
import {review_regulations} from '../services/regulatory_review.ts';
import {summarize_review} from '../services/draft_review.ts';
import {regulatory_evidence} from '../services/regulatory_evidence.ts';

const raw=()=>JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'));
const product=(r=raw())=>map_product(validate_product(r));
const entry=(value,confirmed=true)=>({value,confirmed});
const party=(country,name='Demo business',address='Demo address')=>({country,name:entry(name),address:entry(address)});
const local=(role,country,name)=>({...party(country,name),role});
// 제품 관리에서 완제품 제조원을 확인한 가상 응답
const with_master=(name='Demo Maker')=>{const r=raw(),f=r.fields.find(x=>x.key==='product.manufacturer_name');Object.assign(f,{raw:name,value:name,status:'confirmed',status_label:'확인됨',usable:true});r.summary.usable++;r.summary.missing--;return r;};
const base=(p,c='fr',k='unit')=>({...empty_production(p,c,k),batch_id:'B1',export_id:'E1',manufactured_at:entry('2026-11-01'),expiry_at:entry('2027-01-01'),date_type:'best_before',lot:entry('DEMO-001')});

test('등록 원문 비교 근거: 같은 포장의 기존 라벨 문구와 확인값만 연결',()=>{
 const p=product(),before=structuredClone(p),unit=source_references(p,'unit'),outer=source_references(p,'outer');
 assert.ok(unit.product_name.some(r=>r.kind==='label_text'));
 assert.ok(unit.storage.some(r=>r.kind==='label_text'));
 assert.equal(Object.values(outer).flat().filter(r=>r.kind==='label_text').length,0);
 // 조리방법은 제품 관리에서 미확인이므로 참고값으로 쓰지 않는다.
 assert.ok(!(unit.instructions??[]).some(r=>r.kind==='product_field'));
 assert.ok(unit.origin.some(r=>r.kind==='product_field'&&/법적 원산지와 별개/.test(r.note)));
 assert.deepEqual(p,before);
});
test('외박스에는 개별포장 기준 확인값임을 표시',()=>{const refs=source_references(product(),'outer');assert.ok(refs.storage.every(r=>/외박스 적용 여부 확인/.test(r.note)));});

for(const c of ['fr','sg'])for(const k of ['unit','outer'])test(`${c} ${k} 제조국을 법적 원산지로 자동 입력하지 않음`,()=>{
 const row=generate_draft(product(),c,k).rows.find(r=>r.key==='origin');
 assert.equal(row.text,'');assert.equal(row.status,'pending');assert.match(row.reason,/제조국/);assert.match(row.reason,/법적 원산지와 별개/);
});

test('내부 식별자: 빈 값만 한 번 발급하고 기존 값은 다시 만들지 않음',()=>{
 const p=product(),e=empty_production(p,'fr','unit');let n=0;const gen=prefix=>`${prefix}-${++n}`;
 const a=ensure_ids(e,gen);assert.equal(a.batch_id,'batch-1');assert.equal(a.export_id,'export-2');
 assert.equal(ensure_ids(a,gen),a);assert.equal(n,2);
 assert.equal(e.batch_id,'');
 assert.throws(()=>ensure_ids(e,()=>'same'));
});
test('자동 발급 식별자는 서로 겹치지 않음',()=>{const ids=new Set(Array.from({length:200},()=>make_id('batch')));assert.equal(ids.size,200);});
test('다른 생산분 전환 시 날짜·LOT만 초기화하고 수출 건·사업자는 유지',()=>{
 const p=product(),a={...ensure_ids(base(p)),local_parties:[local('importer','FR','Importer FR')]},b=change_batch(a,make_id('batch'));
 assert.notEqual(b.batch_id,a.batch_id);assert.equal(b.export_id,a.export_id);
 for(const k of ['manufactured_at','expiry_at','lot'])assert.deepEqual(b[k],{value:'',confirmed:false});
 assert.deepEqual(b.local_parties,a.local_parties);assert.equal(a.lot.value,'DEMO-001');
});

test('기한 종류는 제품 관리 값만 사용',()=>{
 const p=product();assert.equal(product_date_type(p),null);
 p.date_type='소비기한';assert.equal(product_date_type(p),'use_by');assert.equal(with_product_terms(base(p),p).date_type,'use_by');
 p.date_type='품질유지기한';assert.equal(with_product_terms(base(p),p).date_type,'best_before');
});
test('제품 관리에서 기한 종류가 미확인이면 기한 표시 보류',()=>{const p=product(),i=with_product_terms(base(p),p);assert.equal(i.date_type,null);assert.equal(review_production(p,'fr','unit',i).values.expiry_date,'');});

test('제조원 이름은 제품 관리 확인값만 사용',()=>{
 const p=product();assert.equal(product_manufacturer_name(p),null);
 // 제품 관리 미확인 상태에서는 라벨에서 이름을 직접 넣어도 확정하지 않는다.
 const manual={...base(p),manufacturer:party('TH','Manual maker')};
 assert.equal(review_production(p,'fr','unit',manual).values.manufacturer,'');
 assert.equal(with_product_terms(manual,p).manufacturer.name.value,'');
 const q=product(with_master());assert.equal(product_manufacturer_name(q),'Demo Maker');
 const i=with_product_terms({...base(q),manufacturer:party('TH','Other name')},q);
 assert.equal(i.manufacturer.name.value,'Demo Maker');
 // 2026-12-12·13(담당자 결정): 제조원 줄은 [제조원 (선택)] 입력(저장 칸 exporter)으로만 채운다 — 예전 제조원 입력·제품 관리 확인값은 쓰지 않고, 체크하지 않았으면 사유도 없다.
 for(const c of ['fr','sg']){const r=review_production(q,c,'unit',{...i,country:c});assert.equal(r.values.manufacturer,'');assert.ok(!r.reasons.some(x=>x.includes('제조원')),r.reasons.join('|'));}
});

// 2026-12-11(담당자 결정): 역할 선택 삭제 — 역할과 관계없이 현지 사업자 모두를 수입자·책임사업자 두 줄에 같게 넣는다(미리보기·출력은 한 줄로 합침).
// 2026-12-11(담당자 결정): 현지 사업자는 한 곳만. 예전 저장본에 여러 명이 있어도 화면에 보이는 첫 한 곳만 두 줄에 같게 넣는다.
test('FR 현지 사업자: 역할과 관계없이 첫 한 곳을 두 줄에 같게 표기(나머지는 표시 안 함)',()=>{
 const p=product(),i={...base(p),local_parties:[local('importer','FR','Importer FR'),local('food_business_operator','DE','Operator DE')]},v=review_production(p,'fr','unit',i).values;
 assert.match(v.importer,/Importer FR/);assert.match(v.operator,/Importer FR/);
 assert.ok(!/Operator DE/.test(v.importer)&&!/Operator DE/.test(v.operator),'두 번째 사업자는 인쇄하지 않음');
 assert.equal(v.importer,v.operator);
 const only_operator=review_production(p,'fr','unit',{...base(p),local_parties:[local('food_business_operator','FR','Brand SAS')]}).values;
 assert.match(only_operator.importer,/Brand SAS/,'예전에는 수입자 줄이 비어 출력이 막혔음');
});
test('SG 현지 사업자: 첫 한 곳만 표기(예전 저장본의 나머지는 표시 안 함)',()=>{
 const p=product(),dup=local('importer','SG','Importer SG'),i={...base(p,'sg'),local_parties:[dup,structuredClone(dup),local('distributor','SG','Distributor SG'),local('agent','SG','Agent SG')]},v=review_production(p,'sg','unit',i).values;
 assert.equal(v.importer.split('Importer SG').length-1,1);
 for(const n of ['Distributor SG','Agent SG'])assert.ok(!new RegExp(n).test(v.operator),n);
 assert.equal(v.importer,v.operator);
});
test('국가별 소재지·주소 규칙 유지: 하나라도 맞지 않으면 전체 보류(역할은 보지 않음)',()=>{
 const p=product();
 for(const [c,list] of [['fr',[local('importer','FR','A'),local('agent','FR','B')]],['sg',[local('','SG','A')]]]){const v=review_production(p,c,'unit',{...base(p,c),local_parties:list}).values;assert.ok(v.importer&&v.operator,`역할 없이도 표시: ${c}`);}
 const cases=[
  [ 'fr',[local('importer','SG','A')] ],
  [ 'sg',[local('importer','FR','A')] ],
  [ 'fr',[{...local('importer','FR','A'),address:entry('Seoul, Korea')}] ],
  [ 'fr',[{...local('importer','FR','A'),address:entry('Paris',false)}] ],
 ];
 for(const [c,list] of cases){const v=review_production(p,c,'unit',{...base(p,c),local_parties:list}).values;assert.equal(v.importer,'');assert.equal(v.operator,'');}
});
test('목록 방식과 기존 단일 입력 동시 사용 거부',()=>{const p=product();assert.throws(()=>review_production(p,'fr','unit',{...base(p),importer:party('FR'),local_parties:[local('importer','FR','A')]}));});
test('목록이 비면 기존 단일 입력 규칙 유지',()=>{const p=product(),v=review_production(p,'fr','unit',{...base(p),local_parties:[],importer:party('FR'),operator:{...party('FR'),role:'importer'}}).values;assert.ok(v.importer);assert.ok(v.operator);});

for(const c of ['fr','sg'])for(const k of ['unit','outer'])test(`${c} ${k} 현지 사업자 목록 출력 연결 및 승인 금지`,()=>{
 const p=product(),i={...base(p,c,k),local_parties:[local('importer',c.toUpperCase(),'Importer')]},pr=review_production(p,c,k,i),d=attach_production(generate_draft(p,c,k),pr);
 const regulations=review_regulations(p,c,k),nutrition=review_nutrition_label(review_nutrition(p),c,k),evidence=regulatory_evidence(c,regulations),review=summarize_review(p,c,k,{ingredients:review_ingredients(p),allergens:review_allergens(p,c),nutrition,regulations});
 const o=build_output(p,d,review,nutrition,evidence,pr);
 assert.equal(o.evidence.checks.find(x=>x.id==='A06').status,'review');
 assert.equal(o.draft.rows.find(r=>r.key==='importer').status,'candidate');
 assert.equal(o.legal_approval,false);assert.equal(o.print_ready,false);
});
