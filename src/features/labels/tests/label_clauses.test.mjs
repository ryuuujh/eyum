// 12/4 최유진 PM 요청: 라벨 항목명 → 법령 조항 팝업 연결(서비스 수준). 실제 AI 호출 없음.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build_ai_request} from '../services/ai_translation.ts';
import {clauses_for_row,clauses_for_rows,clause_gaps} from '../services/label_clauses.ts';
import {clause_catalog} from '../services/regulatory_evidence.ts';
import {generate_draft,edit_draft,restore_row,carry_edits} from '../services/label_generator.ts';
import {fill_from_product} from '../services/source_fill.ts';
import {apply_production} from '../services/label_output.ts';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {print_label} from '../services/label_export.ts';

const product=()=>map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
const all_keys=['net_weight','count','unit_quantity','gross','ingredients','allergens','storage','instructions','precaution','production_date','expiry_date','lot','origin','manufacturer','exporter','importer','operator','nutrition'];

for(const c of ['fr','sg'])for(const k of ['unit','outer'])test(`${c} ${k}: 모든 줄 항목명이 연결 또는 근거 부족 기록 중 정확히 하나, 조항은 해당 국가 보유 조항만`,()=>{
 const rows=generate_draft(product(),c,k).rows.map(r=>r.key).filter(x=>x!=='product_name');
 const own=new Set(clause_catalog[c].map(x=>x.ref));
 for(const key of rows){
  const list=clauses_for_row(c,key),gap=clause_gaps[c].includes(key);
  assert.ok(list.length>0!==gap,`${c} ${key}: 연결과 근거 부족 기록이 정확히 하나여야 함`);
  for(const x of list){assert.ok(own.has(x.ref),`${c} ${key} ${x.ref}: 다른 국가 조항`);}
 }
});
test('조항 번호·한국어 요약은 기존 보존 자료 그대로(새 문장 생성 없음), 팝업 데이터에 링크·판본·법령명 없음',()=>{
 for(const c of ['fr','sg'])for(const key of all_keys)for(const x of clauses_for_row(c,key)){
  const src=clause_catalog[c].find(y=>y.ref===x.ref);
  assert.equal(x.summary,src.summary_ko);
  assert.deepEqual(Object.keys(x).sort(),['ref','summary']);
 }
});
test('국가별 연결: 프랑스는 EU 조항(Article), 싱가포르는 Regulation, 대표 항목 예시',()=>{
 assert.deepEqual(clauses_for_row('fr','storage').map(x=>x.ref),['Article 25']);
 assert.deepEqual(clauses_for_row('fr','allergens').map(x=>x.ref),['Article 21']);
 assert.deepEqual(clauses_for_row('fr','expiry_date').map(x=>x.ref),['Article 24']);
 assert.ok(clauses_for_row('fr','storage')[0].summary.startsWith('특별한 보관 또는 사용 조건이 필요한 경우 표시하며'));
 assert.deepEqual(clauses_for_row('sg','expiry_date').map(x=>x.ref),['Regulation 10']);
 assert.deepEqual(clauses_for_row('sg','nutrition').map(x=>x.ref),['Regulation 8A']);
 for(const key of all_keys){assert.ok(clauses_for_row('fr',key).every(x=>x.ref.startsWith('Article')));assert.ok(clauses_for_row('sg',key).every(x=>x.ref.startsWith('Regulation')));}
});
test('사업자 항목을 독립 법정 필수로 가정하지 않음: 제조원·수출자는 연결 없음, 프랑스 수입자도 없음, 책임사업자는 보유 요약이 언급한 조항만',()=>{
 for(const c of ['fr','sg']){assert.deepEqual(clauses_for_row(c,'manufacturer'),[]);assert.deepEqual(clauses_for_row(c,'exporter'),[]);}
 assert.deepEqual(clauses_for_row('fr','importer'),[]);
 assert.deepEqual(clauses_for_row('fr','operator').map(x=>x.ref),['Article 9']);
 assert.match(clauses_for_row('fr','operator')[0].summary,/책임사업자/);
 assert.match(clauses_for_row('sg','importer')[0].summary,/현지 수입자/);
});
test('근거 없는 항목(주의 문구·생산일·입수량 등)은 빈 배열 = 팝업 없음, 알 수 없는 키도 빈 배열',()=>{
 for(const c of ['fr','sg'])for(const key of ['precaution','count','unit_quantity','gross','production_date','nothing'])assert.deepEqual(clauses_for_row(c,key),[]);
 assert.deepEqual(clauses_for_row('fr','precaution'),[]);
});
test('합쳐 보이는 수입자 / 책임사업자 줄은 두 항목의 조항을 중복 없이 모음',()=>{
 assert.deepEqual(clauses_for_rows('sg',['importer','operator']).map(x=>x.ref),['Regulation 5']);
 assert.deepEqual(clauses_for_rows('fr',['importer','operator']).map(x=>x.ref),['Article 9']);
 assert.deepEqual(clauses_for_rows('fr',['count']),[]);
});
test('여러 조항은 각각 구분(항목 하나에 조항이 여러 개일 수 있음)',()=>{
 assert.deepEqual(clauses_for_row('fr','ingredients').map(x=>x.ref),['Article 18','Article 22']);
 assert.deepEqual(clauses_for_row('sg','storage').map(x=>x.ref),['Regulation 5','Regulation 10']);
});
test('인쇄·PDF 복사본: 항목명 클릭 속성은 지우고 글자만 남김',()=>{
 const make=()=>{const store={removed:[]};const el=()=>({removeAttribute:n=>store.removed.push(n)});return {store,el};};
 const {store,el}=make();
 const trig=el();
 const copy={querySelectorAll:sel=>({forEach:f=>{if(sel==='[data-law-trigger]')f(trig);}})};
 const source={cloneNode:()=>copy};
 const appended=[];
 globalThis.document={createElement:()=>({style:{},append:x=>appended.push(x),remove(){}}),head:{append(){}},body:{append(){}},title:'t'};
 globalThis.window={print(){},addEventListener(){},removeEventListener(){}};
 print_label(source,{product_name:'x',country:'fr',pack:'unit',area:null,now:new Date('2026-12-04T00:00:00Z')});
 assert.deepEqual(store.removed.sort(),['aria-expanded','aria-haspopup','data-law-trigger','role','tabindex']);
 delete globalThis.document;delete globalThis.window;
});

test('제조원 외국어 명칭 직접 입력: 제품 관리 원본 불변, 생산분 적용에 덮이지 않음, 다른 포장에 이어받음, 복원 가능, AI 요청에 제조원 없음',()=>{
 const p=product(),before=structuredClone(p.source);
 const unit=fill_from_product(p,generate_draft(p,'fr','unit')),original=unit;
 const edited=edit_draft(unit,'manufacturer','Fabricant Démo SARL');
 const row=edited.rows.find(r=>r.key==='manufacturer');
 assert.equal(row.status,'edited');assert.equal(row.text,'Fabricant Démo SARL');assert.equal(row.source_fill,undefined);
 assert.deepEqual(p.source,before,'제품 관리 원본(제품 데이터) 불변');
 assert.equal(apply_production(edited,undefined).rows.find(r=>r.key==='manufacturer').text,'Fabricant Démo SARL','생산분 적용이 직접 입력을 덮지 않음');
 const outer=carry_edits(edited,fill_from_product(p,generate_draft(p,'fr','outer')));
 assert.equal(outer.rows.find(r=>r.key==='manufacturer').text,'Fabricant Démo SARL','다른 포장으로 이어받음');
 const back=restore_row(edited,original,'manufacturer').rows.find(r=>r.key==='manufacturer');
 const orig=original.rows.find(r=>r.key==='manufacturer');
 assert.equal(back.text,orig.text,'복원은 자동 문구(제품 관리 원문 기반) 그대로');assert.equal(back.status,orig.status);assert.notEqual(back.status,'edited');
 assert.equal(JSON.stringify(build_ai_request(p,'fr')).includes('manufacturer'),false,'제조원은 AI로 보내지 않음');
});
