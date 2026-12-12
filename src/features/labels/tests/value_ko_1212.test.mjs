// 2026-12-12 유정현 안내(제품 관리 PR #60): /api/products/[code]?for=라벨 의 cooking_en·caution_en 줄에 value_ko(한국어 값)가 생김.
//  - 원문이 한국어면 원문 그대로, 영어면 제품 담당자 확인 뒤 만든 한국어 번역, 번역 전이면 null. 원문을 영어로 가정하지 않음.
//  - 담당자 결정 "value_ko 기준": 영어 원문을 번역해야 할 때(FR 등)는 value_ko를 번역 원문으로 보낸다. SG 영어 원문은 그대로 쓰고 value_ko는 한국어 뜻으로만.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft} from '../services/label_generator.ts';
import {fill_from_product} from '../services/source_fill.ts';
import {build_ai_request,free_text_source} from '../services/ai_translation.ts';

const base=()=>JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'));
const set=(r,k,v,ko)=>{let f=r.fields.find(x=>x.key===k);if(!f){f={key:k,scope:'product',component:null,field:k.split('.').pop(),label:k,value:null,raw:null,status:'missing',usable:false};r.fields.push(f);}
 Object.assign(f,{raw:v,value:v,status:'confirmed',status_label:'확인됨',usable:true});if(ko!==undefined)f.value_ko=ko;};
const resum=r=>{r.summary={total:r.fields.length,usable:r.fields.filter(f=>f.usable).length,needs_check:r.fields.filter(f=>f.status==='needs_check').length,missing:r.fields.filter(f=>f.status==='missing'||f.status==='on_hold').length};return r;};
const mk=(cook,cook_ko,caut,caut_ko)=>{const r=base();set(r,'product.cooking_en',cook,cook_ko);set(r,'product.caution_en',caut,caut_ko);return map_product(validate_product(resum(r)));};
const row=(p,c,k)=>fill_from_product(p,generate_draft(p,c,'unit')).rows.find(x=>x.key===k);
const req_text=(p,c,id)=>build_ai_request(p,c).texts.find(t=>t.id===id);

const EN_COOK='Boil in water for 3 minutes.', KO_COOK='물에 3분간 끓이세요.';
const EN_CAUT='Keep frozen at -18℃ or below.', KO_CAUT='-18℃ 이하에서 냉동 보관하세요.';

test('value_ko 응답 그대로 통과(검증기가 새 칸을 지우지 않음)',()=>{
 const p=mk(EN_COOK,KO_COOK,EN_CAUT,KO_CAUT);
 assert.equal(p.source.fields.find(f=>f.key==='product.cooking_en').value_ko,KO_COOK);
});

test('FR + 영어 원문 + value_ko → value_ko(한국어)를 번역 원문으로 보냄 · 줄 이유에 value_ko 표시 · 한국어 뜻 = value_ko',()=>{
 const p=mk(EN_COOK,KO_COOK,EN_CAUT,KO_CAUT);
 assert.deepEqual(req_text(p,'fr','instructions'),{id:'instructions',source:KO_COOK,source_lang:'ko'});
 assert.deepEqual(req_text(p,'fr','precaution'),{id:'precaution',source:KO_CAUT,source_lang:'ko'});
 const r=row(p,'fr','instructions');
 assert.equal(r.status,'pending'); assert.equal(r.text,KO_COOK); assert.equal(r.meaning,KO_COOK);
 assert.match(r.reason,/한국어 값\(value_ko, 영어 원문의 확인된 번역\) · 프랑스어 번역 필요/);
 assert.deepEqual(r.source_fill,{field:'product.cooking_en',language:'ko',translate:true});
});

test('SG + 영어 원문 → 번역 없이 그대로 · value_ko는 한국어 뜻으로만 · 요청에 안 넣음',()=>{
 const p=mk(EN_COOK,KO_COOK,EN_CAUT,KO_CAUT);
 assert.equal(req_text(p,'sg','instructions'),undefined);
 assert.equal(req_text(p,'sg','precaution'),undefined);
 const r=row(p,'sg','instructions');
 assert.equal(r.status,'candidate'); assert.equal(r.text,EN_COOK); assert.equal(r.meaning,KO_COOK);
 assert.equal(row(p,'sg','precaution').text,EN_CAUT,'-18℃ 부호 유지');
});

test('한국어 원문(value_ko = 원문) → 두 나라 모두 한국어 원문 번역 · 숫자에 붙은 -18℃ 그대로',()=>{
 const p=mk(KO_COOK,KO_COOK,KO_CAUT,KO_CAUT);
 for(const c of ['fr','sg']){
  assert.deepEqual(req_text(p,c,'instructions'),{id:'instructions',source:KO_COOK,source_lang:'ko'});
  assert.deepEqual(req_text(p,c,'precaution'),{id:'precaution',source:KO_CAUT,source_lang:'ko'});
 }
 assert.ok(row(p,'fr','precaution').text.startsWith('-18℃'));
});

test('번역 전(value_ko null)·예전 응답(value_ko 없음) → 지금처럼 영어 원문 번역(FR) · SG 그대로',()=>{
 for(const ko of [null,undefined,'  ','모름']){
  const p=mk(EN_COOK,ko,EN_CAUT,ko);
  assert.deepEqual(req_text(p,'fr','instructions'),{id:'instructions',source:EN_COOK,source_lang:'en'});
  assert.deepEqual(req_text(p,'fr','precaution'),{id:'precaution',source:EN_CAUT,source_lang:'en'});
  assert.equal(req_text(p,'sg','instructions'),undefined);
  const r=row(p,'fr','instructions'); assert.equal(r.text,EN_COOK); assert.equal(r.meaning,null); assert.match(r.reason,/영어 원문 · 프랑스어 번역 필요/);
 }
});

test('SG + 영어로 확신 못 하는 주의 문구 → value_ko가 있으면 value_ko 번역',()=>{
 const odd='Conserver au congélateur.';
 const p=mk(EN_COOK,KO_COOK,odd,'냉동 보관하세요.');
 assert.deepEqual(req_text(p,'sg','precaution'),{id:'precaution',source:'냉동 보관하세요.',source_lang:'ko'});
 assert.equal(row(p,'sg','precaution').text,'냉동 보관하세요.');
});

test('요청과 줄 채우기가 같은 규칙(free_text_source 한 곳)',()=>{
 const s=f=>readFileSync(new URL(`../services/${f}`,import.meta.url),'utf8');
 assert.match(s('source_fill.ts'),/free_text_source\(product, 'product\.caution_en'/);
 assert.match(s('source_fill.ts'),/free_text_source\(product, 'product\.cooking_en'/);
 assert.equal((s('source_fill.ts').match(/confirmed_text\(product, 'product\.(cooking|caution)_en'\)/g)??[]).length,0);
 assert.equal((s('ai_translation.ts').match(/confirmed_text\(product, 'product\.(cooking|caution)_en'\)/g)??[]).length,0);
 assert.equal(free_text_source(mk(EN_COOK,KO_COOK,EN_CAUT,KO_CAUT),'product.cooking_en','fr').from_value_ko,true);
});

// 2026-12-13 유정현 추가 검증: "프랑스어와 일본어 조리방법에 한국어 번역값을 넣어 SG 라벨을 생성해 보니, 주의 문구는 한국어 기준 번역 요청이 들어가는데
// 조리방법은 외국어 원문이 그대로 들어가고 번역 요청에서도 제외" → 조리방법도 주의 문구와 같은 언어 판별을 쓴다(ai_translation.ts·source_fill.ts).
const FR_COOK='Faire bouillir 5 minutes dans l\'eau.', JA_COOK='電子レンジで2分温めてください。', DE_COOK='Mikrowelle 2 Minuten erhitzen.';
const FR_CAUT='Conserver au congélateur à -18℃.';
for(const [name,cook] of [['프랑스어',FR_COOK],['일본어',JA_COOK],['독일어',DE_COOK]]){
 test(`SG + ${name} 조리방법 + value_ko → value_ko(한국어)를 영어로 번역 요청 · 원문을 라벨에 그대로 넣지 않음(주의 문구와 같음)`,()=>{
  const p=mk(cook,KO_COOK,FR_CAUT,KO_CAUT);
  assert.deepEqual(req_text(p,'sg','instructions'),{id:'instructions',source:KO_COOK,source_lang:'ko'});
  assert.deepEqual(req_text(p,'sg','precaution'),{id:'precaution',source:KO_CAUT,source_lang:'ko'},'주의 문구는 원래대로');
  const r=row(p,'sg','instructions');
  assert.equal(r.status,'pending'); assert.notEqual(r.text,cook,'외국어 원문을 확정 후보로 쓰지 않음');
  assert.equal(r.text,KO_COOK); assert.match(r.reason,/한국어 값\(value_ko, 영어 원문의 확인된 번역\) · 영어 번역 필요/);
  assert.deepEqual(r.source_fill,{field:'product.cooking_en',language:'ko',translate:true});
  assert.deepEqual(free_text_source(p,'product.cooking_en','sg'),{text:KO_COOK,language:'ko',ko:KO_COOK,translate:true,from_value_ko:true});
 });
}
test('SG + 외국어 조리방법 + value_ko 없음 → 그대로 쓰지 않고 원문을 번역 요청 · 이유에 "영어로 보이지 않음"',()=>{
 const p=mk(JA_COOK,null,EN_CAUT,KO_CAUT);
 assert.deepEqual(req_text(p,'sg','instructions'),{id:'instructions',source:JA_COOK,source_lang:'en'});
 const r=row(p,'sg','instructions');
 assert.equal(r.status,'pending'); assert.match(r.reason,/원문\(영어로 보이지 않음 · 한국어 값 없음\) · 영어 번역 필요/);
 assert.equal(row(p,'sg','precaution').status,'candidate','영어 주의 문구는 그대로');
});
test('SG + 흔한 영어 조리방법은 지금처럼 그대로(번역 요청 없음)',()=>{
 for(const cook of ['Add hot water.','Microwave for 2 minutes.','Boil water, add rice cake and sauce, stir 3 min.','Heat in microwave 1 min 30 sec.','Cook in pan 3-4 min.']){
  const p=mk(cook,KO_COOK,EN_CAUT,KO_CAUT);
  assert.equal(req_text(p,'sg','instructions'),undefined,cook);
  assert.equal(row(p,'sg','instructions').status,'candidate',cook);
 }
});
