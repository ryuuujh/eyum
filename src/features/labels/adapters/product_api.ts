import { validate_product } from './product_validator';
import { map_product } from './product_mapper';

export type ProductOption = { code: string; name_ko: string };
export type MappedProduct = ReturnType<typeof map_product>;
type Fetcher = typeof fetch;

// 조회 전용 API. 서버 실패와 빈 목록을 구별한다.
async function read_json(url: string, signal?: AbortSignal, fetcher: Fetcher = fetch): Promise<unknown> {
  const response = await fetcher(url, { method: 'GET', cache: 'no-store', signal });
  if (!response.ok) throw new Error(`제품 조회 실패 (HTTP ${response.status})`);
  return response.json();
}
export function validate_options(data: unknown): ProductOption[] {
  if (!Array.isArray(data)) throw new Error('제품 목록 응답 형식 확인 필요');
  const codes = new Set<string>();
  return data.map((value: unknown) => {
    if (!value || typeof value !== 'object') throw new Error('제품 목록 항목 확인 필요');
    const row = value as Record<string, unknown>;
    if (row.item_type !== 'food' || row.export_selected !== true || typeof row.code !== 'string' || !row.code.trim() || typeof row.name_ko !== 'string' || !row.name_ko.trim() || codes.has(row.code)) throw new Error('수출 대상 제품 목록 확인 필요');
    codes.add(row.code);
    return { code: row.code, name_ko: row.name_ko };
  });
}
export async function load_options(signal?: AbortSignal, fetcher?: Fetcher) {
  return validate_options(await read_json('/api/products?selected=1', signal, fetcher));
}
export async function load_product(code: string, signal?: AbortSignal, fetcher?: Fetcher): Promise<MappedProduct> {
  const data = validate_product(await read_json(`/api/products/${encodeURIComponent(code)}?for=${encodeURIComponent('라벨')}`, signal, fetcher));
  if (data.code !== code) throw new Error('선택 제품과 응답 제품이 일치하지 않습니다.');
  return map_product(data);
}
