import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createRequire,registerHooks} from 'node:module';
import {compileFunction} from 'node:vm';

for(const name of Object.keys(process.env)) if(/SUPABASE|OPENAI|SERVICE_KEY|DATABASE_URL/.test(name)) delete process.env[name];
process.env.PRODUCT_SAMPLE_MODE='1';
globalThis.fetch=async()=>{throw Error('offline test');};
const stub='export default class Mock {responses={parse:async()=>({output_parsed:globalThis.reply})}}';
registerHooks({resolve(name,c,next){
  if(name==='next/cache'||name==='next/cache.js')return {shortCircuit:true,url:'data:text/javascript,export function revalidatePath(){}'};
  if(name==='openai')return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(stub)};
  return next(name,c);
}});
const {get_product_detail}=await import('@/features/products/data');
const {to_form}=await import('@/features/products/form');
const {read_material}=await import('@/features/products/save');
const {catalog_for}=await import('@/features/products/extract');
const {validate_import_selection}=await import('@/features/products/import_validation');
const {apply_all}=await import('@/features/products/apply_changes');
const holds=await import('@/features/products/holds');
const comps=await import('@/features/products/component_match');
const ts=createRequire(resolve('package.json'))('typescript');
const source=resolve('src/features/products/components/batch_flow.tsx');
const ast=ts.createSourceFile(source,readFileSync(source,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const expressions=new Map();
function visit(n){
  if(ts.isVariableDeclaration(n)&&n.name.text&&n.initializer)expressions.set(n.name.text,n.initializer.getText(ast));
  ts.forEachChild(n,visit);
}
visit(ast);
function bind(name,dependencies){
  const js=ts.transpileModule('const result = '+expressions.get(name),{compilerOptions:{target:ts.ScriptTarget.ESNext}}).outputText;
  return compileFunction(js+'\nreturn result;',Object.keys(dependencies))(...Object.values(dependencies));
}

// 12/10 PR #50 머지 전(정현님 6차 선택 상태 재현 b9d9f3d): 보류된 입수가 제품 고르기·포장값 사용으로 다시 체크되지 않고, 직접 해제한 칸이 구성품 연결로 다시 체크되지 않는다
for (const mode of ['다른 제품 파일에서 제품명만 선택','같은 제품 파일에서 A 포장값 사용','같은 제품 파일에서 B 포장값 사용']) {
  test(mode,async()=>{
    const detail=await get_product_detail('demo-tteokbokki');
    const original=to_form(detail);
    const form=structuredClone(original);
    if(mode.startsWith('다른')) {form.p.name_ko='';form.p.name_en='';}
    form.exp.units_per_ctn='';
    const catalog=catalog_for(detail);
    const field=(k)=>catalog.find(c=>c.key.startsWith('product:')&&c.key.endsWith(':'+k));
    const qty=field('units_per_ctn').key;
    const first=mode.startsWith('다른')?'가상 떡볶이':form.p.name_ko;
    const second=mode.startsWith('다른')?'가상 라면':first;
    const raws=[],work=[];
    for(const [i,[name,actual,offered]] of [[first,'16','77'],[second,'24','24']].entries()){
      const filename=(i?'자료B':'자료A')+'.txt';
      const text='제품명: '+name+'\n입수: '+actual+'팩';
      globalThis.reply={fields:[
        {id:field('name_ko').id,value:name,evidence:'제품명: '+name},
        {id:field('units_per_ctn').id,value:offered,evidence:'입수: '+actual+'팩'},
      ],new_components:[],extra_nutrients:[],mentioned_products:[]};
      process.env.OPENAI_API_KEY='offline';process.env.OPENAI_MODEL='offline';
      let read;
      try {read=await read_material({form},text,{},filename);}
      finally {delete process.env.OPENAI_API_KEY;delete process.env.OPENAI_MODEL;}
      if(mode.startsWith('다른')) assert.ok(read.changes.some(c=>c.key===field('name_ko').key),'제품명 선택 화면 조건');
      const entry=read.changes.find(c=>c.key===qty);
      if(i===0)assert.ok(entry?.hold,'16팩 원문에서 77팩은 처음부터 보류');
      else if(!mode.startsWith('다른')) assert.equal(entry?.hold,undefined,'24팩은 정상 대조');
      const changes=read.changes.map(c=>({...c,material_group:i,material_source:filename}));
      raws.push({i,changes,warnings:read.warnings,others:read.other_products??[]});
      work.push({base:{},name:filename,clean:text,skip:false});
    }
    let items;
    const setItems=(value)=>{items=typeof value==='function'?value(items):value;};
    const noop=()=>{};
    bind('settle',{target:{form},comp_current:bind('comp_current',{}),...comps,...holds,enforce_name:holds.enforce_product_name,setItems,setMerged:noop,setCompChoice:noop,setRawComps:noop,show_file:noop,setNotice:noop,setPhase:noop})(work,raws,{});
    assert.ok(!items[0].picked.includes(qty));
    const before=items[0].hold[qty];
    if(mode.startsWith('다른')){
      bind('pick_group',{setItems,enforce_name:holds.enforce_product_name,name_key:bind('name_key',{}),groups:[{idx:[0]},{idx:[1]}]})(0);
    }else{
      const fileIndex=mode.includes('B 포장')?1:0;
      const packaging_keys=bind('packaging_keys',{});
      bind('pick_packaging',{setItems,enforce_name:holds.enforce_product_name,packaging_keys,...holds})(fileIndex);
    }
    const checked=items.map(it=>it.result.changes.filter(c=>it.picked.includes(c.key)));
    const accepted=validate_import_selection(form,checked).accepted;
    apply_all(form,accepted.flat());
    const {save_product}=await import('@/features/products/save');
    // 값을 읽은 후 정상적인 제품 저장 및 재조회. 새 제품의 필수 칸은 예시 제품에서 가져왔다.
    if(!form.p.name_ko) form.p.name_ko=first; 
    const saved=await save_product(form,undefined,original);
    assert.ok(saved.ok,JSON.stringify(saved));
    const again=await get_product_detail('demo-tteokbokki');
    const stored=again.exportInfo?.units_per_ctn;
    console.log({mode,firstReason:raws[0].changes.find(c=>c.key===qty).hold,before,after:items[0].hold[qty],stored});
    if(mode.includes('B 포장')) assert.equal(String(stored),'24');
    else {assert.ok(!accepted[0].some(c=>c.key===qty),'원문과 다른 입수를 개별 확인하지 않음');assert.notEqual(String(stored),'77');}
  });
}



test('입수를 명시적으로 뺀 뒤 구성품만 연결해도 해제는 유지된다',async()=>{
 const code='demo-tteokbokki';
 const detail=await get_product_detail(code), base=to_form(detail), form=structuredClone(base);
 const catalog=catalog_for(detail);
 const units=catalog.find(c=>c.key.endsWith(':units_per_ctn'));
 const target=form.comps.find(c=>c.name.includes('소스'));
 const testCount=String(Number(base.exp.units_per_ctn)===21?24:21);
 const texts=['제품명: '+form.p.name_ko+'\n입수: '+testCount+'팩/CTN', '제품명: '+form.p.name_ko+'\n구성품: Apple Sauce\n내용량: 25 g'];
 const raw=[],work=[];
 for(const [i,text] of texts.entries()){
   globalThis.reply={fields:i===0?[{id:units.id,value:testCount,evidence:'입수: '+testCount+'팩/CTN'}]:[],new_components:i===1?[{name:'Apple Sauce',fields:[{key:'amount',value:'25 g',evidence:'내용량: 25 g'}]}]:[],extra_nutrients:[],mentioned_products:[]};
   process.env.OPENAI_API_KEY='offline';process.env.OPENAI_MODEL='offline';
   const r=await read_material({form},text,{},'파일'+i+'.txt');
   delete process.env.OPENAI_API_KEY;delete process.env.OPENAI_MODEL;
   assert.ok(r.changes.length,JSON.stringify(r));
   raw.push({i,changes:r.changes,warnings:r.warnings,others:r.other_products??[]});
   work.push({base:{},name:'파일'+i+'.txt',clean:text,skip:false});
 }
 let items;
 const setItems=v=>{items=typeof v==='function'?v(items):v;};
 const noop=()=>{};
 const settle=bind('settle',{target:{form},comp_current:bind('comp_current',{}),...comps,...holds,enforce_name:holds.enforce_product_name,setItems,setMerged:noop,setCompChoice:noop,setRawComps:noop,show_file:noop,setNotice:noop,setPhase:noop});
 settle(work,raw,{});
 assert.ok(items[0].picked.includes(units.key),'입수가 처음에는 기본 체크됨');
 assert.ok(comps.new_component_names(raw[1].changes).includes('Apple Sauce'));
 const patch=bind('patch',{setItems,enforce_name:holds.enforce_product_name});
 patch(0,{picked:items[0].picked.filter(k=>k!==units.key)});
 assert.equal(items[0].picked.includes(units.key),false,'입수 칸만 직접 체크 해제');
 const selected=()=>items.map(it=>it.result.changes.filter(c=>it.picked.includes(c.key)));
 assert.ok(!validate_import_selection(form,selected()).accepted.flat().some(c=>c.key===units.key),'현재 적용하면 입수가 빠지는 대조');
 const choose=bind('choose_comp',{last_read:{current:{work,got:raw}},comp_choice:{},settle});
 choose('Apple Sauce',target.id);
 const accepted=validate_import_selection(form,selected()).accepted.flat();
 apply_all(form,accepted);
 const {save_product}=await import('@/features/products/save');
 const saved=await save_product(form,undefined,base);assert.ok(saved.ok,JSON.stringify(saved));
 const fresh=await get_product_detail(code);
 console.log({before:base.exp.units_per_ctn,source:testCount,selected:accepted.some(c=>c.key===units.key),stored:fresh.exportInfo?.units_per_ctn});
 assert.equal(String(fresh.exportInfo?.units_per_ctn ?? ""),String(base.exp.units_per_ctn),'입수 해제 후 다른 파일의 소스만 연결했으니 기존 입수는 남아야 함');
});


// 12/10 PR #50 머지 전 스스로 점검: 같은 종류(담당자가 직접 고른 동작은 해제 기억을 지우고, 다른 동작은 지우지 않음)
test('직접 해제 기억: 다시 읽어도 같은 값이면 유지, 값이 바뀌면 잊음, 직접 다시 체크하면 지움',()=>{
  const ch=(key,value)=>({key,label:key,value,old:'',evidence:'x'});
  const prev=[{name:'A.txt',result:{changes:[ch('product:p:units_per_ctn','21'),ch('product:p:unit_gross_g','180')]},picked:['product:p:unit_gross_g'],unpicked:['product:p:units_per_ctn'],hold:{}}];
  const same=[{name:'A.txt',result:{changes:[ch('product:p:units_per_ctn','21'),ch('product:p:unit_gross_g','180')]},picked:['product:p:units_per_ctn','product:p:unit_gross_g'],hold:{}}];
  const kept=holds.keep_unpicks(prev,same);
  assert.deepEqual(kept[0].picked,['product:p:unit_gross_g']);
  assert.deepEqual(kept[0].unpicked,['product:p:units_per_ctn']);
  const changed=[{name:'A.txt',result:{changes:[ch('product:p:units_per_ctn','24')]},picked:['product:p:units_per_ctn'],hold:{}}];
  assert.deepEqual(holds.keep_unpicks(prev,changed)[0].picked,['product:p:units_per_ctn'],'값이 바뀐 새 자료는 새로 판단');
  let items=structuredClone(prev);
  const setItems=(v)=>{items=typeof v==='function'?v(items):v;};
  const patch=bind('patch',{setItems,enforce_name:holds.enforce_product_name});
  patch(0,{picked:[...items[0].picked,'product:p:units_per_ctn']});
  assert.ok(items[0].picked.includes('product:p:units_per_ctn'),'직접 다시 체크하면 체크됨');
  assert.deepEqual(items[0].unpicked,[]);
  patch(0,{picked:[]});
  assert.deepEqual([...items[0].unpicked].sort(),['product:p:unit_gross_g','product:p:units_per_ctn']);
  const out=holds.enforce_product_name(items.map(it=>({...it,picked:['product:p:units_per_ctn']})));
  assert.deepEqual(out[0].picked,[],'다른 동작이 다시 넣은 해제 칸은 빠짐');
});
