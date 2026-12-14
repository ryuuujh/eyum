// 12/9 추가 검증: 49(원재료 단위 알레르기 해소) · 51(부피 기준 kJ 누출·보류 사유 필터 범위).
// 모의 제품 응답만 사용한다. ★ 실제 AI·DB·브라우저·PDF·제품 API는 검증하지 않았다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {allergen_summary} from '../services/ai_translation.ts';
import {review_nutrition} from '../services/nutrition_review.ts';
import {review_nutrition_label} from '../services/nutrition_label.ts';
const base=()=>JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'));
const resum=r=>{r.summary={total:r.fields.length,usable:r.fields.filter(f=>f.usable).length,needs_check:r.fields.filter(f=>f.status==='needs_check').length,missing:r.fields.filter(f=>f.status==='missing'||f.status==='on_hold').length};return r;};
const conf=(r,k,v)=>{const f=r.fields.find(x=>x.key===k);Object.assign(f,{raw:v,value:typeof v==='string'?v:JSON.stringify(v),status:'confirmed',status_label:'확인됨',usable:true});};
const ing=(name,en,allergens=[],children=[],origin='국산')=>({name,name_en:en,origin,is_organic:false,is_additive:false,additive_function:null,ins_no:null,allergens,labeled_pct:null,pct_basis:null,children});
const mk=mut=>{const r=base();for(const f of r.fields.filter(x=>x.key.endsWith('.ingredients')))Object.assign(f,{status:'confirmed',status_label:'확인됨',usable:true});mut?.(r);return map_product(validate_product(resum(r)));};

// ───── 49: 같은 구성품 안에서도 원재료 단위로 해소 ─────
test('49 같은 구성품의 원재료 A(대두 등록)가 원재료 B(건새우, 등록 없음)의 의심을 풀지 않는다(FR·SG)',()=>{
 for(const c of ['fr','sg']){
  const p=mk(r=>{r.components[0].ingredients=[ing('간장','Soy sauce',['대두','밀']),ing('두부 건새우','Dried shrimp tofu'),ing('새우젓','Salted shrimp')];});
  const {unresolved}=allergen_summary(p,c,null);
  assert.ok(unresolved.some(x=>x.includes('건새우')),`${c} 건새우 의심 유지: ${unresolved.join('|')}`);
 }
});
test('49 (12/9 변경) 등록 allergens만으로는 해소되지 않고 원재료 자체의 allergen_status(confirmed)가 있어야 하며, 부모 상태는 자식에게 적용되지 않는다',()=>{
 // 변경 이유: 채주현 합의 — 의심 해제는 allergen_status가 confirmed 또는 not_applicable일 때만(칸이 없으면 유지).
 const only=(ings)=>mk(r=>{r.components[0].ingredients=ings;r.components.slice(1).forEach(c=>{c.ingredients=[];});});
 const reg=only([ing('건새우','Dried shrimp',['갑각류'])]);
 assert.equal(allergen_summary(reg,'sg',null).unresolved.length,1,'등록만으로는 유지');
 const own=only([{...ing('건새우','Dried shrimp',['갑각류']),allergen_status:'confirmed'}]);
 assert.equal(allergen_summary(own,'sg',null).unresolved.length,0,'자체 상태 confirmed → 해소');
 const parent=only([{...ing('복합양념','Seasoning',['갑각류'],[ing('건새우','Dried shrimp')]),allergen_status:'confirmed'}]);
 assert.ok(allergen_summary(parent,'sg',null).unresolved.some(x=>x.includes('건새우')),'부모 상태만으로는 자식 의심 유지');
 const child=only([ing('복합양념','Seasoning',[],[{...ing('건새우','Dried shrimp'),allergen_status:'not_applicable'}])]);
 assert.equal(allergen_summary(child,'fr',null).unresolved.length,0,'자식 자체 상태 → 해소');
});

// ───── 51: 부피 기준 kJ 누출·보류 사유 필터 ─────
const V={kcal:120,sodium_mg:80,carb_g:20,sugar_g:10,fat_g:4,sat_fat_g:1.5,trans_fat_g:0,cholesterol_mg:0,protein_g:3,fiber_g:1};
const liquid=(mut)=>mk(r=>{
 conf(r,'product.net_content_value',{value:0.5,unit:'L'});r.packs.unit.net_content=0.5;r.packs.unit.net_unit='L';
 const amts=[200,200,100];r.components.forEach((c,i)=>{c.unit='mL';c.amount=amts[i];c.quantity=1;c.nutrition.basis='100mL';c.nutrition.values={...V};});
 const t={};for(const k of Object.keys(V))t[k]=Math.round(V[k]*5*100)/100;
 r.nutrition={total:t,perServing:t,per100g:null,totalWeightG:null,heldReasons:['시연용 소스 한 포 실중량이 없어 100g당 계산 보류.'],eu:null};
 for(const f of r.fields.filter(x=>x.key.endsWith('.nutrition_source')))Object.assign(f,{status:'confirmed',status_label:'확인됨',usable:true});mut?.(r);});
test('51 질량 기준 100 g의 eu.kj·salt_g가 100 mL 표에 쓰이지 않는다(FR 에너지는 부속서 XIV 계산)',()=>{
 const p=liquid(r=>{r.nutrition.eu={kj:999,salt_g:9};});
 const n=review_nutrition_label(review_nutrition(p),'fr','unit');
 assert.equal(n.basis,'100 mL');
 assert.equal(n.rows.find(x=>x.key==='energy').value,'530 kJ / 126 kcal','999 kJ를 쓰지 않음');
 assert.ok(!JSON.stringify(n.rows).includes('999'));
});
test('51 원자료 합계와 불일치하면 값 출력이 차단된다(모든 값 비움 + 사유)',()=>{
 for(const c of ['fr','sg']){
  const n=review_nutrition_label(review_nutrition(liquid(r=>{r.nutrition.total.kcal=1;})),c,'unit');
  assert.ok(n.rows.every(x=>x.value===null),'값 전부 비움');
  assert.ok(n.reasons.some(x=>x.includes('API 전달값')));
 }
});
test('51 "실중량이 없어 100g당 계산 보류"만 무시하고 다른 보류 사유는 남긴다',()=>{
 const p=liquid(r=>{r.nutrition.heldReasons=['시연용 소스 한 포 실중량이 없어 100g당 계산 보류.','일부 구성품의 영양 표 자료가 보류됨.'];});
 const res=review_nutrition(p);
 assert.ok(res.held_reasons?.some?.(x=>x.includes('영양 표 자료'))??JSON.stringify(res).includes('영양 표 자료'),'다른 사유 유지');
 assert.ok(!JSON.stringify(res.held_reasons??[]).includes('100g당 계산 보류'),'정상 사유만 제거');
 assert.ok(p.nutrition.held_reasons.some(x=>x.includes('영양 표 자료')),'매퍼도 다른 사유 유지');
 assert.ok(!p.nutrition.held_reasons.some(x=>x.includes('100g당 계산 보류')));
});
test('51 일부 영양정보가 비어 있는 액상 제품: 기준은 100 mL, 미확인 사유 표시, 값은 0이 아니라 비움',()=>{
 const p=liquid(r=>{r.components.forEach(c=>{c.nutrition.values.fiber_g=null;});r.nutrition.total.fiber_g=null;});
 const n=review_nutrition_label(review_nutrition(p),'sg','unit');
 assert.equal(n.basis,'100 mL');
 assert.ok(n.reasons.some(x=>x.includes('미확인 영양성분')));
 assert.notEqual(n.rows.find(x=>x.key==='fiber_g')?.value,'0 g');
});
