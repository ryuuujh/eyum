import 'server-only';
import { other_product_components, type db, type ProductDetail } from './data';
import type { SaveRows } from './form';
import { sample_ingredients } from './sample';

// 저장해야 하는 행만 검사하면 복사·불러오기 때 변경되지 않은 기존 구성품의 함량을 놓친다.
// 입력 폼의 isNew, 제품 코드나 화면의 공유 여부를 신뢰하지 않고 실제 연결과 저장 행을 함께 본다.
export async function shared_percentage_errors(
  client: ReturnType<typeof db>, before: ProductDetail | null, rows: SaveRows, restore = false,
): Promise<string[]> {
  const known = new Set(before?.components.map(c => c.component.id));
  const linked = new Set(rows.links.map(l => l.component_id));
  const attached = [...linked].filter(id => !known.has(id));
  const original = new Set(before?.ingredients.filter(i => i.pct_basis === '완제품 기준').map(i => i.component_id));
  const proposed = new Set(rows.ingredients.filter(i => i.pct_basis === '완제품 기준').map(i => i.component_id));
  const changed = new Map(rows.components.map(c => [c.id, c.name]));
  const candidates = new Set([...original, ...proposed, ...attached]);
  if (!candidates.size) return [];
  try {
    const shared = await other_product_components(client, before?.product.id ?? null, [...candidates]);
    // 가져오는 제품에서 삭제·기준 변경으로 원래 제품의 완제품 표시값을 덮어쓸 수 없다.
    const incoming = attached.filter(id => shared.has(id));
    for (let i = 0; i < incoming.length; i += 100) {
      const batch = incoming.slice(i, i + 100);
      if (!client) {
        for (const row of sample_ingredients) if (batch.includes(row.component_id) && row.pct_basis === '완제품 기준') original.add(row.component_id);
        continue;
      }
      const { data, error, count } = await client.from('component_ingredients').select('component_id', { count: 'exact' })
        .in('component_id', batch).eq('pct_basis', '완제품 기준');
      if (error || !data || data.length !== count) throw new Error('표시 함량 조회 미완료');
      for (const row of data) original.add(row.component_id);
    }
    const errors: string[] = [];
    for (const id of shared) {
      const name = changed.get(id) || before?.components.find(c => c.component.id === id)?.component.name || '불러온 구성품';
      if (!known.has(id) && original.has(id)) {
        errors.push(name + '에 다른 제품의 완제품 기준 표시 함량이 있습니다. 이 구성품을 빼고 새 구성품을 따로 등록하세요. 원본 값은 유지됩니다.');
      } else if (proposed.has(id) || (original.has(id) && (restore || !changed.has(id) || !linked.has(id)))) {
        errors.push(name + '은 다른 제품과 함께 사용해 완제품 기준 함량을 저장할 수 없습니다. 구성품별 표시 근거가 있으면 구성품 기준으로 수정하거나, 기존 함량을 직접 정리한 뒤 제품별로 구성품을 분리하세요.');
      }
    }
    return errors;
  } catch {
    return ['공유 구성품의 완제품 표시 함량을 확인하지 못해 저장하지 않았습니다. 입력은 유지됩니다. 잠시 후 다시 저장하세요.'];
  }
}
