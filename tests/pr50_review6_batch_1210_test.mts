// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr50_review6_batch_1210_test.mts
// 12/10 PR #50 6차(정현님): 자료 두 건에서 제품을 고르면 읽을 때 보류된 칸(근거에 없는 입수 77)이 다시 체크됐다. 제품을 여러 번 바꿔 고르거나 같은 제품 파일이 둘이어도 보류가 남는지 (가상 값)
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

test('제품을 여러 번 바꿔 골라도 근거가 없는 입수가 되살아나지 않는다',async()=>{
 const detail=await get_product_detail('demo-tteokbokki');
 const form=to_form(detail);form.p.name_ko='';form.p.name_en='';form.exp.units_per_ctn='';
 const catalog=catalog_for(detail);
 const get=(field)=>catalog.find(c=>c.key.startsWith('product:')&&c.key.endsWith(':'+field));
 const rows=[['가상 떡볶이','입수: 16팩'],['가상 라면','제조원: 가상식품']];
 const raw=[], work=[];
 for (const [i,[name,line]] of rows.entries()){
    const text='제품명: '+name+'\n'+line;
    const fields=[{id:get('name_ko').id,value:name,evidence:'제품명: '+name}];
    if(i===0) fields.push({id:get('units_per_ctn').id,value:'77',evidence:line});
    else fields.push({id:get('manufacturer_name').id,value:'가상식품',evidence:line});
    globalThis.reply={fields,new_components:[],extra_nutrients:[],mentioned_products:[]};
    process.env.OPENAI_API_KEY='offline';process.env.OPENAI_MODEL='offline';
    const r=await read_material({form},text,{},name+'.txt');
    delete process.env.OPENAI_API_KEY;delete process.env.OPENAI_MODEL;
    assert.ok(r.changes.some(c=>c.key===get('name_ko').key),JSON.stringify(r));
    raw.push({i,changes:r.changes,warnings:r.warnings,others:r.other_products??[]});
    work.push({base:{},name:name+'.txt',clean:text,skip:false});
 }
 const amount=raw[0].changes.find(c=>c.key===get('units_per_ctn').key);assert.ok(amount?.hold,'개별 자료 읽기에서 이미 보류');
 let items;
 const setItems=v=>{items=typeof v==='function'?v(items):v;};
 const noop=()=>{};
 const settle=bind('settle',{target:{form},comp_current:bind('comp_current',{}),...comps,...holds,enforce_name:holds.enforce_product_name,setItems,setMerged:noop,setCompChoice:noop,setRawComps:noop,show_file:noop,setNotice:noop,setPhase:noop});
 settle(work,raw,{});
 assert.ok(items[0].picked.length===0 && items[1].picked.length===0);
 const pick=bind('pick_group',{setItems,enforce_name:holds.enforce_product_name,name_key:bind('name_key',{}),groups:[{idx:[0]},{idx:[1]}]});
 pick(1); pick(0); pick(1); pick(0);
 const checked=items.map(it=>it.result.changes.filter(c=>it.picked.includes(c.key)));
 const accepted=validate_import_selection(form,checked).accepted;
 apply_all(form,accepted.flat());
 console.log({holdWhenRead:amount.hold,product:form.p.name_ko,unitsAfterPickingProduct:form.exp.units_per_ctn});
 assert.equal(form.p.name_ko,rows[0][0]);assert.equal(accepted.flat().some(c=>c.key===amount.key),false);assert.notEqual(String(form.exp.units_per_ctn),'77');
});

test('자료 세 건에서 제품만 골랐을 때 근거가 없는 입수가 되살아나지 않는다',async()=>{
 const detail2=await get_product_detail('demo-tteokbokki');
 const form=to_form(detail2);form.p.name_ko='';form.p.name_en='';form.exp.units_per_ctn='';
 const catalog=catalog_for(detail2);
 const get=(field)=>catalog.find(c=>c.key.startsWith('product:')&&c.key.endsWith(':'+field));
 const rows=[['가상 떡볶이','입수: 16팩'],['가상 라면','제조원: 가상식품'],['가상 떡볶이','제조원: 가상식품']];
 const raw=[], work=[];
 for (const [i,[name,line]] of rows.entries()){
    const text='제품명: '+name+'\n'+line;
    const fields=[{id:get('name_ko').id,value:name,evidence:'제품명: '+name}];
    if(i===0) fields.push({id:get('units_per_ctn').id,value:'77',evidence:line});
    else fields.push({id:get('manufacturer_name').id,value:'가상식품',evidence:line});
    globalThis.reply={fields,new_components:[],extra_nutrients:[],mentioned_products:[]};
    process.env.OPENAI_API_KEY='offline';process.env.OPENAI_MODEL='offline';
    const r=await read_material({form},text,{},name+'.txt');
    delete process.env.OPENAI_API_KEY;delete process.env.OPENAI_MODEL;
    assert.ok(r.changes.some(c=>c.key===get('name_ko').key),JSON.stringify(r));
    raw.push({i,changes:r.changes,warnings:r.warnings,others:r.other_products??[]});
    work.push({base:{},name:name+'.txt',clean:text,skip:false});
 }
 const amount=raw[0].changes.find(c=>c.key===get('units_per_ctn').key);assert.ok(amount?.hold,'개별 자료 읽기에서 이미 보류');
 let items;
 const setItems=v=>{items=typeof v==='function'?v(items):v;};
 const noop=()=>{};
 const settle=bind('settle',{target:{form},comp_current:bind('comp_current',{}),...comps,...holds,enforce_name:holds.enforce_product_name,setItems,setMerged:noop,setCompChoice:noop,setRawComps:noop,show_file:noop,setNotice:noop,setPhase:noop});
 settle(work,raw,{});
 assert.ok(items[0].picked.length===0 && items[1].picked.length===0);
 const pick=bind('pick_group',{setItems,enforce_name:holds.enforce_product_name,name_key:bind('name_key',{}),groups:[{idx:[0,2]},{idx:[1]}]});
 pick(0);
 const checked=items.map(it=>it.result.changes.filter(c=>it.picked.includes(c.key)));
 const accepted=validate_import_selection(form,checked).accepted;
 apply_all(form,accepted.flat());
 console.log({holdWhenRead:amount.hold,product:form.p.name_ko,unitsAfterPickingProduct:form.exp.units_per_ctn});
 assert.equal(form.p.name_ko,rows[0][0]);assert.equal(accepted.flat().some(c=>c.key===amount.key),false);assert.notEqual(String(form.exp.units_per_ctn),'77');
});

