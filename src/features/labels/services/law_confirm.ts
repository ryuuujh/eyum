// 2026-12-10 최유진(라벨 정확도 3단계): 법령 최신성은 자동 조회(4단계에서 삭제)가 아니라 "담당자가 공식 원문을 열어 확인한 날짜·이름"으로 판단한다.
// - 이 탭의 생성 규칙은 기준일(rules_baseline.date)에 공식 원문과 대조했다(feature_spec §75). 담당자는 아래 원문에서 기준일 이후 개정·시행 예정 공지가 없음을 확인하고 기록한다.
// - 기록은 나라별로 하나이며 확인일로부터 law_confirm_valid_days일 동안 유효하다. 기준(rules_baseline.id)이 바뀌면(규칙 갱신) 이전 기록은 무효다.
// - 기록 자체는 법령 적합성 판정이 아니라 "사람이 원문을 확인했다"는 기록이다. 개정이 있으면 확인하지 말고 개발 담당에게 알린다.
// - 저장 위치: 로그인하면 팀 공유 DB(label_law_confirms, 마이그레이션 20261210000100 — DB 담당 검토·적용 전). 개발 환경(mock)·DB 미적용 때는 이 브라우저(localStorage).
import type { LabelCountry } from './label_generator';

export const rules_baseline = { id: 'labels-rules-20261210', date: '2026-12-10' } as const;
export const law_confirm_valid_days = 30;
export type LawConfirmSource = { label: string; url: string; baseline: string; how: string };
export const law_confirm_sources: Record<LabelCountry, LawConfirmSource[]> = {
  fr: [
    { label: 'EU 식품정보제공규정 1169/2011', url: 'https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=CELEX:32011R1169', baseline: '통합본 2025-04-01', how: '"All consolidated versions"에 2025-04-01보다 새 통합본·개정 규정이 있는지' },
    { label: 'EU 로트 표시 지침 2011/91/EU', url: 'https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=CELEX:32011L0091', baseline: '원문(개정 없음)', how: '개정·폐지 표시가 있는지' },
    // 2026-12-10(출처 정리): 코드가 인용하는데 이 목록에 없던 출처를 더했다. EUR-Lex 통합본 날짜는 이날 원문 페이지("Current consolidated version")에서 확인.
    { label: 'EU 급속냉동식품 지침 89/108/EEC(surgelé)', url: 'https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=CELEX:31989L0108', baseline: '통합본 2013-07-01', how: '"Current consolidated version"이 2013-07-01보다 새로운지, 제8조(제품명에 surgelé)가 바뀌었는지' },
    { label: 'EU 식품첨가물 규칙 1333/2008 부속서 V(색소 경고)', url: 'https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=CELEX:32008R1333', baseline: '통합본 2026-11-08', how: '첨가물 허가 때문에 통합본이 자주 바뀐다. 최신 통합본의 부속서 V(E110·E104·E122·E129·E102·E124 경고 문구)가 바뀌었는지만 확인' },
    { label: 'EU 영양·건강 강조표시 규칙 1924/2006', url: 'https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=CELEX:32006R1924', baseline: '통합본 2014-12-13', how: '"Current consolidated version"이 2014-12-13보다 새로운지' },
    { label: 'EU 알레르기 정보 고시 2017/C 428/01', url: 'https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:52017XC1213(01)', baseline: '2017-07-13 고시(이탈리아어·크로아티아어·폴란드어판 정정만)', how: '이 고시를 대체하는 새 알레르기 고시가 나왔는지' },
    // 2026-12-11(출처 재검토): R412-18은 기한·로트 조항이 아니라 EU 시행규칙을 국내에 적용하는 조항이라 따로 뺐다. 범위는 output_checks와 같은 R412-3~R412-10.
    // 링크는 조항(또는 그 조항이 든 장) 주소로. 환경법 두 조항은 조항 주소를 확인하지 못해 Légifrance 첫 화면을 유지한다.
    { label: '프랑스 소비법 R412-3~R412-10(로트·프랑스어·순내용량·DLC 경과 판매 금지)', url: 'https://www.legifrance.gouv.fr/codes/section_lc/LEGITEXT000006069565/LEGISCTA000032807810/', baseline: '2026-12-10 현행본 대조', how: '링크의 제2장 "Mesures d\'application"(R412-1~R412-48)에서 R412-4(로트)·R412-7(프랑스어)·R412-8(순내용량)·R412-9(DLC 경과 판매 금지)를 열어 기준일 이후 개정(Version en vigueur 날짜)이 있는지' },
    { label: '프랑스 소비법 R412-18(EU 원산지·글루텐 시행규칙 적용)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000042662555', baseline: '2020-12-12 시행본(시행령 2020-1562)', how: '조항의 Version en vigueur 날짜가 2020-12-12보다 새로운지, 인용하는 EU 시행규칙(1337/2013·828/2014·2018/775) 목록이 바뀌었는지' },
    { label: '프랑스 환경법 L541-9-3·R541-12-17(Triman·Info-tri)', url: 'https://www.legifrance.gouv.fr/', baseline: '2026-12-10 검색 결과로 확인(원문 직접 열람 전)', how: 'Code de l\'environnement에서 L541-9-3·R541-12-17을 검색해 기준일 이후 개정(Version en vigueur 날짜)이 있는지' },
  ],
  sg: [
    { label: '싱가포르 식품규정(Food Regulations)', url: 'https://sso.agc.gov.sg/SL/SFA1973-RG1', baseline: '현행본 2026-12-10(S 92/2025 반영)', how: '"Current version as at" 날짜와 Timeline에 기준일 이후 개정(S 번호)이 있는지' },
    { label: 'SFA 식품 표시 요건 안내', url: 'https://www.sfa.gov.sg/regulatory-standards-frameworks-guidelines/food-labelling-packaging-guidelines/labelling-requirements-for-food', baseline: '표시 가이드 2025-11 개정판', how: '새 개정판·시행 예정 공지가 있는지' },
    // 2026-12-10: 2026-01-30 시행 개정(Food (Amendment) Regulations 2025, S 92/2025)의 SFA 설명 자료. 넣은 물·LOT·원산지 문구·소형 포장·금지 강조·글루텐 프리 기준.
    { label: 'SFA 표시 개정 브리핑 자료(Amendments to Labelling Requirements for Prepacked Food)', url: 'https://www.sfa.gov.sg/regulatory-standards-frameworks-guidelines/food-labelling-packaging-guidelines/labelling-amendments-to-the-food-regulations', baseline: '41쪽판(2026-12-10 원문 대조, PDF)', how: '링크의 PDF가 새 판으로 바뀌었는지, 2026-01-30 이후 추가 개정 안내가 있는지' },
    { label: 'HPB 영양표시 가이드(A guide to nutrition labelling for food products)', url: 'https://www.hpb.gov.sg/healthy-living/food-beverage/nutrition-labelling-and-claims', baseline: '2024-08판(aug24)', how: '페이지의 가이드 PDF가 2024-08판보다 새 판인지(영양표 항목·반올림·1회 제공량)' },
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
// 2026-12-10(최유진, 담당자 결정 "법령 확인 기록 팀이 볼 수 있게"): 기록 저장소를 둘로 나눈다.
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
