import type { MappedProduct } from '../adapters/product_api';
import type { LabelPack } from './label_generator';

// S2-B: 라벨 문구별 비교 근거를 모은다.
// 제품 관리 원본(기존 라벨 문구·확인된 필드)을 읽기만 하며, 값을 확정하거나 초안에 자동 입력하지 않는다.
export type SourceReference = { kind: 'label_text' | 'product_field'; label: string; text: string; note: string };

const field_map: Record<string, { key: string; label: string; note: string }[]> = {
  product_name: [{ key: 'product.name_en', label: '영문 제품명', note: '제품 관리 확인값' }],
  storage: [
    { key: 'product.storage_text', label: '보관 방법', note: '제품 관리 확인값' },
    { key: 'product.storage_condition', label: '보관 조건', note: '제품 관리 확인값 · 요약 조건' },
  ],
  instructions: [{ key: 'product.cooking_en', label: '조리방법', note: '제품 관리 확인값' }],
  manufacturer: [{ key: 'product.manufacturer_name', label: '완제품 제조원', note: '제품 관리 확인값 · 주소는 생산분 입력에서 확인' }],
  origin: [{ key: 'product.finished_country', label: '완제품 제조국', note: '제조국은 법적 원산지와 별개 · 원산지로 자동 확정하지 않음' }],
};
// 개별포장 기준으로 등록된 제품 필드는 외박스에 그대로 쓰지 않도록 안내한다.
const unit_level = new Set(['storage', 'instructions']);

function confirmed_text(product: MappedProduct, key: string): string | null {
  const field = product.source.fields.find(f => f.key === key);
  return field?.status === 'confirmed' && field.usable && typeof field.raw === 'string' && field.raw.trim() ? field.raw : null;
}

export function source_references(product: MappedProduct, pack: LabelPack): Record<string, SourceReference[]> {
  const result: Record<string, SourceReference[]> = {};
  const push = (row: string, ref: SourceReference) => { (result[row] ??= []).push(ref); };
  // 기존 라벨 문구: 같은 포장 단위의 원문만 연결한다. 승인본 여부는 알 수 없으므로 참고용으로만 표시한다.
  for (const item of product.label_texts) {
    if (item.pack_level !== pack || typeof item.item_key !== 'string' || typeof item.text !== 'string' || !item.text.trim()) continue;
    const source = typeof item.source === 'string' && item.source.trim() ? ` · 출처: ${item.source}` : '';
    push(item.item_key, { kind: 'label_text', label: `기존 라벨 문구 (${String(item.language)})`, text: item.text, note: `등록 원문 · 승인본 여부 미확인${source}` });
  }
  // 확인됨 상태인 제품 필드만 참고값으로 연결한다. 미확인·보류 값은 표시하지 않는다.
  for (const [row, defs] of Object.entries(field_map)) {
    for (const def of defs) {
      const text = confirmed_text(product, def.key);
      if (text === null) continue;
      const note = pack === 'outer' && unit_level.has(row) ? `${def.note} · 개별포장 기준 값, 외박스 적용 여부 확인 필요` : def.note;
      push(row, { kind: 'product_field', label: def.label, text, note });
    }
  }
  return result;
}
