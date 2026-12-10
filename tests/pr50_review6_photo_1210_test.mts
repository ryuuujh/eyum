// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr50_review6_1210_test.mts
// 12/10 PR #50 6차(정현님) 스스로 점검: 사진 표의 1개 용량 · 단위 · 한글 단위 · 총량 표시 / 자료 여러 건에서 제품을 바꿔 골라도 읽을 때의 보류 유지 (가상 값)
import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
for (const k of ['NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY','PRODUCT_WRITE_SERVICE_KEY','OPENAI_API_KEY','OPENAI_MODEL']) delete process.env[k];
process.env.PRODUCT_SAMPLE_MODE='1';
globalThis.fetch=async()=>{throw Error('Offline test')};
const mock=`export default class Stub { responses = {
  create: async () => ({status:'completed',output_text:globalThis.__ocr.shift()}),
} }`;
registerHooks({resolve(name,ctx,next){
  if(name==='next/cache'||name==='next/cache.js') return {shortCircuit:true,url:'data:text/javascript,export function revalidatePath(){}'};
  if(name==='openai') return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(mock)};
  return next(name,ctx);
}});
const {get_product_detail}=await import('@/features/products/data');
const {prepare_material,read_material}=await import('@/features/products/save');
const {to_form,to_rows}=await import('@/features/products/form');
const {apply_all}=await import('@/features/products/apply_changes');
const {validate_import_selection}=await import('@/features/products/import_validation');
const {find_holds}=await import('@/features/products/holds');
const detail=await get_product_detail('demo-tteokbokki');
function model(on){ if(on){process.env.OPENAI_API_KEY='offline';process.env.OPENAI_MODEL='offline';}else{delete process.env.OPENAI_API_KEY;delete process.env.OPENAI_MODEL;} }
function useChecked(form, changes) {
 const holds=find_holds([{changes,others:[]}])[0];
 const checked=changes.filter(c=>!holds[c.key]);
 const plan=validate_import_selection(form,[checked]);
 apply_all(form,plan.accepted[0]);
 return plan.accepted[0];
}

for (const [label, registered, lines, expected] of [
  ["a 3팩 × 300g 표", "단백질바 100g 3팩", ["단백질바 | 3팩 × 300g"], null],
  ["b 3 x 300g 표", "단백질바 100g 3팩", ["단백질바 | 3 x 300g"], null],
  ["c 0.1kg × 3팩 표", "단백질바 100g 3팩", ["단백질바 | 0.1kg × 3팩"], "6개월"],
  ["d 300g (100g × 3팩) 표", "단백질바 100g 3팩", ["단백질바 | 300g (100g × 3팩)"], "6개월"],
  ["e 총 300g / 3팩 표", "단백질바 100g 3팩", ["단백질바 | 총 300g / 3팩"], "6개월"],
  ["f 100 mL 3팩 표", "단백질바 100g 3팩", ["단백질바 | 100 mL × 3팩"], null],
  ["g 규격 이름표 300g × 3팩", "단백질바 100g 3팩", ["제품명: 단백질바", "규격: 300g × 3팩"], null],
  ["h 규격 이름표 100g × 3팩", "단백질바 100g 3팩", ["제품명: 단백질바", "규격: 100g × 3팩"], "6개월"],
  ["i 300그램 3팩", "단백질바 100g 3팩", ["단백질바 | 300그램 3팩"], null],
  ["j 100그램 × 3팩", "단백질바 100g 3팩", ["단백질바 | 100그램 × 3팩"], "6개월"],
  ["k 컵소스 100mL 등록에 100mL 표", "컵소스 100mL 3팩", ["컵소스 | 100mL × 3팩"], "6개월"],
  ["l 컵소스 100mL 등록에 100g 표", "컵소스 100mL 3팩", ["컵소스 | 100g × 3팩"], null],
  ["m 1kg 등록에 1000g", "단백질바 1kg 3팩", ["단백질바 | 1000g × 3팩"], "6개월"],
  ["n 내용량 이름표 300g", "단백질바 100g 3팩", ["단백질바 100g 3팩", "내용량: 300g"], "6개월"],
]) {
 test(label,async()=>{
  const form=to_form(detail);form.p.name_ko=registered;form.p.name_en='';form.p.date_period='';
  const first=[...lines,'조리 설명: [판독 불가]','포장 재질: [판독 불가]','기타 표시: [판독 불가]'].join('\n');
  const second='구성품: '+form.comps[0].name+'\n소비기한: 6개월';
  model(true);process.env.OCR_DOUBLE_READ='0';globalThis.__ocr=[first,second];
  const data=new FormData();data.set('image_ok','1');
  for(const id of ['A','B'])data.append('piece',new File([id],id+'.jpg',{type:'image/jpeg'}));
  const prepared=await prepare_material(data);model(false);
  assert.ok(prepared.from_image);assert.equal(globalThis.__ocr.length,0);
  const read=await read_material({form},prepared.clean,{},'가상 포장사진.jpg',undefined,true,false);
  useChecked(form,read.changes);
  const expiry=to_rows(form,detail).product.date_period;
  console.log(label,{source:prepared.clean,expiry,reason:read.excluded_reason});
  assert.equal(expiry,expected);
 });
}

