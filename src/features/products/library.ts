// 기존 구성품 불러오기용 목록 (Claude)
import 'server-only';
import { get_component_library } from '@/features/products/data';
import { comp_from_library, status_key as sk } from '@/features/products/form';
import type { LibraryItem } from '@/features/products/components/product_form';

export async function library_items(): Promise<LibraryItem[]> {
  // 휴지통에 있는 제품에만 쓰인 구성품은 불러오기 목록에서 뺀다 (12/12 채채). 제품을 되살리면 다시 보인다
  return (await get_component_library()).filter((l) => !l.trashed_only).map((l) => ({
    id: l.component.id, name: l.component.name, usedBy: l.usedBy, used_in_trash: l.used_in_trash, form: comp_from_library(l),
    hints: Object.fromEntries(l.statuses.map((s) => [sk('component', s.entity_id, s.field_key), { status: s.status, note: s.note }])),
  }));
}
