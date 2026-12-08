// HS 후보마다 화면에 보여 줄 이유 두 줄 · 근거 카드 (Claude, 11/28 캔버스 E-1 · E-2)
// DB 함수 accessory_hs_candidates가 돌려준 값(어디서 찾았는지 · 어떤 낱말로 찾았는지 · 우리가 확정한 사례)만 쓴다.
import type { ClipCase, EngineAsk, ItemCases } from './hs_engine';

/** HS 찾기 결과: 후보 + 후보와 따로 오는 결정 질문 · 관세사 안내 · 답으로 정해진 재질/용도 (후보가 0개여도 질문은 보여야 함) */
export type HsPreview = { hits: HsHit[]; question: EngineAsk | null; broker: { reason: string } | null; material_used: string | null; use_used: string | null;
  /** [AI 의견 받기]를 쓸 수 있는지 (ENABLE_HS_AI=true · 키 · 모델이 있을 때만) */
  ai_ready?: boolean;
  /** 권한이 없어 찾지 않음 (12/8 PR #42 2차 리뷰). 화면은 이 글을 보여 준다 */
  blocked?: string };
/** AI 의견: 엔진 순서는 바꾸지 않고, 후보 하나에 표시와 이유 한 줄만 붙인다 (12/8 채채 결정) */
export type HsAiOpinion = { ok: true; hsk10: string; reason: string } | { ok: false; message: string };
export type HsQuery = { name: string; material?: string; purpose?: string; shape?: string;
  /** 결정 질문에 고른 답 (차례대로) */
  answers?: string[] };
export type LibraryLine = { kind: string | null; item_name: string; material: string | null; purpose: string | null; size: string | null;
  source: string; confirmed_by: string | null; confirmed_on: string | null; other_material: boolean;
  /** 질문에서 고른 용도와 목록 줄의 용도가 다름 (예: 컵 식기용 ↔ 목록은 포장용) */
  other_use?: boolean };
export type HsHit = { hs6: string; hsk10: string | null; label: string; source: 'hsk' | 'standard_name' | 'registered_item' | 'engine' | string; score: number; term: string; cases: string[];
  /** 규칙 엔진 후보일 때 순위(1~3)와, 엔진이 더 알고 싶은 것(보류 질문) */
  rank?: number; ask?: string | null; choices?: string[] | null;
  /** 엔진 후보: 이 코드로 결정된 비슷한 관세청 사례, '기타'로 간 이유 */
  clip?: ClipCase[]; note?: string | null;
  /** 엔진 판단 순서 · 같은 물품 결정 사례 (후보 공통, 화면 위쪽에 한 번) */
  why?: string[]; item_cases?: ItemCases[]; item_word?: string | null;
  /** 엔진의 결정 질문 (후보 공통) */
  question?: EngineAsk | null;
  /** 관세사 확인 권장 이유 (엔진이 자료가 갈린다고 본 품목) */
  broker?: { reason: string } | null;
  /** 혜윰 확정 목록 줄 (source 'hyeyum_library') */
  library?: LibraryLine };

const norm = (v: string) => v.replace(/\s+/g, '').toLowerCase();

/** 12/8 채채(B안): 후보 이름은 차이 나는 끝 줄을 먼저, 윗줄(호 · 소호 이름)은 작게. '진공 플라스크와… > 진공 플라스크' → ['진공 플라스크', '진공 플라스크와…'] */
export function split_label(label: string): { leaf: string; parent: string; of: string } {
  const at = label.lastIndexOf(' > ');
  if (at < 0) return { leaf: label, parent: '', of: '' };
  const leaf = label.slice(at + 3).trim();
  const parent = label.slice(0, at).trim();
  // 12/8 채채: '기타'처럼 혼자서는 뜻이 없는 이름이면 무엇의 기타인지(바로 윗줄 이름)를 옆에 붙인다
  const above = parent.slice(parent.lastIndexOf(' > ') + 1).replace(/^>\s*/, '').trim();
  const vague = /^(기타|그 밖의 것|기타의 것|그 밖의 물품)$/.test(leaf);
  return { leaf, parent, of: vague && above ? (above.length > 24 ? `${above.slice(0, 24)}…` : above) : '' };
}

/** 칩 한 개 + 이유 두 줄. by_attr: 재질 · 용도를 골라서 다시 찾은 결과(E-2) */
export function reasons_of(h: HsHit, q: HsQuery, by_attr = false): { chip: string; lines: string[] } {
  const lines: string[] = [];
  const has = (w?: string) => !!w && norm(h.label).includes(norm(w));
  if (h.source === 'hyeyum_library' && h.library) {
    const l = h.library;
    lines.push(`혜윰 확정 목록: "${l.item_name}"${l.material ? `(${l.material})` : ''}을(를) 이 코드로 확정했습니다 · 출처 ${l.source}${l.confirmed_by ? ` · ${l.confirmed_by}` : ''}${l.confirmed_on ? ` · ${l.confirmed_on}` : ''}`);
    if (l.other_use) lines.push(`용도가 다릅니다: 목록은 ${l.purpose}, 지금 고른 답은 다른 용도입니다. 같은 용도면 이 줄, 아니면 아래 후보를 보세요.`);
    if (l.other_material) lines.push(`재질이 다릅니다: 목록은 ${l.material}, 지금 입력은 ${q.material || '질문에 답한 재질'}. 다른 물품이면 아래 후보를 보세요.`);
  }
  else if (h.source === 'registered_item') lines.push(`전에 "${h.label}"을(를) 같은 재질 · 용도로 이 코드에 확정했습니다.`);
  else if (h.source === 'engine') {
    const c = h.clip?.[0];
    if (c) lines.push(`관세청 사례: "${c.name}"${c.date ? ` (${c.date.slice(0, 4)})` : ''}${(h.clip?.length ?? 0) > 1 ? ` 외 ${(h.clip?.length ?? 1) - 1}건` : ''}`);
    else lines.push('같은 물품 사례 없음 · 관세율표 줄 이름으로 고른 후보');
    if (h.note) lines.push(h.note);
  }
  else if (h.source === 'clip_case') {
    lines.push(`관세청이 '${h.item_word ?? h.term}'을(를) 이 코드로 결정한 사례가 ${h.note ?? '여러 건'} 있습니다. 엔진 규칙과 다르니 사례 이름을 비교해 보세요.`);
    if (h.clip?.[0]) lines.push(`예: "${h.clip[0].name}"${h.clip[0].date ? ` (${h.clip[0].date.slice(0, 4)})` : ''}`);
  }
  else if (h.source === 'similar_case') {
    lines.push('적은 이름 · 재질과 가장 닮은 관세청 결정 사례의 코드입니다. 엔진 규칙으로 고른 후보가 아니니 사례 이름을 비교해 보세요.');
    if (h.clip?.[0]) lines.push(`닮은 사례: "${h.clip[0].name}"${h.clip[0].date ? ` (${h.clip[0].date.slice(0, 4)})` : ''}`);
  }
  else if (h.source === 'standard_name') lines.push(norm(h.label) === norm(h.term) ? `관세청 표준품명에 "${h.label}"이(가) 그대로 있습니다.` : `관세청 표준품명 "${h.label}"에 "${h.term}"이(가) 들어 있습니다.`);
  else lines.push(`관세율표 품명: "${h.label}"`);
  if (h.source !== 'engine' && has(q.material)) lines.push(`재질 "${q.material}"이(가) 품명에 있습니다.`);
  if (h.source !== 'engine' && has(q.purpose)) lines.push(`용도 "${q.purpose}"이(가) 품명에 있습니다.`);
  if (h.cases.length) lines.push(`우리가 이 코드로 확정한 물품: ${h.cases.slice(0, 3).join(', ')}`);
  // 12/8 채채(B안): 줄마다 반복되던 '공식 코드표에 있는 10자리 코드입니다'는 뺀다. 6자리뿐일 때만 알린다
  if (lines.length < 2 && !h.hsk10) lines.push('6자리 코드입니다. 10자리는 담당자가 정합니다.');
  const chip = h.source === 'hyeyum_library' ? (h.library?.other_material ? '혜윰 목록 · 재질 다름' : h.library?.other_use ? '혜윰 목록 · 용도 다름' : '혜윰 확정 목록')
    : h.source === 'registered_item' || h.cases.length ? '우리가 확정한 적 있습니다'
    : h.source === 'engine' ? ((h.rank ?? 1) === 1 ? '추천 1위' : `${h.rank}위`)
    : h.source === 'clip_case' ? `관세청 결정 사례 ${h.note ?? ''}`.trim()
    : h.source === 'similar_case' ? '비슷한 관세청 사례'
    : by_attr && (has(q.material) || has(q.purpose)) ? '재질 · 용도가 맞습니다'
    : norm(h.label) === norm(q.name) || norm(h.label) === norm(h.term) ? (h.source === 'standard_name' ? '표준품명과 같습니다' : '품명과 같습니다')
    : '이름이 품명에 있습니다';
  return { chip, lines: lines.slice(0, 2) };
}

/** 근거 카드: 카드 전체가 새 창 링크. 11/29 관세법령정보포털에서 GET 주소 하나로 결과까지 열리는 화면을 확인함(채채 PC 브라우저).
 *  - 국내관세율 상세 0201007Q: searchVal=10자리 숫자 (10자리가 있을 때만)
 *  - 품목분류 국내사례 0203001S: dtrmHsSgn=0000.00-0000 또는 0000.00 (점 · 하이픈 필수), srchYn=Y면 바로 조회
 *  - HS 해설서 0202002Q: searchVal=10자리, tabTpcd=3(호 해설), opnMod=P 필수
 *  12/1 채채: 표준품명 카드는 누르면 파일이 바로 내려받아져서 뺌. HS 해설서는 호 전체 설명이 길어 담당자 판단에 도움이 적어 뺌
 *  (화면 안에 같은 물품 결정 사례를 직접 보여 주는 쪽이 낫다). */
const CLIP = 'https://unipass.customs.go.kr/clip';
export function evidence_links(hs6: string, hsk10: string | null) {
  const d10 = (hsk10 ?? '').replace(/\D/g, '');
  const d6 = hs6.replace(/\D/g, '').slice(0, 6);
  const dotted = d10.length === 10 ? `${d10.slice(0, 4)}.${d10.slice(4, 6)}-${d10.slice(6)}` : `${d6.slice(0, 4)}.${d6.slice(4, 6)}`;
  return [
    d10.length === 10
      ? { title: '관세율표 (HSK)', body: '이 코드의 품명 · 세율 · 요건', url: `${CLIP}/hsinfosrch/openULS0201007Q.do?searchVal=${d10}&opnMod=P` }
      : { title: '관세율표 (HSK)', body: '6자리 아래 10자리 목록 (검색칸에 코드가 채워집니다)', url: `${CLIP}/hsinfosrch/openULS0201002Q.do?searchVal=${d6}` },
    { title: '품목분류 결정사례', body: '이 코드로 관세청이 분류한 국내 사례 전체 (결정번호로 찾아볼 수 있습니다)', url: `${CLIP}/prlstclsfsrch/openULS0203001S.do?dtrmHsSgn=${encodeURIComponent(dotted)}&srchYn=Y` },
  ];
}

export const MATERIALS = ['종이', '플라스틱', '면 · 천', '금속', '아크릴', '나무', '유리', '고무 · 실리콘'];
export const PURPOSES = ['광고 · 홍보', '포장 · 운반', '판촉 선물', '사용 설명', '진열', '장식'];
/** 용도 묶음 (PR #12 리뷰 3번): "식기용" · "식기용 (매장·집에서 씀)" · "식탁용품"을 같은 용도로 본다.
 *  엔진(hs_engine_cli.py use_class) · DB(accessory_use_class)와 같은 규칙 */
export function use_class(v?: string | null): string {
  const t = (v ?? '').trim();
  if (!t) return '';
  const rules: [string, RegExp][] = [['식기용', /식기|식탁|매장|다시\s*쓰|머그/], ['포장용', /포장|운반|테이크아웃|담아/], ['봉인용', /봉인|가장자리/], ['표시용', /표시|점착/]];
  return rules.find(([, rx]) => rx.test(t))?.[0] ?? t.replace(/\s+/g, '').toLowerCase();
}
