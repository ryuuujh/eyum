// HS 후보마다 화면에 보여 줄 이유 두 줄 · 근거 카드 (Claude, 11/28 캔버스 E-1 · E-2)
// DB 함수 accessory_hs_candidates가 돌려준 값(어디서 찾았는지 · 어떤 낱말로 찾았는지 · 우리가 확정한 사례)만 쓴다.
import { format_hs_code } from '@/features/products/hs_format';

export type HsQuery = { name: string; material?: string; purpose?: string; shape?: string };
export type HsHit = { hs6: string; hsk10: string | null; label: string; source: 'hsk' | 'standard_name' | 'registered_item' | string; score: number; term: string; cases: string[] };

const norm = (v: string) => v.replace(/\s+/g, '').toLowerCase();

/** 칩 한 개 + 이유 두 줄. by_attr: 재질 · 용도를 골라서 다시 찾은 결과(E-2) */
export function reasons_of(h: HsHit, q: HsQuery, by_attr = false): { chip: string; lines: string[] } {
  const lines: string[] = [];
  const has = (w?: string) => !!w && norm(h.label).includes(norm(w));
  if (h.source === 'registered_item') lines.push(`전에 "${h.label}"을(를) 같은 재질 · 용도로 이 코드에 확정했어요.`);
  else if (h.source === 'standard_name') lines.push(norm(h.label) === norm(h.term) ? `관세청 표준품명에 "${h.label}"이(가) 그대로 있어요.` : `관세청 표준품명 "${h.label}"에 "${h.term}"이(가) 들어 있어요.`);
  else lines.push(`관세율표 품명: "${h.label}"`);
  if (has(q.material)) lines.push(`재질 "${q.material}"이(가) 품명에 있어요.`);
  if (has(q.purpose)) lines.push(`용도 "${q.purpose}"이(가) 품명에 있어요.`);
  if (h.cases.length) lines.push(`우리가 이 코드로 확정한 물품: ${h.cases.slice(0, 3).join(', ')}`);
  if (lines.length < 2) lines.push(h.hsk10 ? `공식 코드표(${format_hs_code(h.hsk10)})에 있는 10자리 코드예요.` : '공식 코드표에 있는 6자리 코드예요. 10자리는 담당자가 정해요.');
  const chip = h.source === 'registered_item' || h.cases.length ? '우리가 확정한 적 있어요'
    : by_attr && (has(q.material) || has(q.purpose)) ? '재질 · 용도가 맞아요'
    : norm(h.label) === norm(q.name) || norm(h.label) === norm(h.term) ? (h.source === 'standard_name' ? '표준품명과 같아요' : '품명과 같아요')
    : '이름이 품명에 있어요';
  return { chip, lines: lines.slice(0, 2) };
}

/** 근거 카드: 카드 전체가 새 창 링크. 코드로 바로 여는 주소는 아직 확인 못 해서 검색 첫 화면으로 연다 */
export const EVIDENCE_LINKS = [
  { title: '관세율표 (HSK)', body: '공식 10자리 품목번호와 품명', url: 'https://unipass.customs.go.kr/clip/index.do' },
  { title: '관세청 표준품명', body: '물품 이름 → 품목번호 대응표 (공공데이터)', url: 'https://www.data.go.kr/data/15049721/fileData.do' },
  { title: '품목분류 결정사례', body: '비슷한 물품을 관세청이 어떻게 분류했는지', url: 'https://unipass.customs.go.kr/clip/index.do' },
  { title: 'HS 해설서', body: '호 · 소호에 무엇이 들어가는지 설명', url: 'https://unipass.customs.go.kr/clip/index.do' },
] as const;

export const MATERIALS = ['종이', '플라스틱', '면 · 천', '금속', '아크릴', '나무', '유리', '고무 · 실리콘'];
export const PURPOSES = ['광고 · 홍보', '포장 · 운반', '판촉 선물', '사용 설명', '진열', '장식'];
