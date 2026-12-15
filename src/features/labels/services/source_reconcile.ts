// 12/9 발견 사항 52: 제품 관리 원자료가 바뀐 뒤 저장본을 열었을 때, 미리보기를 통째로 막지 않고 "줄 단위"로 비교한다.
// 원자료 변경 감지(source_signature)를 끄거나 서명만 새로 쓰지 않는다. 저장본이 가진 "저장 당시 자동 초안(original)"의 줄별 원문과
// 지금 원자료로 만든 자동 초안의 줄별 원문을 비교해서, 실제로 원문이 바뀐 줄만 다룬다.
//  - 원문이 그대로인 줄: 저장본의 문구(직접 수정 포함)를 그대로 둔다.
//  - 원문이 바뀌었고 사용자가 고치지 않은 줄: 자동 초안이 원래 제품 관리 값을 따르므로 새 값을 따른다(followed).
//  - 원문이 바뀌었고 사용자가 직접 고친 줄: 문구를 덮어쓰지 않고 "다시 확인할 줄(conflicts)"로 남긴다 — 저장·내보내기를 막는다.
//    사용자가 그 줄을 다시 고치거나 원본으로 되돌리면 해소된다.
// 비교할 수 없으면(줄 구성이 다르거나 저장 당시 자동 초안이 없음) null을 돌려주고, 화면은 기존처럼 멈춘다(임의 추정 안 함).
// 저장본·저장소는 바꾸지 않는다(화면 계산만).
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { allergen_source_key, ingredient_source_key, type DraftRow, type LabelDraft, type LabelCountry } from './label_generator.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { validate_product } from '../adapters/product_validator.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { map_product } from '../adapters/product_mapper.ts';

export type SourceReview = {
  draft: LabelDraft;
  original: LabelDraft;
  followed: { key: string; label_ko: string }[];
  conflicts: { key: string; label_ko: string }[];
};

// 줄의 "원문": AI·모의 번역이 붙은 줄은 번역 전 원문, 그 밖에는 문구 그대로. 번역 결과가 달라졌다고 원자료가 바뀐 것으로 보지 않는다.
const source_of = (row: DraftRow): string => row.ai?.source_text ?? row.mock_translation?.source_text ?? row.text;
const fill_of = (row: DraftRow): string => JSON.stringify(row.source_fill ? [row.source_fill.field, row.source_fill.language] : null);

// 구형 저장본은 저장 당시 제품 스냅샷에서 같은 기준을 복원한다. 근거가 없으면 재확인한다.
function previous_source_key(signature: string | undefined, key: 'allergens' | 'ingredients', country?: LabelCountry): string | undefined {
  if (!signature) return undefined;
  try {
    const product = map_product(validate_product(JSON.parse(signature)));
    if (key === 'allergens') return allergen_source_key(product);
    return country && ingredient_source_key(product, country);
  } catch {
    return undefined;
  }
}

export function row_source_changed(saved_original: DraftRow, fresh: DraftRow, saved_signature?: string, country?: LabelCountry): boolean {
  if (fresh.key === 'allergens') {
    const previous = saved_original.allergen_source_key ?? previous_source_key(saved_signature, fresh.key);
    return !previous || previous !== fresh.allergen_source_key;
  }
  if (source_of(saved_original) !== fresh.text || fill_of(saved_original) !== fill_of(fresh)) return true;
  if (fresh.key === 'ingredients' && fresh.ingredient_source_key) {
    const previous = saved_original.ingredient_source_key ?? previous_source_key(saved_signature, fresh.key, country);
    return previous !== fresh.ingredient_source_key;
  }
  return false;
}

// 다른 줄의 원문과 서명은 그대로 유지해야 아직 해결하지 않은 충돌을 다음 렌더에서도 찾을 수 있다.
export function accept_source_row(stored:LabelDraft, review:SourceReview, key:string):LabelDraft {
  if(stored.key!==review.original.key)return stored;
  const next=review.original.rows.find(row=>row.key===key);
  if(!next)return stored;
  return {...stored,rows:stored.rows.map(row=>row.key===key?next:row)};
}

// saved_original: 저장 당시 자동 초안 / saved_current: 저장본(직접 수정 포함) / fresh_pure: 지금 원자료로 채운 초안(번역 결과 없음) / fresh_auto: 지금의 자동 초안(번역 결과 포함)
// loaded_edits: 저장본을 연 순간 "직접 고친 줄"의 문구(줄 키 → 문구). 이 문구에서 바뀌지 않았으면 아직 다시 확인하지 않은 줄이다. 기준이 없으면(저장본이 아니라 이번 화면에서 고친 초안) 보수적으로 모두 다시 확인할 줄로 본다.
export function reconcile_source(
  saved_original: LabelDraft | undefined,
  saved_current: LabelDraft | undefined,
  fresh_pure: LabelDraft | undefined,
  fresh_auto: LabelDraft | undefined,
  loaded_edits: Record<string, string> | undefined,
): SourceReview | null {
  if (!saved_original || !saved_current || !fresh_pure || !fresh_auto) return null;
  if (saved_current.source_signature === fresh_auto.source_signature) return null;
  const same_shape = (a: LabelDraft, b: LabelDraft) => a.key === b.key && a.country === b.country && a.pack === b.pack && a.rows.length === b.rows.length && a.rows.every((r, i) => r.key === b.rows[i].key);
  if (![saved_original, fresh_pure, fresh_auto].every(d => same_shape(saved_current, d))) return null;
  const followed: SourceReview['followed'] = [];
  const conflicts: SourceReview['conflicts'] = [];
  const original_rows: DraftRow[] = [];
  const rows = saved_current.rows.map((row, i) => {
    const old = saved_original.rows[i];
    const changed = row_source_changed(old, fresh_pure.rows[i], saved_original.source_signature, saved_original.country);
    if (!changed) {
      // 다른 줄을 고친 뒤 번역이 도착하면 자동 문구가 달라질 수 있다. 저장 시 원본과 짝을 맞춘다.
      const translated = (row.key === 'allergens' || row.key === 'ingredients') && row.status !== 'edited' && row.ai
        && row.text !== old.text && row.text === fresh_auto.rows[i].text;
      original_rows.push(translated ? fresh_auto.rows[i] : old);
      return row;
    }
    original_rows.push(fresh_auto.rows[i]);
    if (row.status !== 'edited') { followed.push({ key: row.key, label_ko: row.label_ko }); return fresh_auto.rows[i]; }
    if (!loaded_edits || loaded_edits[row.key] === row.text) conflicts.push({ key: row.key, label_ko: row.label_ko });
    return row;
  });
  return {
    draft: { ...saved_current, source_signature: fresh_auto.source_signature, rows },
    original: { ...saved_original, source_signature: fresh_auto.source_signature, rows: original_rows },
    followed,
    conflicts,
  };
}
