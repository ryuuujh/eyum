// 2026-12-10 최유진(라벨 정확도 3단계): 법령 최신성은 자동 조회(4단계에서 삭제)가 아니라 "담당자가 공식 원문을 열어 확인한 날짜·이름"으로 판단한다.
// - 이 탭의 생성 규칙은 기준일(rules_baseline.date)에 공식 원문과 대조했다(feature_spec §75). 담당자는 아래 원문에서 기준일 이후 개정·시행 예정 공지가 없음을 확인하고 기록한다.
// - 기록은 나라별로 하나이며 확인일로부터 law_confirm_valid_days일 동안 유효하다. 기준(rules_baseline.id)이 바뀌면(규칙 갱신) 이전 기록은 무효다.
// - 기록 자체는 법령 적합성 판정이 아니라 "사람이 원문을 확인했다"는 기록이다. 개정이 있으면 확인하지 말고 개발 담당에게 알린다.
// - 저장 위치: 로그인하면 팀 공유 DB(label_law_confirms, db_draft/label_law_confirms.sql — 적용 보류, 2026-12-13 자동 적용 대상에서 뺌). 개발 환경(mock)·DB 미적용 때는 이 브라우저(localStorage).
import type { LabelCountry } from './label_generator';
// 주소는 source_urls.ts 한 곳에만 둔다(2026-12-12).
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { eu_doc, eurlex_all, eurlex_txt, source_urls } from './source_urls.ts';

export const rules_baseline = { id: 'labels-rules-20261210', date: '2026-12-10' } as const;
export const law_confirm_valid_days = 30;
// 2026-12-12(최유진, 담당자 지적): FR 출처를 SG(법령 1 + SFA 가이드·브리핑 + HPB)처럼
// 핵심 묶음(core)과 조건부(conditional)로 나눴다(feature_spec §101).
//  - core: 법령(EU 1169/2011 · 소비법 제2절 · R412-18) + 공식 해설(집행위 고시 4개 · 영양 허용오차 지침) + 프랑스 감독기관(DGCCRF) 요약.
//    2026-12-12(담당자 확인): 소비법 두 줄을 조건부에서 핵심으로 옮기고 허용오차 지침을 더했다(feature_spec §102).
//  - conditional: 해당 제품일 때만 보는 규정(when). 출력 전 확인([확인])도 같은 조건에서만 나온다.
//  - 뺀 것: Triman·Info-tri(포장 인쇄물, 2026-12-11), GMO 표시 규칙 1829/2003·1830/2003(혜윰 제품에 GM 원료 없음 — 2026-12-12 담당자 확인).
//    프랑스어 사용법(Loi 94-665)은 Légifrance가 자동·브라우저 열람 모두 보안 확인으로 막아 주소를 확인하지 못해 목록에 넣지 않았다(프랑스어 표시는 1169 제15조·소비법 R412 줄로 확인).
// EU 문서 제목·판본은 2026-12-12 EUR-Lex 원문을 브라우저로 열어 확인했다(서버 요청은 202 빈 응답).
export type LawConfirmSource = { label: string; url: string; baseline: string; how: string; tier?: 'core' | 'conditional'; when?: string };
export const law_confirm_sources: Record<LabelCountry, LawConfirmSource[]> = {
  fr: [
    // ── 핵심 ① 법령
    { tier: 'core', label: 'EU 식품정보제공규정 1169/2011', url: eurlex_all(eu_doc.eu_1169), baseline: '통합본 2025-04-01', how: '"All consolidated versions"에 2025-04-01보다 새 통합본·개정 규정이 있는지' },
    // ── 핵심 ① 법령(프랑스 국내) — 2026-12-12 Légifrance API(샌드박스)로 목차·조항 대조.
    //  제2절(LEGISCTA000032807816)이 표시 조항만 모은 절이다(예전 링크 LEGISCTA000032807810은 R412-1~R412-48 장 전체). R412-18은 제4절.
    //  D412-7-1(DDM 옆 "Ce produit peut être consommé après cette date" 등, L412-7)은 III항에 따라 프랑스에서 제조·판매하는 식품에만 적용 → 혜윰 제품 해당 없음.
    //  R412-7(프랑스 안에서 파는 식품 표시는 프랑스어, 1169 제15조 적용)이 라벨 언어 근거라 프랑스어 사용법(Loi 94-665)은 따로 두지 않는다.
    //  2026-12-11(최유진): Triman·Info-tri(환경법 L541-9-3·R541-12-17)는 포장 인쇄물이라 라벨에서 확인하지 않아 목록에서 뺐다.
    { tier: 'core', label: '프랑스 소비법 R412-2~R412-10·D412-7-1(제2절 표시와 라벨: 로트·프랑스어·순내용량·DLC 경과 판매 금지)', url: source_urls.fr_consumer_code_label_section, baseline: '2016-07-01 시행본(D412-7-1은 2022-11-19) · 2026-12-12 Légifrance API 대조', how: '제2절의 조항 목록과 각 조항의 Version en vigueur 날짜가 기준일 이후 바뀌었는지(월 1회 자동 확인: law_watch_fr.ts)' },
    { tier: 'core', label: '프랑스 소비법 R412-18(EU 강조·글루텐·원산지 규칙의 국내 적용)', url: source_urls.fr_r412_18, baseline: '2020-12-12 시행본(시행령 2020-1562) · 2026-12-12 Légifrance API 대조', how: '조항의 Version en vigueur 날짜가 2020-12-12보다 새로운지, 인용하는 EU 규칙 목록이 바뀌었는지(월 1회 자동 확인)' },
    // ── 핵심 ② 집행위 공식 해설(food.ec.europa.eu 안내 문서 페이지에 모여 있음)
    { tier: 'core', label: '집행위 1169/2011 적용 Q&A 고시 2018/C 196/01', url: eurlex_txt(eu_doc.ec_qa), baseline: '2018-06-08 관보(1. 서론 · 2. 일반 표시 · 3. 영양 표시)', how: '안내 문서 페이지(food.ec.europa.eu)에 이 고시를 대체하는 새 Q&A가 올라왔는지' },
    { tier: 'core', label: '집행위 알레르기 고시 2017/C 428/01', url: eurlex_txt(eu_doc.ec_allergen), baseline: '2017-07-13 고시(이탈리아어·크로아티아어·폴란드어판 정정만)', how: '이 고시를 대체하는 새 알레르기 고시가 나왔는지' },
    { tier: 'core', label: '집행위 QUID(원재료 함량) 고시 2017/C 393/05', url: eurlex_txt(eu_doc.ec_quid), baseline: '2017-11-21 관보', how: '이 고시를 대체하는 새 QUID 고시가 나왔는지' },
    { tier: 'core', label: '집행위 주원료 원산지 고시 2020/C 32/01', url: eurlex_txt(eu_doc.ec_origin), baseline: '2020-01-31 관보', how: '이 고시를 대체하는 새 고시가 나왔는지' },
    // 영양표 반올림(nutrition_label.ts eu_format)이 따르는 Table 4가 이 지침에 있다. 집행위 안내 문서 페이지의 PDF.
    { tier: 'core', label: '집행위 영양 표시 허용오차·반올림 지침(Guidance document … tolerances)', url: source_urls.ec_tolerance_guidance, baseline: '2012-12판', how: '안내 문서 페이지에 이 지침을 대체하는 새 판이 올라왔는지(월 1회 자동 확인)' },
    // ── 핵심 ③ 프랑스 감독기관 요약(조항 번호 없는 체크리스트용 — 최소 프랑스어, DLC·DDM 문구, 로트, 책임사업자, 주원료 원산지)
    { tier: 'core', label: 'DGCCRF 식품 표시 안내(Étiquetage des denrées alimentaires : les règles à connaître)', url: source_urls.dgccrf_labelling, baseline: '2026-07-23 작성판', how: '페이지의 작성일이 2026-07-23보다 새로운지, 포장 식품 필수 표시 목록이 바뀌었는지' },
    // ── 조건부(해당 제품일 때만)
    // 2026-12-10(출처 정리): 코드가 인용하는데 이 목록에 없던 출처를 더했다. EUR-Lex 통합본 날짜는 이날 원문 페이지("Current consolidated version")에서 확인.
    { tier: 'conditional', when: '냉동 제품', label: 'EU 급속냉동식품 지침 89/108/EEC(surgelé)', url: eurlex_all(eu_doc.eu_89_108), baseline: '통합본 2013-07-01', how: '"Current consolidated version"이 2013-07-01보다 새로운지, 제8조(제품명에 surgelé)가 바뀌었는지' },
    { tier: 'conditional', when: '경고 대상 색소(E110·E104·E122·E129·E102·E124) 사용', label: 'EU 식품첨가물 규칙 1333/2008 부속서 V(색소 경고)', url: eurlex_all(eu_doc.eu_1333), baseline: '통합본 2026-11-08', how: '첨가물 허가 때문에 통합본이 자주 바뀐다. 최신 통합본의 부속서 V(E110·E104·E122·E129·E102·E124 경고 문구)가 바뀌었는지만 확인' },
    { tier: 'conditional', when: '영양·건강 강조 표시를 넣을 때', label: 'EU 영양·건강 강조표시 규칙 1924/2006', url: eurlex_all(eu_doc.eu_1924), baseline: '통합본 2014-12-13', how: '"Current consolidated version"이 2014-12-13보다 새로운지' },
    // 2026-12-12: 출력 전 확인(gluten_free_claim)이 인용하는데 목록에 없던 규칙을 더했다.
    { tier: 'conditional', when: '"글루텐 프리" 표시를 넣을 때', label: 'EU 글루텐 무함유·저함유 표시 규칙 828/2014', url: eurlex_all(eu_doc.eu_828), baseline: '원문', how: '개정·폐지 표시가 있는지' },
    { tier: 'conditional', when: '표시한 원산지와 주원료 원산지가 다를 때', label: 'EU 주원료 원산지 시행규칙 2018/775', url: eurlex_all(eu_doc.eu_2018_775), baseline: '통합본 2019-06-09(2020-04-01 적용, 2026-12-12 SPARQL 확인)', how: '"Current consolidated version"이 2019-06-09보다 새로운지' },
    { tier: 'conditional', when: '로트 표기·생략', label: 'EU 로트 표시 지침 2011/91/EU', url: eurlex_all(eu_doc.eu_2011_91), baseline: '원문(개정 없음)', how: '개정·폐지 표시가 있는지' },
    { tier: 'conditional', when: '유기농 표기가 있는 원재료를 사용할 때', label: 'EU 유기농 생산·표시 규정 2018/848', url: eurlex_all(eu_doc.eu_2018_848), baseline: '통합본 2025-03-25(2026-12-14 EUR-Lex 대조)', how: '새 통합본이 있는지, 제30조의 표시 조건이 바뀌었는지' },
  ],
  sg: [
    { label: '싱가포르 식품규정(Food Regulations)', url: source_urls.sg_food_regulations, baseline: '현행본 2026-12-10(S 92/2025 반영)', how: '"Current version as at" 날짜와 Timeline에 기준일 이후 개정(S 번호)이 있는지' },
    { label: 'SFA 식품 표시 요건 안내', url: source_urls.sfa_labelling_page, baseline: '표시 가이드 2025-11 개정판', how: '새 개정판·시행 예정 공지가 있는지' },
    // 2026-12-10: 2026-01-30 시행 개정(Food (Amendment) Regulations 2025, S 92/2025)의 SFA 설명 자료. 넣은 물·LOT·원산지 문구·소형 포장·금지 강조·글루텐 프리 기준.
    { label: 'SFA 표시 개정 브리핑 자료(Amendments to Labelling Requirements for Prepacked Food)', url: source_urls.sfa_amendment_briefing, baseline: '41쪽판(2026-12-10 원문 대조, PDF)', how: '링크의 PDF가 새 판으로 바뀌었는지, 2026-01-30 이후 추가 개정 안내가 있는지' },
    { label: 'HPB 영양표시 가이드(A guide to nutrition labelling for food products)', url: source_urls.hpb_nutrition_labelling, baseline: '2024-08판(aug24)', how: '페이지의 가이드 PDF가 2024-08판보다 새 판인지(영양표 항목·반올림·1회 제공량)' },
  ],
};
export type LawConfirm = { country: LabelCountry; by: string; at: string; baseline: string };
export type LawConfirmStatus = { fresh: boolean; blockers: string[]; expires: string | null };
const day = 24 * 60 * 60 * 1000;
// 화면 표시용 날짜(브라우저 현지 날짜, YYYY-MM-DD). 기록(at)은 ISO 시각 그대로 둔다.
export const local_date = (d: Date | string): string => { const v = typeof d === 'string' ? new Date(d) : d; return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`; };
export function law_confirm_status(record: LawConfirm | null, country: LabelCountry, now: Date = new Date()): LawConfirmStatus {
  if (!record || record.country !== country || !record.by.trim() || Number.isNaN(Date.parse(record.at))) return { fresh: false, blockers: ['담당자 공식 원문 확인 기록 없음'], expires: null };
  const expires = new Date(Date.parse(record.at) + law_confirm_valid_days * day);
  const out: string[] = [];
  if (record.baseline !== rules_baseline.id) out.push('라벨 규칙 기준이 바뀌어 공식 원문 재확인 필요');
  if (now.getTime() >= expires.getTime()) out.push(`공식 원문 확인 후 ${law_confirm_valid_days}일 경과 · 재확인 필요`);
  if (Date.parse(record.at) > now.getTime() + 5 * 60 * 1000) out.push('확인 날짜가 현재보다 뒤 · 재확인 필요');
  return { fresh: out.length === 0, blockers: out, expires: local_date(expires) };
}
export const new_law_confirm = (country: LabelCountry, by: string, now: Date = new Date()): LawConfirm => ({ country, by: by.trim(), at: now.toISOString(), baseline: rules_baseline.id });

type Storage = { getItem(k: string): string | null; setItem(k: string, v: string): void };
const store_key = 'eyum_labels_law_confirm_v1';
export function read_law_confirms(storage: Storage | null): Partial<Record<LabelCountry, LawConfirm>> {
  try {
    const raw = storage?.getItem(store_key);
    const v = raw ? JSON.parse(raw) as unknown : null;
    if (!v || typeof v !== 'object') return {};
    const out: Partial<Record<LabelCountry, LawConfirm>> = {};
    for (const c of ['fr', 'sg'] as const) {
      const r = (v as Record<string, unknown>)[c] as Partial<LawConfirm> | undefined;
      if (r && r.country === c && typeof r.by === 'string' && typeof r.at === 'string' && typeof r.baseline === 'string') out[c] = { country: c, by: r.by, at: r.at, baseline: r.baseline };
    }
    return out;
  } catch { return {}; }
}
export function write_law_confirm(storage: Storage | null, record: LawConfirm): Partial<Record<LabelCountry, LawConfirm>> {
  const next = { ...read_law_confirms(storage), [record.country]: record };
  try { storage?.setItem(store_key, JSON.stringify(next)); } catch { /* 저장 실패 시 이 화면에서만 유지 */ }
  return next;
}
// 2026-12-10(최유진, 담당자 결정): 기록 저장소를 둘로 나눈다.
//  - 팀 공유(supabase_law_confirm_repository): 로그인한 혜윰 팀원 모두가 같은 기록을 본다. 확인 시각은 서버가 정한다.
//  - 이 브라우저(storage_law_repository): 계정 연결이 없는 개발 환경(mock)과, 팀 공유 DB가 아직 적용되지 않았을 때만 쓴다(화면에 그 사실을 표시).
export type LawConfirmLoad = { records: Partial<Record<LabelCountry, LawConfirm>>; where: 'team' | 'browser'; note: string | null };
export type LawConfirmRepository = { load(): Promise<LawConfirmLoad>; save(country: LabelCountry, by: string): Promise<LawConfirm> };
export function storage_law_repository(storage: Storage | null, note: string | null = null): LawConfirmRepository {
  return {
    load: async () => ({ records: read_law_confirms(storage), where: 'browser', note }),
    save: async (country, by) => { const record = new_law_confirm(country, by); write_law_confirm(storage, record); return record; },
  };
}
export const law_where_text: Record<LawConfirmLoad['where'], string> = { team: '팀 공유 기록(혜윰 팀원 모두 조회)', browser: '이 브라우저에만 기록' };
