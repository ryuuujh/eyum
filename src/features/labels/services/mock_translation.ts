import type { MappedProduct } from '../adapters/product_api';
import type { DraftRow, LabelCountry, LabelDraft } from './label_generator';

// STEP 6-4A: 고정된 가상 응답만 사용한다. 실제 AI, 네트워크, 인증키는 사용하지 않는다.
type FieldKey = 'product.name_en' | 'product.storage_condition' | 'product.cooking_en';
type Request = { field: FieldKey; source: string; country: LabelCountry };
type Translation = { text: string; meaning: string };
type Provider = (request: Request) => unknown;
type Fixture = { field: FieldKey; source: string; fr: string; sg: string; ko: string };
const fixtures: readonly Fixture[] = [
  {field:'product.name_en',source:'Test Tteokbokki',fr:'Tteokbokki de test',sg:'Test Tteokbokki',ko:'테스트 떡볶이'},
  {field:'product.name_en',source:'Demo Grain Kit',fr:'Kit de céréales de démonstration',sg:'Demo Grain Kit',ko:'시연용 곡물 키트'},
  {field:'product.storage_condition',source:'냉동',fr:'À conserver congelé.',sg:'Keep frozen.',ko:'냉동 보관'},
  {field:'product.storage_condition',source:'냉장',fr:'À conserver au réfrigérateur.',sg:'Keep refrigerated.',ko:'냉장 보관'},
  {field:'product.storage_condition',source:'상온',fr:'À conserver à température ambiante.',sg:'Store at room temperature.',ko:'상온 보관'},
  {field:'product.cooking_en',source:'Heat before serving.',fr:'Réchauffer avant de servir.',sg:'Heat before serving.',ko:'먹기 전에 데우세요.'},
];
function lookup(request: Request): Fixture | undefined {
  return fixtures.find(f=>f.field===request.field && f.source===request.source);
}
export function mock_provider(request: Request): Translation | null {
  const fixture=lookup(request);
  return fixture?{text:fixture[request.country],meaning:fixture.ko}:null;
}
function confirmed_text(product: MappedProduct, key: FieldKey): string | null {
  const field=product.source.fields.find(f=>f.key===key);
  return field?.status==='confirmed'&&field.usable&&typeof field.raw==='string'&&field.raw.trim()?field.raw:null;
}
// 가상 응답의 행·값을 검증하며, 원자료에 없는 사실이나 외박스 전용 문구를 만들지 않는다.
export function translate_mock_draft(product: MappedProduct, draft: LabelDraft, provider: Provider=mock_provider) {
  const expected_key=JSON.stringify([product.source.item_id,product.source.code,draft.country,draft.pack]);
  if(draft.key!==expected_key||draft.source_signature!==JSON.stringify(product.source)||draft.edited||draft.rows.some(r=>r.status==='edited')||draft.production_signature!==undefined) throw new Error('모의 번역은 현재 원자료의 새 기본 초안에서만 가능합니다.');
  const targets: {row:string;field:FieldKey}[]=[{row:'product_name',field:'product.name_en'}];
  if(draft.pack==='unit')targets.push({row:'storage',field:'product.storage_condition'},{row:'instructions',field:'product.cooking_en'});
  let translated=0, held=0;
  const rows=draft.rows.map((row):DraftRow=>{
    const target=targets.find(t=>t.row===row.key);
    if(!target)return row;
    const source=confirmed_text(product,target.field);
    if(source===null){held++;return row;}
    const request:Request={field:target.field,source,country:draft.country};
    const fixture=lookup(request);
    // 제품명의 한국어 뜻이 등록명과 다르면 모의 문구를 적용하지 않는다.
    if(!fixture||(target.field==='product.name_en'&&fixture.ko!==product.source.name_ko)){held++;return row;}
    // 상세 보관 문구가 등록된 경우 요약 보관 조건으로 대체하지 않는다.
    if(target.field==='product.storage_condition'&&product.source.fields.some(f=>f.key==='product.storage_text'&&typeof f.raw==='string'&&f.raw.trim())){held++;return row;}
    const response=provider({...request});
    if(!response||typeof response!=='object'||!('text' in response)||!('meaning' in response)||response.text!==fixture[draft.country]||response.meaning!==fixture.ko)throw new Error('모의 번역 응답 검증 실패 · 기존 초안 보존');
    translated++;
    return {...row,text:fixture[draft.country],meaning:fixture.ko,status:'candidate',reason:`모의 AI 번역 후보 · ${target.field} 확인값 기반 · 현지어 및 법적 표시 검토 필요`,mock_translation:{source_field:target.field,source_text:source}};
  });
  return {draft:{...draft,rows},translated,held,mode:'mock' as const,legal_approval:false as const};
}
