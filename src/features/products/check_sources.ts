import type { TodoItem } from './view';

export function review_source(item: TodoItem) {
  const match = /^AI가 자료에서 읽음 \((.+)\): "([\s\S]*)"$/.exec(item.row?.note ?? '');
  if (!match || !match[1].trim() || !match[2].trim() || item.row?.status !== 'needs_check' || !item.value?.trim()
    || ['hs6', 'hsk10'].includes(item.def.key)) return null;
  // 같은 이름(예: 성적서.pdf)을 다른 날 다시 올렸을 수 있어, 파일 이름에 읽은 시각(분)을 붙여 한 묶음으로 본다 (12/4 리뷰)
  const when = (item.row?.updated_at ?? '').slice(0, 16).replace('T', ' ');
  return { file: match[1], evidence: match[2], group: when ? `${match[1]} · ${when}` : match[1] };
}

export function review_snapshot(item: TodoItem) {
  return { key: item.key, value: item.value, note: item.row?.note, updated_at: item.row?.updated_at };
}

export function can_confirm_with_source(item: TodoItem) {
  const source = review_source(item);
  return Boolean(source && item.def.key !== 'unit_price' && !/\[(?:금액|주소|이메일|전화|연락처|사업자번호|직접 가림)\d*\]/.test(source.evidence));
}

export function review_evidence_display(item: TodoItem) {
  const evidence = review_source(item)?.evidence ?? '';
  const is_price = item.def.key === 'unit_price';
  const original_price = is_price ? /^자료 원문 단가: (.+)$/.exec(evidence)?.[1] : undefined;
  return {
    evidence: original_price ?? (is_price ? '비교할 원문 금액 미저장' : evidence),
    needs_original: is_price ? !original_price : !can_confirm_with_source(item),
  };
}

const units: Record<string, string> = {
  units_per_ctn: '개 / CTN', ctn_net_kg: 'kg', ctn_gross_kg: 'kg', unit_gross_g: 'g',
};

export function review_value(item: TodoItem) {
  const unit = units[item.def.key];
  return unit && typeof item.raw === 'number' ? `${item.value} ${unit}` : item.value;
}

export type ReviewSnapshot = ReturnType<typeof review_snapshot>;
