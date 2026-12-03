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
 assert.equal(row(d,'storage').text,'Keep frozen.');assert.equal(row(d,'storage').source_fill,undefined,'이미 문구가 있는 줄은 그대로');
 const ing=row(d,'ingredients');assert.equal(ing.status,'pending');assert.equal(ing.source_fill.translate,true);
 assert.equal(ing.text,'조랭이떡: 쌀가루(태국산), 기장가루(프랑스산) / 대파 참깨 고명: 건대파(대만산), 볶은 참깨(인도산) / 사과 고추 소스: 사과 퓌레(폴란드산), 물(태국산), 고춧가루(튀르키예산)');
 assert.equal(row(d,'allergens').text,'함유: 참깨');assert.equal(row(d,'allergens').status,'pending');
 assert.equal(row(d,'precaution').text,'');
});
test('프랑스: 영어 원문도 번역 필요로 채움 (모의 번역 사전에 없는 제품명)',()=>{
 const p=ready('Cup Tteokbokki'),d=fill_from_product(p,generate_draft(p,'fr','unit'));
 for(const k of ['product_name','instructions','ingredients'])assert.equal(row(d,k).source_fill?.translate,true,k);
 assert.equal(row(d,'product_name').text,'Cup Tteokbokki');assert.equal(row(d,'product_name').status,'pending');
});
test('외박스에는 개별포장 기준 보관·조리 문구를 채우지 않음',()=>{
 const p=ready(),d=fill_from_product(p,generate_draft(p,'sg','outer'));
 assert.equal(row(d,'instructions').text,'');assert.equal(row(d,'storage').text,'');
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
test('제조원: 제품 관리 이름만, 한글이면 번역 필요',()=>{
 const r=raw();confirm(r,'product.manufacturer_name','(주)가상떡공방');const p=map_product(validate_product(r));
 const m=row(fill_from_product(p,generate_draft(p,'sg','unit')),'manufacturer');assert.equal(m.text,'(주)가상떡공방');assert.equal(m.source_fill.translate,true);
 const r2=raw();confirm(r2,'product.manufacturer_name','Hyeum Co., Ltd.');const q=map_product(validate_product(r2));
 assert.equal(row(fill_from_product(q,generate_draft(q,'fr','unit')),'manufacturer').status,'candidate');
});
const entry=(value)=>({value,confirmed:true});
test('라벨 필수 사항 바로 반영: 입력하면 채우고, 비우면 비우고, 직접 수정한 줄·미리 채운 제조원은 유지',()=>{
 const r=raw();confirm(r,'product.manufacturer_name','Hyeum Co., Ltd.');const p=map_product(validate_product(r));
 const base=fill_from_product(p,generate_draft(p,'sg','unit'));
 const input={...empty_production(p,'sg','unit'),batch_id:'B',export_id:'E',manufactured_at:entry('2026-11-01'),lot:entry('L-1')};
 const pr=review_production(p,'sg','unit',input);
 const live=apply_production(base,pr);
 assert.equal(row(live,'lot').text,'L-1');assert.equal(row(live,'production_date').text,'2026-11-01');assert.equal(live.production_signature,pr.signature);
 assert.equal(row(live,'manufacturer').text,'Hyeum Co., Ltd.','생산분 제조원 값이 비면 미리 채운 이름 유지');
 const cleared=apply_production(live);assert.equal(row(cleared,'lot').text,'');assert.equal(cleared.production_signature,undefined);
 const edited=apply_production(edit_draft(base,'lot','MY-LOT'),pr);assert.equal(row(edited,'lot').text,'MY-LOT');
 assert.throws(()=>apply_production(generate_draft(p,'fr','unit'),pr));
});
