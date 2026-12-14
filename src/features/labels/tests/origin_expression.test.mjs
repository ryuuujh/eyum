// 12/9: AI가 원산지 칸에 "Korean"·"Domestic"·"Origine coréenne"처럼 나라 이름이 아닌 표현을 써서 정상 번역이 전부 "대조할 수 없음"으로 거절되던 문제.
// 원산지 칸을 읽을 때만 형용사형·Domestic을 같은 나라로 보며, 다른 나라로 바뀐 경우는 계속 잡는다. 모의 입력만 사용(실제 AI 호출 없음).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {origin_problems,countries_in,canonical_origin} from '../services/ai_checks.ts';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {build_ai_request,validate_ai_response} from '../services/ai_translation.ts';
test('등록 원산지와 같은 나라를 나타내는 표현은 통과한다(국산: Korea·Korean·Domestic·Origine coréenne, 이탈리아산: Italy·Italian·Origine italienne)',()=>{
 for(const w of ['Korea','Korean','Domestic','Origine coréenne','Corée','Product of Korea'])assert.deepEqual(origin_problems('쌀가루','국산',{name_text:'Rice flour',origin_text:w}),[],w);
 for(const w of ['Italy','Italian','Origine italienne','Italie'])assert.deepEqual(origin_problems('토마토 퓌레','이탈리아산',{name_text:'Tomato purée',origin_text:w}),[],w);
});
test('다른 나라로 바뀌거나 등록과 맞지 않는 표현은 계속 잡는다',()=>{
 assert.ok(origin_problems('쌀가루','국산',{name_text:'Rice flour',origin_text:'Italy'}).some(x=>x.includes('원산지 변경')));
 assert.ok(origin_problems('쌀가루','이탈리아산',{name_text:'Rice flour',origin_text:'Domestic'}).some(x=>x.includes('원산지 변경')));
 assert.ok(origin_problems('쌀가루','국산',{name_text:'Rice flour',origin_text:null}).some(x=>x.includes('누락')));
 assert.ok(origin_problems('쌀가루','국산',{name_text:'Rice flour',origin_text:'Somewhere nice'}).length>0);
});
test('원재료명(name_text)에는 형용사형을 나라로 보지 않는다("French fries"·"Chinese cabbage" 오탐 방지)',()=>{
 assert.deepEqual([...countries_in('French fries')],[]);assert.deepEqual([...countries_in('Chinese cabbage')],[]);
 assert.deepEqual(origin_problems('감자튀김','국산',{name_text:'French fries',origin_text:'Korea'}),[]);
});

test('규칙: 원재료 원산지 "(국산)"은 한국산 — 등록 원산지가 국산·국내산·한국산·한국·대한민국이면 라벨에는 Korea(FR: Corée)로 쓰고, 그 밖의 원산지는 바꾸지 않는다',()=>{
 for(const o of ['국산','국내산','한국산','한국','대한민국',' 국산 ']){assert.equal(canonical_origin(o,'sg'),'Korea',o);assert.equal(canonical_origin(o,'fr'),'Corée',o);}
 for(const o of ['이탈리아산','수입산','중국','',null,undefined])assert.equal(canonical_origin(o,'sg'),null,String(o));
});
test('AI가 "Domestic"·"Korean"·"Origine coréenne"으로 써도 응답 결과의 원산지는 Korea/Corée로 통일되고 다른 나라 원산지는 그대로다(모의 응답)',()=>{
 const r=JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'));
 for(const f of r.fields.filter(x=>x.key.endsWith('.ingredients')))Object.assign(f,{status:'confirmed',status_label:'확인됨',usable:true});
 r.summary={total:r.fields.length,usable:r.fields.filter(f=>f.usable).length,needs_check:r.fields.filter(f=>f.status==='needs_check').length,missing:r.fields.filter(f=>f.status==='missing'||f.status==='on_hold').length};
 const p=map_product(validate_product(r));
 for(const [c,words] of [['sg',['Domestic','Korean','Korea']],['fr',['Origine coréenne','Corée','Domestique']]]){
  for(const w of words){
   const req=build_ai_request(p,c);
   const raw={texts:[],components:req.components.map(x=>({ref:x.ref,name_text:'N',name_back_ko:x.name,cross_contact:null,ingredients:x.ingredients.map(i=>({path:i.path,name_text:'Ing',origin_text:i.origin?(i.origin==='국산'?w:'Italy'):null,back_ko:i.name,allergens:[],uncertain:false}))}))};
   const res=validate_ai_response(req,raw,'mock');
   for(const comp of res.components)for(const i of comp.ingredients){const reg=req.components.find(x=>x.ref===comp.ref).ingredients.find(y=>y.path===i.path).origin;
    if(reg==='국산'){assert.equal(i.origin_text,c==='fr'?'Corée':'Korea',`${c}/${w}`);assert.equal(i.conflict,false,`${c}/${w}`);}}
  }
 }
});
test('12/9: "미확인"·"미등록" 같은 미-접두 원문을 부정으로 보므로 정상 번역("non confirmé"·"Supplier unconfirmed")을 부정 의미 추가로 오탐하지 않는다',async()=>{
 const {negation_added}=await import('../services/ai_checks.ts');
 for(const [src,tgt] of [['공급사 미확인','Fournisseur non confirmé'],['공급사 미확인','Supplier unconfirmed'],['미등록','Not registered'],['미사용','Non utilisé']])assert.equal(negation_added(src,tgt),false,`${src} → ${tgt}`);
 assert.equal(negation_added('밀을 사용한 시설에서 제조','Manufactured in a facility that does not use wheat'),true,'진짜 부정 추가는 계속 잡는다');
});
test('12/9: 원문 "미확인"의 번역이 부정 의미 누락으로 오탐되지 않는다(영어 unconfirmed·프랑스어 non confirmé·inconnu)',async()=>{
 const {has_target_negation}=await import('../services/ai_checks.ts');
 for(const t of ['Supplier unconfirmed','Supplier unverified','Fournisseur non confirmé','Fournisseur inconnu','Not registered'])assert.equal(has_target_negation(t),true,t);
 assert.equal(has_target_negation('Confirmed by the supplier'),false);
});
