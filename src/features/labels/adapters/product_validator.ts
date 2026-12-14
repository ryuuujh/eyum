// 제품 공유 API의 런타임 계약. 원자료를 수정하거나 누락값을 보충하지 않는다.
export type JsonObject = Record<string, unknown>;
export type FieldStatus = 'confirmed' | 'needs_check' | 'missing' | 'on_hold' | 'not_applicable';
export type SharedField = JsonObject & { key: string; scope: 'product' | 'component' | 'export'; component: string | null; component_id?: string; field: string; label: string; value: string | null; raw: unknown; status: FieldStatus; usable: boolean };
export type Ingredient = JsonObject & { name: string; name_en: string | null; origin: string | null; allergens: string[]; children: Ingredient[]; labeled_pct: number | null; pct_basis: string | null; allergen_status?: unknown; is_additive: boolean; is_organic: boolean; additive_function: string | null; ins_no: string | null };
export type Component = JsonObject & { id?: string; name: string; amount: number; unit: 'g' | 'kg' | 'mL' | 'L'; quantity: number; ingredients: Ingredient[]; nutrition: (JsonObject & { basis: '100g' | '100mL'; values: Record<string, number | null>; source: string | null }) | null;
  animal_ingredient?: '있음' | '없음' | '미확인'; animal_ingredient_detail?: string | null; animal_ingredient_status?: FieldStatus };
export type ProductResponse = JsonObject & { item_type: 'food'; item_id: string; code: string; name_ko: string; for: '라벨'; external: boolean; fields: SharedField[]; components: Component[]; summary: JsonObject; nutrition: JsonObject;
  servings_per_pack?: number | null; serving_measure?: { value:number; unit:'g'|'mL' };
  claims?: string | null;
  label_source_revision?: string | null;
  shared_percentage_ids?: string[];
  nutrition_items: JsonObject[]; packs: JsonObject & { unit: JsonObject; outer: JsonObject; pallet: JsonObject }; label_texts: JsonObject[] };
const states = new Set(['confirmed', 'needs_check', 'missing', 'on_hold', 'not_applicable']);
export const nutrient_keys = ['kcal','sodium_mg','carb_g','sugar_g','fat_g','sat_fat_g','trans_fat_g','cholesterol_mg','protein_g','fiber_g'] as const;
function fail(path: string): never { throw new Error(`제품 API 데이터 확인 필요: ${path}`); }
function object(v: unknown, path: string): JsonObject { if (!v || typeof v !== 'object' || Array.isArray(v)) fail(path); return v as JsonObject; }
function array(v: unknown, path: string): unknown[] { if (!Array.isArray(v)) fail(path); return v; }
function text(v: unknown, path: string): string { if (typeof v !== 'string' || !v.trim()) fail(path); return v; }
function nullable_text(v: unknown, path: string) { if (v !== null && typeof v !== 'string') fail(path); }
function number(v: unknown, path: string): number { if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) fail(path); return v; }
function nullable_number(v: unknown, path: string) { if (v !== null) number(v,path); }
function boolean(v: unknown, path: string) { if (typeof v !== 'boolean') fail(path); }
function nutrients(v: unknown, path: string) { const o=object(v,path); for(const k of nutrient_keys) nullable_number(o[k],`${path}.${k}`); }
function dimensions(v: unknown, keys: string[], path: string) { if(v===null)return; const o=object(v,path); for(const k of keys) nullable_number(o[k],`${path}.${k}`); }
function ingredients(v: unknown,path:string,depth=0) {
  if(depth>64) fail(path+' (계층 깊이)');
  for(const [i,x] of array(v,path).entries()) { const p=`${path}[${i}]`; const o=object(x,p); text(o.name,p+'.name');
    for(const k of ['name_en','origin','pct_basis','additive_function','ins_no']) nullable_text(o[k],p+'.'+k);
    for(const k of ['is_additive','is_organic']) boolean(o[k],p+'.'+k);
    nullable_number(o.labeled_pct,p+'.labeled_pct'); if(typeof o.labeled_pct==='number'&&o.labeled_pct>100)fail(p+'.labeled_pct');
    for(const a of array(o.allergens,p+'.allergens')) text(a,p+'.allergens'); ingredients(o.children,p+'.children',depth+1);
  }
}
export function validate_product(input: unknown): ProductResponse {
  const p=object(input,'응답'); if(p.item_type!=='food'||p.for!=='라벨')fail('제품 종류 또는 라벨 조회 구분');
  if (p.servings_per_pack != null) number(p.servings_per_pack,'servings_per_pack');
  if (p.label_source_revision !== undefined && (p.external ||
      (p.label_source_revision !== null && !/^[0-9a-f]{32}$/.test(text(p.label_source_revision,'label_source_revision'))))) fail('label_source_revision');
  if (p.claims !== undefined) {
    if (p.external) fail('외부 응답에 포장 대조 정보 포함');
    nullable_text(p.claims,'claims');
  }
  if (p.serving_measure!==undefined) {
    const measure=object(p.serving_measure,'serving_measure');
    if(number(measure.value,'serving_measure.value')<=0 || (measure.unit!=='g'&&measure.unit!=='mL'))fail('serving_measure');
  }
  for(const k of ['item_id','code','name_ko'])text(p[k],k); boolean(p.external,'external');
  const keys=new Set<string>(); const counts={total:0,usable:0,needs_check:0,missing:0};
  for(const x of array(p.fields,'fields')) { const f=object(x,'field'); const k=text(f.key,'field.key'); if(keys.has(k))fail('중복 필드 '+k); keys.add(k);
    const s=text(f.status,k+'.status'); if(!states.has(s)||f.usable!==(s==='confirmed'||s==='not_applicable'))fail(k+'.status/usable');
    if(!['product','component','export'].includes(String(f.scope)))fail(k+'.scope'); nullable_text(f.component,k+'.component'); if(f.component_id !== undefined)text(f.component_id,k+'.component_id'); text(f.field,k+'.field'); text(f.label,k+'.label'); nullable_text(f.value,k+'.value'); if(!Object.hasOwn(f,'raw'))fail(k+'.raw');
    const expected_key=f.scope==='component'?`component.${text(f.component_id ?? f.component,k+'.component')}.${f.field}`:`${f.scope}.${f.field}`; if(k!==expected_key)fail(k+' 필드 연결');
    counts.total++; if(f.usable)counts.usable++; if(s==='needs_check')counts.needs_check++; if(s==='missing'||s==='on_hold')counts.missing++;
  }
  const summary=object(p.summary,'summary'); for(const [k,v] of Object.entries(counts))if(summary[k]!==v)fail('summary.'+k);
  const identities=new Map<string,string>(); for(const x of array(p.components,'components')) { const c=object(x,'component'); const n=text(c.name,'component.name'); const id = c.id === undefined ? 'name:' + n : 'id:' + text(c.id,'component.id'); if(identities.has(id))fail('중복 구성품 '+n); identities.set(id,n);
    if(number(c.amount,n+'.amount')<=0||!Number.isSafeInteger(number(c.quantity,n+'.quantity'))||Number(c.quantity)<1||!['g','kg','mL','L'].includes(String(c.unit))||!Number.isFinite(Number(c.amount)*Number(c.quantity)))fail(n+' 양/수량/단위');
    if (c.animal_ingredient!==undefined || c.animal_ingredient_detail!==undefined || c.animal_ingredient_status!==undefined) {
      if (p.external) fail('외부 응답에 동물성 원료 대조 정보 포함');
      if (!['있음','없음','미확인'].includes(text(c.animal_ingredient,n+'.animal_ingredient'))) fail(n+'.animal_ingredient');
      if (!states.has(text(c.animal_ingredient_status,n+'.animal_ingredient_status'))) fail(n+'.animal_ingredient_status');
      nullable_text(c.animal_ingredient_detail,n+'.animal_ingredient_detail');
    }
    ingredients(c.ingredients,n+'.ingredients'); if(c.nutrition!==null){const a=object(c.nutrition,n+'.nutrition'); if(a.basis!=='100g'&&a.basis!=='100mL')fail(n+'.basis'); nutrients(a.values,n+'.values'); nullable_text(a.source,n+'.source');}
  }
  if (p.shared_percentage_ids !== undefined) {
    if (p.external) fail('외부 응답에 공유 함량 정보 포함');
    for (const id of array(p.shared_percentage_ids,'shared_percentage_ids')) {
      if (!identities.has('id:'+text(id,'shared_percentage_ids'))) fail('연결되지 않은 공유 함량 구성품');
    }
  }
  for(const f of p.fields as SharedField[])if(f.scope==='component'&&identities.get(f.component_id ? 'id:'+f.component_id : 'name:'+f.component)!==f.component)fail('연결되지 않은 구성품 '+f.key);
  const n=object(p.nutrition,'nutrition'); nutrients(n.total,'nutrition.total'); nutrients(n.perServing,'nutrition.perServing'); if(n.per100g!==null)nutrients(n.per100g,'nutrition.per100g'); nullable_number(n.totalWeightG,'nutrition.totalWeightG'); for(const r of array(n.heldReasons,'heldReasons'))text(r,'heldReasons'); if(n.eu!==null){const e=object(n.eu,'eu');nullable_number(e.kj,'eu.kj');nullable_number(e.salt_g,'eu.salt_g');}
  const ni=new Set<string>(); for(const x of array(p.nutrition_items,'nutrition_items')){const a=object(x,'nutrition_item');const k=text(a.key,'nutrition_item.key');if(ni.has(k))fail('중복 영양 항목 '+k);ni.add(k);for(const f of ['label_ko','label_en','unit'])text(a[f],f);}
  for(const k of nutrient_keys)if(!ni.has(k))fail('누락 영양 항목 '+k);
  const packs=object(p.packs,'packs');const u=object(packs.unit,'packs.unit'),o=object(packs.outer,'packs.outer'),l=object(packs.pallet,'packs.pallet');
  nullable_number(u.net_content,'unit.net_content');nullable_text(u.net_unit,'unit.net_unit');nullable_number(u.gross_g,'unit.gross_g');dimensions(u.size_mm,['w','d','h'],'unit.size_mm');dimensions(u.label_area_mm,['w','h'],'unit.label_area_mm');
  for(const k of ['units_per_ctn','net_kg','gross_kg'])nullable_number(o[k],'outer.'+k);dimensions(o.size_cm,['l','w','h'],'outer.size_cm');dimensions(o.label_area_mm,['w','h'],'outer.label_area_mm');for(const k of ['l_cm','w_cm','layers','ctn_count'])nullable_number(l[k],'pallet.'+k);
  for(const x of array(p.label_texts,'label_texts')){const a=object(x,'label_text');if(a.pack_level!=='unit'&&a.pack_level!=='outer')fail('label_text.pack_level');for(const k of ['language','pack_label','item_key','item_label','text'])text(a[k],'label_text.'+k);nullable_text(a.source,'label_text.source');}
  return p as ProductResponse;
}
