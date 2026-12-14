// 2026-12-12(최유진, 담당자 요청): 확인 창 "근거:" 문구를 조각(" · ")으로 나눠
// 공식 원문 주소(가능하면 그 조항 위치까지)를 붙인다. 판정·저장 조건과는 무관한 표시용이다.
// 위치(앵커)는 2026-12-12 공식 페이지를 브라우저로 열어 id가 있는지 직접 확인한 것만 쓴다.
//  - EUR-Lex 1169/2011 통합본(2025-04-01): art_9·17·18·22·24·25·27, anx_III·VI·VII·VIII·X 확인. 부속서의 Part(예: VI Part A)는 따로 id 없음 → 부속서 위치까지.
//  - EUR-Lex 1333/2008: anx_V 확인. 지침 89/108/EEC 원문은 조항 id가 없어 문서 첫머리로.
//  - SSO 식품규정: 규정은 Part별로 나눠 열린다(ProvIds). 5·8A·10·10A는 Part III, 79·151A·184C는 Part IV에서 pr{번호}- 확인.
//    세부 항 id(예: 5(4)(b)(iv) = pr5-ps4-p1b-p2iv-)도 있지만 SSO가 열 때 규정 단위(pr{번호}-)로만 스크롤해 줘서(직접 확인: #pr10-·#pr151A-는 그 위치로,
//    #pr5-ps4-p1b-p2iv-는 맨 위에 머묾) 모두 규정 위치까지 연결한다. 5(4)(b)(iv)처럼 세부 항은 규정 5에서 조금 내려 읽는다.
//  - Légifrance는 자동 열람을 막아 조항 id를 확인하지 못했다 → 법령 확인 기록에 쓰는 R412 절(section) 주소로(2026-12-12 Légifrance API로 제2절 …816 확인).
//  - SFA 라벨 가이드, HPB 영양표시 가이드는 안내 페이지, SFA 개정 브리핑은 PDF(문서 안 위치 없음).
// 주소 자체는 source_urls.ts 한 곳에만 둔다(2026-12-12). 여기서는 근거 문구 → 주소·조항 위치만 정한다.
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { eu_doc, eurlex_html, source_urls } from './source_urls.ts';
export type BasisPart = { text: string; href: string | null };

const EU1169 = eurlex_html(eu_doc.eu_1169_consolidated);
const R1333 = eurlex_html(eu_doc.eu_1333);
const D89 = eurlex_html(eu_doc.eu_89_108);
// 규칙 828/2014(글루텐 무함유·저함유 표시): 부속서 id anx_1 확인(2026-12-12).
const R828 = eurlex_html(eu_doc.eu_828);
// 규칙 1924/2006(영양·건강 강조 표시): 문서 열림 확인(2026-12-12).
const R1924 = eurlex_html(eu_doc.eu_1924);
const SSO = source_urls.sg_food_regulations;
// 2026-12-12: 장 전체(…810) 대신 표시 조항만 모은 제2절(…816, R412-2~R412-10·D412-7-1)로. R412-18은 제4절이라 조항 주소로 바로 연다(Légifrance API 목차로 확인).
const LEGIFRANCE_R412 = source_urls.fr_consumer_code_label_section;
const LEGIFRANCE_R412_18 = source_urls.fr_r412_18;
const SFA_GUIDE = source_urls.sfa_labelling_page;
// 2026-12-12: 예전 안내 페이지 주소가 404가 됐다. SFA 표시 요건 페이지(SFA_GUIDE)에 "Briefing Deck for Amendments to Labelling Requirements for Prepacked Food" PDF로 옮겨져 있어 그 PDF 주소로 바꿨다.
// SFA가 PDF를 새로 올리면 주소(asset id)가 바뀔 수 있다 → 월 1회 자동 확인(law_watch.ts)이 페이지의 PDF 주소 변경도 알린다.
const SFA_AMEND = source_urls.sfa_amendment_briefing;
const HPB = source_urls.hpb_nutrition_labelling;
// 2026-12-12(FR 출처 정리 §101): 집행위 공식 해설 고시·주원료 원산지 시행규칙·DGCCRF 안내. EUR-Lex 원문은 이날 브라우저로 열어 제목·판본 확인(문서 안 위치 없음 → 문서 첫머리).
const EC_QA = eurlex_html(eu_doc.ec_qa);
const EC_ALLERGEN = eurlex_html(eu_doc.ec_allergen);
const EC_QUID = eurlex_html(eu_doc.ec_quid);
const EC_ORIGIN = eurlex_html(eu_doc.ec_origin);
const R775 = eurlex_html(eu_doc.eu_2018_775);
const R848 = eurlex_html(eu_doc.eu_2018_848_consolidated);
const DGCCRF = source_urls.dgccrf_labelling;

// 확인한 규정 → SSO Part. 목록에 없는 규정은 위치 없이 규정 전체 주소.
// 250B(글루텐 프리)는 Part IV에서 pr250B- 확인(2026-12-12). 9·9A·9B(금지 표현)는 Part III 본문에 있음 확인(2026-12-12).
const SSO_PART: Record<string, string> = { '5': 'P1III-', '6': 'P1III-', '7': 'P1III-', '8A': 'P1III-', '10': 'P1III-', '10A': 'P1III-', '79': 'P1IV-', '151A': 'P1IV-', '184C': 'P1IV-', '250B': 'P1IV-', '9': 'P1III-', '9A': 'P1III-', '9B': 'P1III-' };

function sso(reg: string): string {
  const part = SSO_PART[reg];
  return part ? `${SSO}?ProvIds=${part}#pr${reg}-` : SSO;
}

type Doc = 'eu1169' | 'r1333' | 'r828' | 'r1924' | 'd89' | 'sg' | 'fr' | null;

/** "EU 1169/2011 제9조 제1항 (g) · 제25조" → [{제9조…, #art_9}, {제25조, #art_25}]. 앞 조각의 법령을 이어받는다(뒤 조각이 조·부속서 번호만 있을 때). */
export function basis_links(basis: string): BasisPart[] {
  let doc: Doc = null;
  return basis.split(' · ').map(text => {
    const t = text.trim();
    if (/^SFA 라벨 가이드/.test(t)) { doc = null; return { text, href: SFA_GUIDE }; }
    if (/^SFA 개정 브리핑/.test(t)) { doc = null; return { text, href: SFA_AMEND }; }
    if (/^HPB 영양표시 가이드/.test(t)) { doc = null; return { text, href: HPB }; }
    if (/^집행위 Q&A 고시/.test(t)) { doc = null; return { text, href: EC_QA }; }
    if (/^집행위 알레르기 고시/.test(t)) { doc = null; return { text, href: EC_ALLERGEN }; }
    if (/^집행위 QUID 고시/.test(t)) { doc = null; return { text, href: EC_QUID }; }
    if (/^집행위 주원료 원산지 고시/.test(t)) { doc = null; return { text, href: EC_ORIGIN }; }
    if (/^(?:시행)?규칙 2018\/775/.test(t)) { doc = null; return { text, href: R775 }; }
    if (/^EU 2018\/848\b/.test(t)) { doc = null; return { text, href: R848 }; }
    if (/^DGCCRF/.test(t)) { doc = null; return { text, href: DGCCRF }; }
    if (/1169\/2011/.test(t)) doc = 'eu1169';
    else if (/1333\/2008/.test(t)) doc = 'r1333';
    else if (/89\/108\/EEC/.test(t)) doc = 'd89';
    else if (/828\/2014/.test(t)) doc = 'r828';
    else if (/1924\/2006/.test(t)) doc = 'r1924';
    else if (/^(싱가포르 )?식품규정/.test(t)) doc = 'sg';
    else if (/(소비법|소비자법) R412/.test(t)) doc = 'fr';
    const art = /제(\d+)조/.exec(t), anx = /부속서 ([IVX]+)\b/.exec(t);
    if (doc === 'eu1169') return { text, href: art ? `${EU1169}#art_${art[1]}` : anx ? `${EU1169}#anx_${anx[1]}` : EU1169 };
    if (doc === 'r1333') return { text, href: anx ? `${R1333}#anx_${anx[1]}` : R1333 };
    if (doc === 'd89') return { text, href: D89 };
    if (doc === 'r1924') return { text, href: R1924 };
    if (doc === 'r828') return { text, href: /부속서/.test(t) ? `${R828}#anx_1` : R828 };
    if (doc === 'fr') return { text, href: /R412-18\b/.test(t) ? LEGIFRANCE_R412_18 : LEGIFRANCE_R412 };
    // Second Schedule(기한 표시 대상 식품 목록): ProvIds=Sc2- 로 그 부칙만 열리는 것을 2026-12-12 확인.
    if (doc === 'sg' && /Second Schedule/.test(t)) return { text, href: `${SSO}?ProvIds=Sc2-` };
    if (doc === 'sg') { const reg = /^(?:싱가포르 )?(?:식품규정 )?(\d+[A-Z]?)/.exec(t); return { text, href: reg ? sso(reg[1]) : SSO }; }
    return { text, href: null };
  });
}
