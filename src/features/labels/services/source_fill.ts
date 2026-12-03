import type { MappedProduct } from '../adapters/product_api';
import type { Ingredient } from '../adapters/product_validator';
import type { DraftRow, LabelDraft } from './label_generator';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시 (pdf_review_document.ts와 같은 방식)
import { review_allergens } from './allergen_review.ts';

// 12/3 PM 결정(기존 "제품 관리 값은 초안에 자동 입력하지 않음" 규칙 변경):
// 빈 칸 대신 제품 관리 확인값 원문을 미리 채운다.
// - 대상 언어로 바로 쓸 수 있는 값(싱가포르 = 영어 원문)은 "자동 생성"(candidate)으로 넣는다.
// - 번역이 필요한 값(한국어 원문, 프랑스 라벨의 영어 원문)은 원문을 넣고 상태는 보류(pending) + source_fill.translate=true로 둔다.
//   보류 상태라 PDF 실제 부착용 출력은 계속 막힌다. 사용자가 고쳐 쓰면 "직접 수정"이 된다.
// - 확인됨 값만 쓴다. 이미 문구가 있는 줄(생산분·모의 번역 등)은 건드리지 않는다.
// - 보관·조리 방법은 개별포장 기준 값이라 외박스에는 채우지 않는다.
export type SourceFill = { field: string; language: 'ko' | 'en'; translate: boolean };

function confirmed_text(product: MappedProduct, key: string): string | null {
  const field = product.source.fields.find(f => f.key === key);
  return field?.status === 'confirmed' && field.usable && typeof field.raw === 'string' && field.raw.trim() ? field.raw.trim() : null;
}
// 원재료: 구성품별 "구성품: 원재료(원산지), 원재료[하위 원재료]" 형태. 구성품 하나라도 원재료가 확인되지 않으면 채우지 않는다.
function ingredient_text(product: MappedProduct): string | null {
  if (!product.components.length || product.components.some(c => !c.ingredients_confirmed || !c.ingredients.length)) return null;
  const item = (i: Ingredient): string => `${i.name}${i.origin ? `(${i.origin})` : ''}${i.children.length ? `[${i.children.map(item).join(', ')}]` : ''}`;
  const parts = product.components.map(c => `${c.name}: ${c.ingredients.map(item).join(', ')}`);
  return parts.join(' / ');
}
// 알레르기: 등록된 직접 함유 후보와 교차접촉 등록 원문. 아무것도 없으면 "없음"으로 단정하지 않고 비워 둔다.
function allergen_text(product: MappedProduct, country: 'fr' | 'sg'): string | null {
  const review = review_allergens(product, country);
  const direct = [...new Set(review.components.flatMap(c => c.direct.map(a => a.raw)))];
  const cross = [...new Set(review.components.filter(c => c.cross_state === 'reported' && c.source_text && c.source_text.trim() !== '해당 없음').map(c => c.source_text as string))];
  const lines = [direct.length ? `함유: ${direct.join(', ')}` : '', cross.length ? `교차접촉: ${cross.join(' / ')}` : ''].filter(Boolean);
  return lines.length ? lines.join('\n') : null;
}

// 12/3 PM 결정: 원산지는 제품 관리 완제품 제조국으로 표기한다(법적 원산지와 같은지는 기업 확인 필요).
// 아래 목록에 있는 나라만 현지어로 바꾸고, 없으면 한국어 원문 + 번역 필요로 둔다.
const country_names: Record<string, { fr: string; sg: string }> = {
  '대한민국': { fr: 'Corée du Sud', sg: 'Republic of Korea' }, '한국': { fr: 'Corée du Sud', sg: 'Republic of Korea' },
  '태국': { fr: 'Thaïlande', sg: 'Thailand' }, '베트남': { fr: 'Viêt Nam', sg: 'Vietnam' }, '중국': { fr: 'Chine', sg: 'China' },
  '일본': { fr: 'Japon', sg: 'Japan' }, '미국': { fr: 'États-Unis', sg: 'United States' },
};
const hangul = /[ㄱ-ㆎ가-힣]/;
export function fill_from_product(product: MappedProduct, draft: LabelDraft): LabelDraft {
  const sg = draft.country === 'sg';
  const unit = draft.pack === 'unit';
  const name_en = confirmed_text(product, 'product.name_en');
  const cooking_en = confirmed_text(product, 'product.cooking_en');
  const storage_text = confirmed_text(product, 'product.storage_text');
  const manufacturer = confirmed_text(product, 'product.manufacturer_name');
  const origin = confirmed_text(product, 'product.finished_country');
  const origin_mapped = origin && Object.hasOwn(country_names, origin) ? country_names[origin][draft.country] : null;
  const sources: Record<string, { text: string | null; field: string; language: 'ko' | 'en' }> = {
    product_name: { text: name_en, field: 'product.name_en', language: 'en' },
    ingredients: { text: ingredient_text(product), field: 'components.ingredients', language: 'ko' },
    allergens: { text: allergen_text(product, draft.country), field: 'components.allergens·cross_contact', language: 'ko' },
    // 제조원은 이름만(주소는 회사 정보 저장 위치 미정). 한글이 있으면 번역 필요.
    manufacturer: { text: manufacturer, field: 'product.manufacturer_name', language: manufacturer && !hangul.test(manufacturer) ? 'en' : 'ko' },
    origin: origin_mapped ? { text: origin_mapped, field: 'product.finished_country', language: 'en' } : { text: origin, field: 'product.finished_country', language: 'ko' },
    ...(unit ? {
      storage: { text: storage_text, field: 'product.storage_text', language: 'ko' as const },
      instructions: { text: cooking_en, field: 'product.cooking_en', language: 'en' as const },
    } : {}),
  };
  const rows = draft.rows.map((row): DraftRow => {
    const source = sources[row.key];
    if (!source?.text || row.text.trim() || row.status !== 'pending') return row;
    const ready = (sg && source.language === 'en') || (row.key === 'origin' && Boolean(origin_mapped)) || (row.key === 'manufacturer' && source.language === 'en');
    return ready
      ? { ...row, text: source.text, meaning: null, status: 'candidate', reason: `제품 관리 확인값(${source.field}) ${row.key === 'origin' ? '완제품 제조국 기준 · 법적 원산지 기업 확인 필요' : '원문 · 표시 기준 확인 필요'}`, source_fill: { field: source.field, language: source.language, translate: false } }
      : { ...row, text: source.text, meaning: source.language === 'ko' ? source.text : null, status: 'pending', reason: `제품 관리 확인값(${source.field}) ${source.language === 'ko' ? '한국어' : '영어'} 원문 · ${sg ? '영어' : '프랑스어'} 번역 필요`, source_fill: { field: source.field, language: source.language, translate: true } };
  });
  return { ...draft, rows };
}
