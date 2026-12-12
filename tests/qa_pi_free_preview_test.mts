// Node 24. PR checkout root: node --import ./tests/ts_resolve_hook.mjs --test <file>
// Render the real PI panel and invoke its import button, then the same CI update callback.
import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks, createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compileFunction } from 'node:vm';
const require = createRequire(resolve('package.json'));
const ts = require('typescript');
let cursor = 0;
let cells = [];
globalThis.__piTestState = (initial) => {
  const i = cursor++;
  if (!(i in cells)) cells[i] = initial;
  return [cells[i], v => cells[i] = typeof v === 'function' ? v(cells[i]) : v];
};
registerHooks({ resolve(spec, ctx, next) {
  if (spec === '@/components/ui/modal') return {shortCircuit:true,url:'data:text/javascript,export const Modal=({children})=>children;'};
  if (spec === 'react' && ctx.parentURL?.includes('pi_import_panel.tsx'))
    return { shortCircuit: true, url: 'data:text/javascript,export const useState = globalThis.__piTestState;' };
  return next(spec, ctx);
}});
const { PiImportPanel, set_path } = await import('@/features/export_documents/components/pi_import_panel');
const { fresh_doc } = await import('@/features/export_documents/defaults');
const { doc_currency } = await import('@/features/export_documents/calc');
const { pi_price_check_after } = await import('@/features/export_documents/pi_import');
function walk(el, visit) {
 if (Array.isArray(el)) { el.forEach(c => walk(c,visit)); return; }
 if (!el || typeof el !== 'object') return;
 visit(el);
 walk(el.props?.children,visit);
}
function text(el) {
 if (Array.isArray(el)) return el.map(text).join('');
 if (el == null || typeof el==='boolean') return '';
 if (typeof el!=='object') return String(el);
 return text(el.props.children);
}
function one(el,pred) { let hit; walk(el,x=>{if(pred(x))hit=x}); return hit; }
function applyHandler(d) {
 const path = 'src/features/export_documents/components/cipl_screen.tsx';
 const ast=ts.createSourceFile(path,readFileSync(path,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 let handler;
 function find(node) {if(ts.isFunctionDeclaration(node)&&node.name?.text==='apply_pi')handler=node;ts.forEachChild(node,find);}
 find(ast); assert.ok(handler,'Could not find apply_pi');
 const js=ts.transpileModule(handler.getText(ast),{compilerOptions:{target:ts.ScriptTarget.ESNext}}).outputText;
 return compileFunction(js+'\nreturn apply_pi;', ['store','doc_currency','update','show','set_path','pi_price_check_after'])(
  {doc:d}, doc_currency, cb=>cb(d), ()=>{}, set_path, pi_price_check_after);
}
const prod = (name) => ({code:name,name_ko:name,name_en:name,net_content:180,net_unit:'g',units_per_ctn:10});
const csv = ['PROFORMA INVOICE','Currency,EUR','No.,Description,Quantity,Unit,Unit Price,Amount',
'1,Regular Product 180g,5,EA,EUR 2,10','2,Sample Product 180g,3,EA,TBD,'].join('\n');
async function simulate(oldPrice) {
 const doc=fresh_doc(); doc.currency='USD';doc.items={'Regular Product':{ctn:1,price:7},'Sample Product':{ctn:1,price:oldPrice}};
 const props={country:'fr',products:[prod('Regular Product'),prod('Sample Product')],doc,onApply:applyHandler(doc),onMessage:(t)=>{throw Error(t)}};
 const render=()=>{cursor=0;return PiImportPanel(props);};
 cells=[]; const input=one(render(),e=>e.type==='input'&&e.props.type==='file');
 input.props.onChange({target:{files:[new File([csv],'preview.csv')]}});
 for(let i=0;i<80&&!cells[2];i++)await new Promise(r=>setTimeout(r,10));
 assert.ok(cells[2]);
 const view=render();
 const row=one(view,e=>e.type==='tr'&&e.props.children?.[0]?.type==='td'&&text(e.props.children[0])==='Sample Product');
 assert.ok(row);
 const displayed=text(row.props.children[2]);
 const button=one(view,e=>e.type==='button'&&text(e).includes('개 항목 반영'));
 button.props.onClick();
 return {displayed,currency:doc.currency,applied:doc.items['Sample Product'].price,regular:doc.items['Regular Product'].price};
}
test('다른 통화의 유상 단가와 TBD가 함께 있는 PI의 미리보기와 실제 저장값',async()=>{
 const paid=await simulate(13);
 console.log('기존 유상',paid);
 assert.equal(paid.currency,'EUR');assert.equal(paid.applied,null);assert.match(paid.displayed,/비워짐/);assert.equal(paid.regular,2);
 const free=await simulate(0);
 console.log('기존 무상',free);
 assert.equal(free.applied,0); assert.equal(free.currency,'EUR');assert.equal(free.regular,2);
 assert.doesNotMatch(free.displayed,/비워짐/,'기존 무상 0이 남은 제품 행에도 단가가 비워진다고 표시됨');
});

