// HS 후보마다 화면에 보여 줄 이유 두 줄 · 근거 카드 (Claude, 11/28 캔버스 E-1 · E-2)
// DB 함수 accessory_hs_candidates가 돌려준 값(어디서 찾았는지 · 어떤 낱말로 찾았는지 · 우리가 확정한 사례)만 쓴다.
import { format_hs_code } from '@/features/products/hs_format';

export type HsQuery = { name: string; material?: string; purpose?: string; shape?: string };
export type HsHit = { hs6: string; hsk10: string | null; label: string; source: 'hsk' | 'standard_name' | 'registered_item' | 'engine' | string; score: number; term: string; cases: string[];
  /** 규칙 엔진 후보일 때 순위(1~3)와, 엔진이 더 알고 싶은 것(보류 질문) */
  rank?: number; ask?: string | null };

const norm = (v: string) => v.replace(/\s+/g, '').toLowerCase();

/** 칩 한 개 + 이유 두 줄. by_attr: 재질 · 용도를 골라서 다시 찾은 결과(E-2) */
export function reasons_of(h: HsHit, q: HsQuery, by_attr = false): { chip: string; lines: string[] } {
  const lines: string[] = [];
  const has = (w?: string) => !!w && norm(h.label).includes(norm(w));
  if (h.source === 'registered_item') lines.push(`전에 "${h.label}"을(를) 같은 재질 · 용도로 이 코드에 확정했어요.`);
  else if (h.source === 'engine') lines.push(`규칙 엔진 추천 ${h.rank ?? 1}위: 물품 종류 · 재질로 고른 관세율표 줄 "${h.label}"`);
  else if (h.source === 'standard_name') lines.push(norm(h.label) === norm(h.term) ? `관세청 표준품명에 "${h.label}"이(가) 그대로 있어요.` : `관세청 표준품명 "${h.label}"에 "${h.term}"이(가) 들어 있어요.`);
  else lines.push(`관세율표 품명: "${h.label}"`);
  if (has(q.material)) lines.push(`재질 "${q.material}"이(가) 품명에 있어요.`);
  if (has(q.purpose)) lines.push(`용도 "${q.purpose}"이(가) 품명에 있어요.`);
  if (h.cases.length) lines.push(`우리가 이 코드로 확정한 물품: ${h.cases.slice(0, 3).join(', ')}`);
  if (lines.length < 2) lines.push(h.hsk10 ? `공식 코드표(${format_hs_code(h.hsk10)})에 있는 10자리 코드예요.` : '공식 코드표에 있는 6자리 코드예요. 10자리는 담당자가 정해요.');
  const chip = h.source === 'registered_item' || h.cases.length ? '우리가 확정한 적 있어요'
    : h.source === 'engine' ? `엔진 추천 ${h.rank ?? 1}위`
    : by_attr && (has(q.material) || has(q.purpose)) ? '재질 · 용도가 맞아요'
    : norm(h.label) === norm(q.name) || norm(h.label) === norm(h.term) ? (h.source === 'standard_name' ? '표준품명과 같아요' : '품명과 같아요')
    : '이름이 품명에 있어요';
  return { chip, lines: lines.slice(0, 2) };
}

/** 근거 카드: 카드 전체가 새 창 링크. 11/29 관세법령정보포털에서 GET 주소 하나로 결과까지 열리는 화면을 확인함(채채 PC 브라우저).
 *  - 국내관세율 상세 0201007Q: searchVal=10자리 숫자 (10자리가 있을 때만)
 *  - 품목분류 국내사례 0203001S: dtrmHsSgn=0000.00-0000 또는 0000.00 (점 · 하이픈 필수), srchYn=Y면 바로 조회
 *  - HS 해설서 0202002Q: searchVal=10자리, tabTpcd=3(호 해설), opnMod=P 필수
 *  관세청 표준품명은 공공데이터 파일이라 코드별 주소가 없다 → 자료 첫 화면 */
const CLIP = 'https://unipass.customs.go.kr/clip';
export function evidence_links(hs6: string, hsk10: string | null) {
  const d10 = (hsk10 ?? '').replace(/\D/g, '');
  const d6 = hs6.replace(/\D/g, '').slice(0, 6);
  const dotted = d10.length === 10 ? `${d10.slice(0, 4)}.${d10.slice(4, 6)}-${d10.slice(6)}` : `${d6.slice(0, 4)}.${d6.slice(4, 6)}`;
  const year = new Date().getFullYear();
  return [
    d10.length === 10
      ? { title: '관세율표 (HSK)', body: '이 코드의 품명 · 세율 · 요건', url: `${CLIP}/hsinfosrch/openULS0201007Q.do?searchVal=${d10}&opnMod=P` }
      : { title: '관세율표 (HSK)', body: '6자리 아래 10자리 목록 (검색칸에 코드가 채워져요)', url: `${CLIP}/hsinfosrch/openULS0201002Q.do?searchVal=${d6}` },
    { title: '품목분류 결정사례', body: '이 코드로 관세청이 분류한 국내 사례', url: `${CLIP}/prlstclsfsrch/openULS0203001S.do?dtrmHsSgn=${encodeURIComponent(dotted)}&srchYn=Y` },
    ...(d10.length === 10 ? [{ title: 'HS 해설서', body: '이 호에 무엇이 들어가는지 설명', url: `${CLIP}/hsinfosrch/openULS0202002Q.do?searchVal=${d10}&aplyYy=${year}&manlOrgnTpcd=01&tabTpcd=3&engl=N&euTp=N&opnMod=P` }] : []),
    { title: '관세청 표준품명', body: '물품 이름 → 품목번호 대응표 (공공데이터 파일)', url: 'https://www.data.go.kr/data/15049721/fileData.do' },
  ];
}

export const MATERIALS = ['종이', '플라스틱', '면 · 천', '금속', '아크릴', '나무', '유리', '고무 · 실리콘'];
export const PURPOSES = ['광고 · 홍보', '포장 · 운반', '판촉 선물', '사용 설명', '진열', '장식'];
