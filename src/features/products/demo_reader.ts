// 시연용 코드 읽기 (Claude, 12/1). AI 키가 없을 때 extract.ts가 AI 대신 부른다.
// 사양서 · 영양성분표 · 포장 표시 시안 · 포장 사양(엑셀 · 메일)처럼 "항목 이름 + 값"으로 적힌 자료만 읽는다.
// 받는 글은 이미 주소 · 연락처를 가린 글이고, 답 모양은 AI 답(ExtractResult)과 같다. 그래서 미리보기 · 저장 · 가린 값 되돌리기는 AI 때와 똑같이 움직인다.
import type { Catalog, ExtractResult } from './extract';
import { product_names_in } from './product_split';
import { pallet_carton_count } from './packaging_values';

type Scope = 'product' | 'component' | 'export';
type Label = { re: RegExp; key: string; scope: Scope; cont?: true };

// 앞에서부터 맞춰 보므로 긴 이름을 먼저 둔다 (예: 트랜스지방 → 지방)
const LABELS: Label[] = [
  { re: /^영문\s*제품명/, key: 'name_en', scope: 'product' },
  { re: /^product name/i, key: 'name_en', scope: 'product' },
  { re: /^제품명/, key: 'name_ko', scope: 'product' },
  { re: /^시료명/, key: 'name_ko', scope: 'component' },
  { re: /^총\s*내용량/, key: 'net_content_value', scope: 'product' },
  { re: /^보관\s*조건/, key: 'storage_condition', scope: 'product' },
  { re: /^보관\s*방법/, key: 'storage_text', scope: 'product', cont: true },
  { re: /^소비기한/, key: 'date_period', scope: 'product' },
  { re: /^품질유지기한/, key: 'date_period', scope: 'product' },
  { re: /^제조원/, key: 'manufacturer_name', scope: 'product' },
  { re: /^제조국/, key: 'finished_country', scope: 'product' },
  { re: /^바코드/, key: 'gtin', scope: 'product' },
  { re: /^할랄\s*인증/, key: 'halal', scope: 'product' },
  { re: /^조리\s*방법/, key: 'cooking_en', scope: 'product', cont: true },
  { re: /^포장\s*재질/, key: 'packaging', scope: 'product', cont: true },
  { re: /^포장\s*크기/, key: 'pack_size', scope: 'product' },
  { re: /^라벨\s*부착\s*면적/, key: 'label_size', scope: 'product' },
  { re: /^완제품\s*식품\s*유형/, key: 'food_type_kr', scope: 'product' },
  { re: /^완제품\s*품목(?:제조)?보고번호/, key: 'report_no', scope: 'product' },
  { re: /^(?:완제품\s*)?(?:표시\s*)?영양\s*정보/, key: 'label_nutrition', scope: 'product' },
  { re: /^식품\s*유형/, key: 'food_type_kr', scope: 'component' },
  { re: /^품목(?:제조)?보고번호/, key: 'report_no', scope: 'component' },
  { re: /^원재료(?!명)/, key: 'ingredients', scope: 'component', cont: true },
  { re: /^동물성\s*원료/, key: 'animal_ingredient', scope: 'component' },
  { re: /^공장\s*증숙(?:\s*여부)?/, key: 'steamed', scope: 'component' },
  { re: /^교차\s*접촉(?:\s*알레르기)?/, key: 'cross_contact', scope: 'component', cont: true },
  { re: /^한\s*포\s*실중량/, key: 'unit_weight_g', scope: 'component' },
  { re: /^열량/, key: 'nutrition.kcal', scope: 'component' },
  { re: /^나트륨/, key: 'nutrition.sodium_mg', scope: 'component' },
  { re: /^탄수화물/, key: 'nutrition.carb_g', scope: 'component' },
  { re: /^당류/, key: 'nutrition.sugar_g', scope: 'component' },
  { re: /^트랜스지방/, key: 'nutrition.trans_fat_g', scope: 'component' },
  { re: /^포화지방/, key: 'nutrition.sat_fat_g', scope: 'component' },
  { re: /^지방/, key: 'nutrition.fat_g', scope: 'component' },
  { re: /^콜레스테롤/, key: 'nutrition.cholesterol_mg', scope: 'component' },
  { re: /^단백질/, key: 'nutrition.protein_g', scope: 'component' },
  { re: /^식이섬유/, key: 'nutrition.fiber_g', scope: 'component' },
  { re: /^입수/, key: 'units_per_ctn', scope: 'export' },
  { re: /^CTN\s*순중량/i, key: 'ctn_net_kg', scope: 'export' },
  { re: /^CTN\s*총중량/i, key: 'ctn_gross_kg', scope: 'export' },
  { re: /^CTN\s*크기/i, key: 'ctn_size', scope: 'export' },
  { re: /^1개당\s*(?:총중량|포장\s*포함\s*중량)/, key: 'unit_gross_g', scope: 'export' },
  { re: /^팔레트(?:\s*적재)?/, key: 'pallet_ctn_count', scope: 'export' },
];
// 이름 바로 뒤 "(kg)" 같은 단위 괄호와 ":" 를 떼고 값만 남긴다
// 읽지는 않지만 앞 칸의 값이 여기서 끝나는 줄 (알레르기는 원재료 줄마다 따로 적는 칸이라 시연용 읽기는 건너뜀)
const STOP = /^(알레르기|원재료명|판매원|구성|작성일|디자인|분석|비고|기준량|발행|주소|전화|영양성분)/;
// 단위 괄호만 뗀다 ('(주)가상떡공방'의 '(주)'는 남김)
const strip_head = (line: string, re: RegExp) => line.replace(re, '').replace(/^\s*\((?:kg|g|cm|mm|mL|개|CTN|USD|KRW)[^)]{0,8}\)/i, '').replace(/^\s*[:：]?\s*/, '').trim();
const norm = (x: string) => x.replace(/\s+/g, '').toLowerCase();
const no_paren = (x: string) => x.replace(/\s*\([^)]*\)\s*$/, '').trim();

type Hit = { scope: Scope; key: string; value: string; evidence: string };

/** 영양성분 기준: 자료에 "100g당" · "100mL당" · "per 100 g"처럼 적힌 것만 인정한다.
 *  25g당 · 1회 제공량 같은 다른 기준이 한 자료에 같이 있으면(표에 두 열이 있는 경우 등) 어느 값이 어느 기준인지 알 수 없어 null (12/1 리뷰 반영) */
function nutrition_basis(text: string): { unit: 'g' | 'mL'; label: string } | null {
  // 100g당이 아닌 기준을 가리키는 말: 1회 제공량 · per serving · 봉 · 포 · 팩 · 개 · 인분 당
  if (/1\s*회\s*제공량|제공량|per\s*serving|serving\s*size|(?:1\s*)?(?:회|봉|포|팩|개|인분)\s*(?:\([^)]*\))?\s*당/i.test(text)) return null;
  const all = [...text.matchAll(/(\d+(?:\.\d+)?)[ \t]*(g|ml|㎖)[ \t]*\)?[ \t]*당|per[ \t]*(\d+(?:\.\d+)?)[ \t]*(g|ml)\b/gi)];
  if (all.length === 0) return null;
  const bases = all.map((m) => ({ n: Number(m[1] ?? m[3]), u: /^g$/i.test(m[2] ?? m[4]) ? 'g' as const : 'mL' as const }));
  // 100이 아닌 기준이 하나라도 있거나 g와 mL이 섞여 있으면 자동 입력하지 않는다
  if (!bases.every((b) => b.n === 100)) return null;
  if (!bases.every((b) => b.u === bases[0].u)) return null;
  return { unit: bases[0].u, label: `100${bases[0].u}당` };
}

export function demo_read(text: string, catalog: Catalog, product_name: string): ExtractResult {
  const is_comp_doc = /원료\s*제품\s*사양서|영양성분\s*분석|시료명|통화\s*메모|관련\s*답변/.test(text);
  const is_english = /export label/i.test(text)
    || (/product name(?:[ \t]*[:：]|[ \t]+)/i.test(text) && !product_names_in(text).some(({ korean }) => korean));
  // "- CTN 순중량: 3.0 kg, CTN 총중량: 4.2 kg" · 엑셀 "입수: 20 | CTN 순중량: 4.6" 처럼 한 줄에 여러 칸이 있으면 나눈다
  const lines = text.split(/\r?\n/).flatMap((l) => l.split(/\s\|\s|,\s*(?=CTN|입수|1개당|팔레트)/)).map((l) => l.replace(/^\s*[-•·*]\s*/, '').trim());

  const hits: Hit[] = [];
  const amounts: { name: string; value: string; evidence: string }[] = [];
  let last: Hit | null = null; let last_cont = false; let in_parts = false;
  for (const line of lines) {
    if (!line) { last = null; continue; }
    if (/^구성품\s+양\s+개수/.test(line)) { in_parts = true; last = null; continue; }
    if (in_parts) {
      const m = line.match(/^(.+?)\s+(\d+(?:\.\d+)?)\s*(g|mL)\s+(\d+)$/);
      if (m) { amounts.push({ name: m[1].trim(), value: `${m[2]} ${m[3]} × ${m[4]}`, evidence: line }); continue; }
      in_parts = false;
    }
    const lab = LABELS.find((l) => l.re.test(line) && (!is_english || l.key === 'name_en'));
    if (lab) {
      const value = strip_head(line, lab.re);
      last = { scope: lab.scope, key: lab.key, value, evidence: line.slice(0, 40) }; last_cont = !!lab.cont;
      if (value) hits.push(last);
      continue;
    }
    // 줄바꿈으로 이어진 긴 값 (원재료 · 조리 방법 등). 번호 붙은 제목 · 안내문은 잇지 않는다
    if (last && last_cont && !STOP.test(line) && !/^(\d+\.|※|#|\[)/.test(line)) last.value = `${last.value} ${line}`.trim();
    else last = null;
  }
  // HS 번호 (엑셀 비고 · 메일 본문 어디든)
  const hs = text.match(/\bHS\s*(?:코드)?\s*[:：]?\s*(\d{4}\.?\d{1,2})(?![\d.])/i);   // 자리가 모자라도 읽어서 저장할 때 'HS 6자리' 안내가 뜨게 함
  if (hs) hits.push({ scope: 'export', key: 'hs6', value: hs[1].replace('.', ''), evidence: hs[0] });
  // 메일 속 단가는 가린 표시([금액1])만 넘긴다. 서버가 원래 값으로 되돌린다
  const price = text.match(/단가[^\n[]{0,20}(\[금액\d+\])/);
  if (price) hits.push({ scope: 'export', key: 'unit_price', value: price[1], evidence: price[0].slice(0, 40) });

  // 이 자료가 말하는 구성품 이름: 사양서 · 영양성분표의 제품명 · 시료명, 메모라면 이미 있는 구성품 이름 중 글에 나온 것
  const comp_scopes = [...new Set(catalog.filter((c) => c.key.startsWith('component:')).map((c) => c.scope))];
  let comp_name: string | null = null;
  if (is_comp_doc) {
    const named = hits.find((h) => h.key === 'name_ko' && h.scope === 'component') ?? hits.find((h) => h.key === 'name_ko');
    comp_name = named ? no_paren(named.value) : comp_scopes.find((s) => text.includes(s)) ?? text.match(/^(.+?)\s*관련\s*답변/m)?.[1]?.trim() ?? null;
  }

  const out: ExtractResult = { mentioned_products: [], fields: [], new_components: [] };
  const basis = nutrition_basis(text);
  const known_unit = (name: string): 'g' | 'mL' | null => {
    const given = amounts.find((amount) => norm(amount.name) === norm(name))?.value.match(/\d\s*(g|mL)\b/)?.[1];
    if (given === 'g' || given === 'mL') return given;
    const e = catalog.find((c) => c.key.endsWith(':amount') && c.key.startsWith('component:') && norm(c.scope) === norm(name));
    const m = e?.current?.match(/\d\s*(g|mL)\b/);
    return m ? (m[1] as 'g' | 'mL') : null;
  };
  // 단위(g · mL)를 이미 정한 구성품일 때만, 자료 기준과 같으면 넣는다. 새 구성품이거나 양을 아직 안 적었으면 단위를 모르니 넣지 않는다 (12/1 리뷰 반영)
  const nutrition_ok = (name: string) => !!basis && known_unit(name) === basis.unit;
  const by_key = (k: string) => catalog.find((c) => c.key === k);
  const product_entry = (field: string) => catalog.find((c) => c.key.startsWith('product:') && c.key.endsWith(`:${field}`));
  const add_comp = (name: string, key: string, value: string, evidence: string) => {
    const known = catalog.find((c) => c.key.startsWith('component:') && norm(c.scope) === norm(name));
    const entry = known && by_key(`component:${known.key.split(':')[1]}:${key}`);
    if (entry) { if (!out.fields.some((f) => f.id === entry.id)) out.fields.push({ id: entry.id, value, evidence }); return; }
    let nc = out.new_components.find((n) => norm(n.name) === norm(name));
    if (!nc) out.new_components.push((nc = { name, fields: [] }));
    if (!nc.fields.some((f) => f.key === key)) nc.fields.push({ key, value, evidence });
  };

  for (const h of hits) {
    if (h.scope === 'component' || (is_comp_doc && h.key === 'name_ko')) {
      if (!comp_name || h.key === 'name_ko') continue;
      if (h.key === 'steamed' && /해당\s*없음/.test(h.value)) continue;   // 떡이 아니라서 묻지 않는 칸
      if (h.key.startsWith('nutrition.') && !nutrition_ok(comp_name)) continue;   // 100g당 · 100mL당 기준이 없거나 구성품 단위와 다르면 넣지 않는다
      add_comp(comp_name, h.key, h.value, h.evidence);
      continue;
    }
    if (is_comp_doc && h.scope === 'product') continue;   // 원료 사양서의 보관 조건 · 소비기한은 원료 것이라 제품 칸에 넣지 않음
    let value = h.value;
    if (h.key === 'name_ko') {
      out.mentioned_products.push(value);
      // 이미 이름이 있는 제품에 다른 제품 자료를 올렸으면 이름을 바꾸지 않는다 (경고만)
      if (product_name && product_name !== '새 제품' && norm(value) !== norm(product_name)) continue;
    }
    if (h.key === 'pack_size' && /가로/.test(value)) value = value.slice(value.indexOf('가로')).replace(/\)\s*$/, '');
    if (h.key === 'manufacturer_name') value = no_paren(value);
    if (h.key === 'pallet_ctn_count') { const n = pallet_carton_count(value); if (n === null) continue; value = String(n); }
    if (h.key === 'packaging') value = value.split(/,\s*(?![^()]*\))/).map((p) => p.trim()).join('\n');
    const entry = product_entry(h.key);
    if (entry && !out.fields.some((f) => f.id === entry.id)) out.fields.push({ id: entry.id, value, evidence: h.evidence });
    if (h.key === 'date_period') {
      const t = product_entry('date_type');
      if (t && !out.fields.some((f) => f.id === t.id)) out.fields.push({ id: t.id, value: /품질유지/.test(h.evidence) ? '품질유지기한' : '소비기한', evidence: h.evidence });
    }
  }
  // 포장 표시 시안의 "구성" 표 → 구성품 양 (새 구성품이면 이름과 함께 만든다)
  for (const a of amounts) add_comp(a.name, 'amount', a.value, a.evidence);
  // 사양서 · 영양성분표는 그 자료 이름을 '영양성분 자료'로 남긴다
  if (is_comp_doc && comp_name && basis && nutrition_ok(comp_name) && hits.some((h) => h.key.startsWith('nutrition.'))) {
    const title = text.split(/\r?\n/).find((l) => l.trim())?.trim() ?? '자료';
    add_comp(comp_name, 'nutrition_source', `${title} (${basis.label})`, title.slice(0, 40));
  }
  if (!product_name || product_name === '새 제품') out.mentioned_products = out.mentioned_products.slice(0, 1);
  return out;
}
