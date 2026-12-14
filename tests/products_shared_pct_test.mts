// 가상 샘플을 쓰는 서버 저장 경로. DB 및 외부 번역 연결을 끊고 각 파일을 별도 프로세스에서 실행한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
for (const key of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'PRODUCT_WRITE_SERVICE_KEY', 'OPENAI_API_KEY']) delete process.env[key];
registerHooks({ resolve(name, context, next) {
  if (name === 'next/cache' || name === 'next/cache.js') return { url: 'data:text/javascript,export function revalidatePath(){}', shortCircuit: true };
  return next(name, context);
} });
const { get_component_library, get_product_detail, other_product_components } = await import('@/features/products/data');
const { save_product, restore_version } = await import('@/features/products/save');
const { list_history } = await import('@/features/products/history');
const { get_shared_product, to_shared } = await import('@/features/products/share');
const { to_form, copy_form, comp_from_library } = await import('@/features/products/form');
const { percentage_rows } = await import('@/features/products/ingredient_percentages');
const { validate_product } = await import('@/features/labels/adapters/product_validator');
const { map_product } = await import('@/features/labels/adapters/product_mapper');
const { ingredient_review } = await import('@/features/labels/services/ingredient_translation');
const S = await import('@/features/products/sample');
const [a,b] = S.sample_products;

const product = async () => (await get_product_detail(a.code))!;
const source_id = S.sample_links.find(row => row.product_id === a.id)!.component_id;
const first = () => S.sample_ingredients.find(i => i.component_id === source_id)!;
const item = (pct=45) => Object.assign(first(), {labeled_pct:pct,pct_basis:'완제품 기준' as const});
const connect = () => S.sample_links.push({...S.sample_links.find(l => l.component_id === source_id)!, product_id:b.id, sort_order:12});

test('한 제품에서만 쓰는 구성품은 완제품 기준을 직접 저장하고 라벨에서 확인할 수 있다',async()=>{
  const d=await product(),base=to_form(d),edit=structuredClone(base);
  const [{key,label}]=percentage_rows(d.ingredients.filter(i=>i.component_id===source_id));
  edit.comps[0].ingredient_percentages![key]={label,value:'45',basis:'완제품 기준'};
  const saved=await save_product(edit,undefined,base);
  assert.ok(saved.ok,JSON.stringify(saved));
  const read=validate_product(await get_shared_product(a.code,{for:'라벨'}));
  assert.equal(read.components[0].ingredients[0].labeled_pct,45);
  assert.equal(read.components[0].ingredients[0].pct_basis,'완제품 기준');
  assert.equal(read.shared_percentage_ids,undefined);
});

test('복사와 기존 구성품 불러오기는 폼에서 함량을 지워도 다른 제품의 완제품 표시 함량을 덮지 않는다',async()=>{
  item();
  const d=await product();
  const own=await get_shared_product(a.code,{for:'라벨'});
  assert.equal(own!.components[0].ingredients[0].labeled_pct,45);
  const copy=copy_form(d);
  copy.p.name_ko='가상 새 제품';
  for (const clear of [false,true]) {
    if (clear) copy.comps[0].ingredient_percentages={};
    const result=await save_product(copy);
    assert.ok(!result.ok);
    assert.match(result.errors.join(),/완제품 기준/);
  }
  const base=to_form((await get_product_detail(b.code))!);
  const other=structuredClone(base);
  const lib=(await get_component_library()).find(l=>l.component.id===source_id)!;
  other.comps.push({...comp_from_library(lib),amount:'10',isNew:true});
  const joined=await save_product(other,undefined,base);
  assert.ok(!joined.ok);
  assert.match(joined.errors.join(),/완제품 기준/);
  assert.equal(first().labeled_pct,45);
  assert.equal(S.sample_links.filter(l=>l.component_id===source_id).length,1);
  assert.equal((await list_history(b.id))!.length,0);
});

test('공유 시작 전 입력도 양쪽 라벨 응답에서 보류하고 기존 행 정리 후에는 이력으로 다시 덮지 않는다',async()=>{
  item();
  connect();
  const second=S.sample_ingredients.filter(i=>i.component_id===source_id)[1];
  Object.assign(second,{labeled_pct:5,pct_basis:'구성품 기준'});
  for(const code of [a.code,b.code]){
    for(const external of [true,false]){
      const r=(await get_shared_product(code,{for:'라벨',external}))!;
      const values=r.components.find(c=>c.id===source_id)!.ingredients;
      assert.equal(values[0].pct_basis,null);
      assert.equal(values[0].labeled_pct,null);
      assert.equal(values[1].labeled_pct,5);
      assert.equal(values[1].pct_basis,'구성품 기준');
      if (external) assert.equal(Object.hasOwn(r,'shared_percentage_ids'),false);
      else {
        const source=validate_product(r);
        assert.deepEqual(source.shared_percentage_ids,[source_id]);
        for (const country of ['fr','sg'] as const) {
          assert.match(ingredient_review(country,map_product(source),[]).errors.join(),/여러 제품에 연결된 완제품 기준/);
        }
      }
    }
  }
  const d=await product();
  assert.equal(Object.hasOwn(to_shared(d,{for:'규제'}),'shared_percentage_ids'),false);
  const detail={...d,label_source_revision:'a'.repeat(32)};
  const internal=to_shared(detail,{for:'라벨'});
  assert.equal(validate_product(internal).label_source_revision,detail.label_source_revision);
  assert.throws(()=>validate_product({...internal,shared_percentage_ids:['unknown']}),/연결되지 않은/);
  assert.throws(()=>validate_product({...internal,label_source_revision:'invalid'}),/label_source_revision/);
  for(const opt of [{for:'라벨',external:true},{for:'규제'},{for:'서류'}] as const)
    assert.equal(Object.hasOwn(to_shared(detail,opt),'label_source_revision'),false);
  assert.equal(d.ingredients.find(i=>i.id===first().id)!.labeled_pct,45);
  const base=to_form(d), edit=structuredClone(base);
  edit.comps[0].quantity='2';
  const change=await save_product(edit,undefined,base);
  assert.ok(!change.ok);
  assert.match(change.errors.join(),/완제품 기준/);
  assert.equal(first().labeled_pct,45);
  const clear=structuredClone(base);
  const [{key}]=percentage_rows(d.ingredients.filter(i=>i.component_id===source_id));
  delete clear.comps[0].ingredient_percentages![key];
  const fixed=await save_product(clear,undefined,base);
  assert.ok(fixed.ok,JSON.stringify(fixed));
  assert.equal(first().labeled_pct,null);
  const history=(await list_history(a.id))!;
  const result=await restore_version(a.code,history[0].id);
  assert.ok(!result.ok);
  assert.match(result.errors.join(),/완제품 기준/);
  assert.equal(first().labeled_pct,null);
  assert.equal((await list_history(a.id))!.length,history.length);
});

test('함량 없는 공유 구성품에 새 완제품 기준은 금지하지만 구성품 기준은 저장 가능하다',async()=>{
  if (!S.sample_links.some(l => l.product_id === b.id && l.component_id === source_id)) connect();
  const d=await product();
  const base=to_form(d), edit=structuredClone(base);
  const [{key,label}]=percentage_rows(d.ingredients.filter(i=>i.component_id===source_id));
  const entry=edit.comps[0].ingredient_percentages![key]={label,value:'17',basis:'완제품 기준'};
  const refused=await save_product(edit,undefined,base);
  assert.ok(!refused.ok);
  assert.match(refused.errors.join(),/완제품 기준/);
  assert.equal(first().labeled_pct,null);
  edit.comps[0].ingredient_percentages![key]={...entry,basis:'구성품 기준'};
  const ok=await save_product(edit,undefined,base);
  assert.ok(ok.ok,JSON.stringify(ok));
  const saved=(await get_shared_product(b.code,{for:'라벨'}))!;
  assert.equal(saved.components.find(c=>c.id===source_id)!.ingredients[0].labeled_pct,17);
  const previous=b.status;
  try {
    b.status='archived';
    item(37);
    assert.equal(to_shared(await product(),{for:'라벨'}).components[0].ingredients[0].labeled_pct,null);
    const archived=(await get_component_library()).find(l=>l.component.id===source_id)!;
    assert.equal(archived.used_in_trash,true);
    assert.ok(!archived.usedBy.some(u=>u.code===b.code));
  } finally { b.status=previous; }
});

test('공유 여부만 묶어서 조회하며 결과 행 제한과 다음 페이지를 처리한다',async()=>{
  let pages=0;
  const query={
    from(table:string){assert.equal(table,'product_components');return this;},
    select(cols:string){assert.equal(cols,'component_id');return this;},
    in(k:string,ids:string[]){assert.deepEqual(ids,['A','B']);return this;},
    neq(k:string,id:string){assert.equal(k,'product_id');assert.equal(id,'owner');return this;},
    order(){return this;},
    range(offset:number){
      pages++;
      return {count:2,data:[{component_id:offset?'B':'A'}],error:null};
    },
  };
  const result=await other_product_components(query as never,'owner',['A','A','B']);
  assert.deepEqual([...result],['A','B']);
  assert.equal(pages,2);
});
