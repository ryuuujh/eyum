// 2026-12-12 최유진(담당자 요청): 프랑스 라벨 규칙의 근거 자료가 바뀌었는지 월 1회 자동으로 비교한다.
// SG(services/law_watch.ts)와 같은 원칙 — 판정·저장·출력 조건과 무관한 "바뀌었으니 확인하라"는 알림용, 첫 실행은 기준만 남김, 자동 반영 없음.
// 대상(feature_spec §102):
//  ① EU 법령 8개 — EU 출판국 SPARQL(인증 없음)로 최신 통합본 CELEX를 비교하고, 바뀌면 Cellar(인증 없음)에서 프랑스어 본문을 받아 조·부속서별 지문을 비교한다.
//     EUR-Lex 웹페이지는 자동 요청에 202 빈 응답을 주지만 SPARQL·Cellar는 공개 API라 일반 요청으로 받는다(2026-12-12 확인).
//  ② EU 집행위 식품정보 안내 문서 페이지 — 해설 고시(Q&A·알레르기·QUID·주원료 원산지)·영양 허용오차 지침 목록. 새 문서가 올라오면 알린다(서버 요청 200).
//  ③ Légifrance API(PISTE, OAuth 키 필요) — 소비법 제2절 "Modes de présentation et étiquetage"(R412-2~R412-10·D412-7-1)와 R412-18의 조항별 판(id·시행일·상태)과 본문 지문.
//  - DGCCRF 안내는 서버 요청을 막아(403) 자동 확인 대상이 아니다(사람 확인, law_confirm.ts).
// 이 파일은 순수 계산만 한다. 실제 요청은 server/law_watch_fr_core.ts(주입)와 서버 전용 연결 파일(server-only)이 한다.

// 주소·식별자는 source_urls.ts 한 곳에만 둔다(2026-12-12).
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { eu_cellar_celex_url, eu_doc, eu_sparql_url, eurlex_all, legifrance_ids, source_urls } from './source_urls.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { excerpt_pair, excerpt_max_parts } from './law_change_review.ts';
import type { ChangeExcerpt } from './law_change_review';
export const fr_watch_sparql_url = eu_sparql_url;
export const fr_watch_cellar_url = eu_cellar_celex_url;
export const fr_watch_ec_guidance_url = source_urls.ec_guidance_page;
export const legifrance_consumer_code = legifrance_ids.consumer_code;
// 소비법 제2절(표시와 라벨): R412-2~R412-10, D412-7-1. 2026-12-12 Légifrance API 목차로 확인.
export const legifrance_label_section = legifrance_ids.label_section;
// 제2절 밖에서 따로 보는 조항(번호): R412-18(EU 규칙의 국내 적용 — 제4절).
export const legifrance_extra_articles = ['R412-18'];

export type FrWatchSourceId = 'eu_1169' | 'eu_89_108' | 'eu_1333' | 'eu_1924' | 'eu_828' | 'eu_2018_775' | 'eu_2011_91' | 'eu_2018_848' | 'ec_guidance' | 'fr_consumer_code';
export type FrWatchSource =
  | { id: FrWatchSourceId; kind: 'eu_act'; label: string; celex: string; baseline: string | null; url: string }
  | { id: FrWatchSourceId; kind: 'ec_guidance'; label: string; url: string }
  | { id: FrWatchSourceId; kind: 'legifrance'; label: string; url: string };

// baseline: 라벨 규칙을 대조한 통합본 CELEX(통합본이 없으면 null = 원문). law_confirm.ts의 기준 판본과 같다.
const act = (id: FrWatchSourceId, celex: string, label: string, baseline: string | null): FrWatchSource =>
  ({ id, kind: 'eu_act', label, celex, baseline, url: eurlex_all(`CELEX:${celex}`) });
export const fr_watch_sources: FrWatchSource[] = [
  act('eu_1169', '32011R1169', 'EU 식품정보제공규정 1169/2011', '02011R1169-20250401'),
  act('eu_89_108', '31989L0108', 'EU 급속냉동식품 지침 89/108/EEC', '01989L0108-20130701'),
  act('eu_1333', '32008R1333', 'EU 식품첨가물 규칙 1333/2008', '02008R1333-20261108'),
  act('eu_1924', '32006R1924', 'EU 영양·건강 강조표시 규칙 1924/2006', '02006R1924-20141213'),
  act('eu_828', '32014R0828', 'EU 글루텐 무함유·저함유 표시 규칙 828/2014', '02014R0828-20140731'),
  act('eu_2018_775', '32018R0775', 'EU 주원료 원산지 시행규칙 2018/775', '02018R0775-20190609'),
  act('eu_2011_91', '32011L0091', 'EU 로트 표시 지침 2011/91/EU', null),
  act('eu_2018_848', eu_doc.eu_2018_848.replace(/^CELEX:/, ''), 'EU 유기농 생산·표시 규정 2018/848', eu_doc.eu_2018_848_consolidated.replace(/^CELEX:/, '')),
  { id: 'ec_guidance', kind: 'ec_guidance', label: 'EU 집행위 식품정보 안내 문서(해설 고시·영양 허용오차 지침)', url: fr_watch_ec_guidance_url },
  { id: 'fr_consumer_code', kind: 'legifrance', label: '프랑스 소비법 제2절 표시와 라벨(R412-2~R412-10·D412-7-1) · R412-18', url: source_urls.fr_consumer_code_label_section },
];

// 출처별 마지막 확인 결과(DB에는 이 모양 그대로 JSON — 저장 위치 미정).
//  - eu_act: version = 최신 통합본 CELEX(없으면 null), parts = 조·부속서 id → 본문 지문(통합본 본문이 Cellar에 없으면 원문 본문 — 828/2014).
//  - ec_guidance: items = 문서 제목 | 주소.
//  - legifrance: parts = 조항 번호 → "판 id|시행일|상태|본문 지문".
//  - legifrance: texts = 조항 번호 → 본문(공식 공개 원문, 2026-12-13 추가 — 다음 변경 때 이전·이후 발췌를 보이려고). 예전 기록에는 없다.
// body_missing(2026-12-13 PR #59 5차 검토 ②) = EU 법령에서 요청한 판(version)의 본문을 받지 못해 원문(원법) 본문으로 parts를 채운 기록.
//  이 기록과의 비교로는 어느 조·부속서가 바뀌었는지 말할 수 없다(compare_fr_snapshot이 바뀐 곳을 비워 둔다).
//  6차 검토: 새 판 본문과 원법 본문을 모두 받지 못한 기록도 body_missing이고, 그때 parts는 비어 있다.
export type FrWatchSnapshot = { source_id: FrWatchSourceId; checked_at: string; version: string | null; parts: Record<string, string>; items: string[]; texts?: Record<string, string>; body_missing?: boolean };
export type FrWatchChangeKind = 'new_version' | 'baseline_mismatch' | 'new_items' | 'article_changed' | 'unreadable';
// excerpts = 바뀐 곳의 이전·이후 본문 발췌(2026-12-13, law_change_review.ts). 이전 본문을 구할 수 없으면 없다.
// fingerprint = 바뀐 뒤 내용을 가리키는 값(새 통합본·조항의 새 판 id·시행일·본문 지문 등, 2026-12-13 유정현 검토 ③) — 알림 중복 판정(change_key)에 넣는다.
//  2026-12-13(PR #59 재검토 ①): 바뀌기 전 기준(이전 확인 시각과 이전 내용)도 넣는다 — A → B → C → B처럼 예전 내용으로 되돌아간 변경도 새 알림으로 남게(law_watch.ts와 같음).
//  첫 실행의 baseline_mismatch는 이전 기준이 없어 최신 통합본만 넣는다.
export type FrWatchChange = { source_id: FrWatchSourceId; label: string; kind: FrWatchChangeKind; summary: string; sections: string[]; url: string; excerpts?: ChangeExcerpt[]; fingerprint?: string };

// ───── ① EU 법령: SPARQL·Cellar ─────
// 기본 CELEX(3yyyyXnnnn)의 통합본은 0yyyyXnnnn-YYYYMMDD. 날짜가 뒤에 붙어 문자열 최댓값이 최신이다.
// 2026-12-12: 처음엔 모든 CELEX를 접두어로 훑었는데 실제 실행에서 수십 초~시간 초과 → 통합본이 원문을 가리키는 관계(act_consolidated_based_on_resource_legal)로 바로 찾는다(약 1초).
export function sparql_latest_query(bases: string[]): string {
  const values = bases.map(b => `"${b.replace(/[^0-9A-Z]/g, '')}"^^xsd:string`).join(' ');
  return [
    'PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>',
    'PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>',
    'SELECT (STR(?bl) AS ?base) (STR(?cl) AS ?celex) WHERE {',
    `  VALUES ?bl { ${values} }`,
    '  ?b cdm:resource_legal_id_celex ?bl .',
    '  ?c cdm:act_consolidated_based_on_resource_legal ?b ; cdm:resource_legal_id_celex ?cl .',
    '}',
  ].join('\n');
}
// SPARQL JSON 결과(원문별 통합본 여러 줄) → 기본 CELEX별 최신 통합본(없으면 null). 모양이 틀리면 오류(조용히 "통합본 없음"으로 보지 않는다).
export function parse_sparql_latest(json: unknown, bases: string[]): Record<string, string | null> {
  const rows = (json as { results?: { bindings?: unknown } })?.results?.bindings;
  if (!Array.isArray(rows)) throw new Error('SPARQL 응답 형식이 다름');
  const out: Record<string, string | null> = Object.fromEntries(bases.map(b => [b, null]));
  for (const r of rows as Array<Record<string, { value?: unknown }>>) {
    const base = r.base?.value, celex = r.celex?.value ?? r.latest?.value;
    if (typeof base !== 'string' || !Object.hasOwn(out, base) || typeof celex !== 'string') continue;
    // 같은 해의 원산지(2018/775)와 유기농(2018/848) 등 다른 법령의 통합본은 비교 기준으로 쓰지 않는다.
    if (!/^0\d{4}[A-Z]\d{4}-\d{8}$/.test(celex) || !celex.startsWith(`0${base.slice(1)}-`)) continue;
    if (celex > (out[base] ?? '')) out[base] = celex;
  }
  return out;
}
// Cellar 주소: CELEX의 괄호는 %28·%29로 바꿔야 받힌다(그대로 두면 404, 2026-12-12 확인).
export const cellar_url = (celex: string): string => fr_watch_cellar_url + encodeURIComponent(celex).replace(/\(/g, '%28').replace(/\)/g, '%29');
const text_of = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
// EUR-Lex·Cellar 본문(XHTML)을 조(art_9)·부속서(anx_X) 단위로 나눈다. 제목 칸(art_9.tit_1)은 따로 나누지 않는다.
// 2026-12-12 실제 실행: 1169/2011·1333/2008 통합본은 id="art_9"·"anx_X"가 있지만, 예전 형식 통합본(89/108·1924/2006·2018/775)은 id가 없고
// <p class="title-article-norm">Article 2</p>·<p class="title-annex-1">ANNEXE …</p> 제목 줄로만 나뉜다 → id가 없으면 제목 줄로 나눈다.
export function act_parts(html: string): Record<string, string> {
  // 2026-12-13 실제 실행: id 위치에서 자르면 앞 조각에 "id=\"art_2\">"·뒤 조각에 "<div class=…" 같은 태그 조각이 본문으로 남아
  //  판 형식만 다른 두 통합본(2018-01-01 ↔ 2025-04-01)의 70개 조가 모두 바뀐 것으로 보였다 → id가 든 태그의 시작(<)에서 자른다.
  let marks = [...html.matchAll(/\bid="((?:art_[0-9]+[a-z]?)|(?:anx_[IVXL]+))"/g)].map(m => ({ id: m[1], at: Math.max(0, html.lastIndexOf('<', m.index ?? 0)) }));
  if (!marks.length) {
    let annex = 0;
    marks = [...html.matchAll(/<p\b[^>]*class="(title-article-norm|title-annex-1)"[^>]*>([\s\S]*?)<\/p>/g)].flatMap(m => {
      const t = text_of(m[2]);
      if (m[1] === 'title-article-norm') { const n = /^Article\s+(premier|1er|\d+\s*[a-z]?)\b/i.exec(t)?.[1]; return n ? [{ id: `art_${/^(premier|1er)$/i.test(n) ? '1' : n.replace(/\s+/g, '').toLowerCase()}`, at: m.index ?? 0 }] : []; }
      annex += 1;
      const r = /^ANNEXE?\s+([IVXL]+)\b/i.exec(t)?.[1];
      return [{ id: `anx_${r ? r.toUpperCase() : ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'][annex - 1] ?? String(annex)}`, at: m.index ?? 0 }];
    });
  }
  const out: Record<string, string> = {};
  marks.forEach((m, i) => { const t = text_of(html.slice(m.at, marks[i + 1]?.at ?? html.length)); if (t) out[m.id] = (out[m.id] ? `${out[m.id]} ` : '') + t; });
  return out;
}
// 조·부속서 순서: 조(번호순) 다음 부속서(로마 숫자순).
const roman = (r: string) => [...r].reduce((n, c, i, a) => { const v = ({ I: 1, V: 5, X: 10, L: 50 } as Record<string, number>)[c] ?? 0, w = ({ I: 1, V: 5, X: 10, L: 50 } as Record<string, number>)[a[i + 1]] ?? 0; return n + (v < w ? -v : v); }, 0);
export const part_order = (a: string, b: string): number => {
  const k = (id: string): [number, number, string] => id.startsWith('art_') ? [0, parseInt(id.slice(4), 10), id] : id.startsWith('anx_') ? [1, roman(id.slice(4)), id] : [2, 0, id];
  const x = k(a), y = k(b);
  return x[0] - y[0] || x[1] - y[1] || x[2].localeCompare(y[2]);
};
// art_9 → 제9조, anx_X → 부속서 X
export const part_name = (id: string): string => id.startsWith('art_') ? `제${id.slice(4)}조` : id.startsWith('anx_') ? `부속서 ${id.slice(4)}` : id;
const version_date = (celex: string | null) => celex?.match(/-(\d{4})(\d{2})(\d{2})$/)?.slice(1).join('-') ?? '원문';

// ───── ② 집행위 안내 문서 페이지 ─────
// 본문(<main>)의 EUR-Lex 고시·문서 내려받기 링크를 "제목 | 주소"로. 같은 주소는 하나.
export function ec_guidance_items(html: string, page_url: string = fr_watch_ec_guidance_url): string[] {
  const main = html.slice(Math.max(0, html.indexOf('<main')));
  const seen = new Map<string, string>();
  for (const m of main.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = m[1].replace(/&amp;/g, '&');
    if (!/eur-lex\.europa\.eu|\/document\/download\//.test(href)) continue;
    const url = new URL(href, page_url).toString(), title = text_of(m[2]);
    if (!seen.has(url)) seen.set(url, `${title} | ${url}`);
  }
  return [...seen.values()].sort();
}

// ───── ③ Légifrance ─────
// 목차(consult/code/tableMatieres)에서 제2절 조항과 따로 보는 조항(R412-18)의 id·번호를 찾는다.
type TocSection = { id?: string; title?: string; articles?: Array<{ id?: string; num?: string; etat?: string }>; sections?: TocSection[] };
export function legifrance_targets(toc: unknown, section_id: string = legifrance_label_section, extra: string[] = legifrance_extra_articles): Array<{ id: string; num: string }> {
  const out = new Map<string, string>();
  const take = (s: TocSection) => { for (const a of s.articles ?? []) if (a.id && a.num && a.etat !== 'ABROGE') out.set(a.num, a.id); for (const x of s.sections ?? []) take(x); };
  let found = false;
  const walk = (s: TocSection) => {
    for (const x of s.sections ?? []) {
      if (x.id === section_id) { take(x); found = true; }
      for (const a of x.articles ?? []) if (a.num && a.id && extra.includes(a.num) && a.etat !== 'ABROGE') out.set(a.num, a.id);
      walk(x);
    }
  };
  walk(toc as TocSection);
  if (!found) throw new Error(`목차에서 ${section_id}(제2절)를 찾지 못함(구성 변경 가능)`);
  for (const n of extra) if (!out.has(n)) throw new Error(`목차에서 ${n}를 찾지 못함`);
  return [...out].map(([num, id]) => ({ num, id })).sort((a, b) => a.num.localeCompare(b.num, 'fr', { numeric: true }));
}
// consult/getArticle 응답 → "판 id|시행일|상태|본문"(본문은 지문 계산 전 텍스트). 시행일은 YYYY-MM-DD.
export function legifrance_article_key(json: unknown): { id: string; num: string; date: string; etat: string; text: string } {
  const a = (json as { article?: Record<string, unknown> })?.article;
  if (!a || typeof a.id !== 'string' || typeof a.num !== 'string') throw new Error('Légifrance 조항 응답 형식이 다름');
  // 2026-12-13(PR #59 7차 검토 ①과 같은 문제): 응답에 본문이 없으면 조항 본문이 지워진 것이 아니라 응답이 덜 온 것이다 — 오류로 두어 읽기 실패(기록 유지).
  //  그대로 받으면 "조항 변경" 알림(이전 본문 → 빈 글)이 남고, 다음 실행에 본문이 돌아오면 한 번 더 생긴다.
  if (typeof a.texte !== 'string' || !text_of(a.texte)) throw new Error(`Légifrance 조항 응답에 본문이 없음(${a.num})`);
  const ms = typeof a.dateDebut === 'number' ? a.dateDebut : NaN;
  return { id: a.id, num: a.num, date: Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : '', etat: typeof a.etat === 'string' ? a.etat : '', text: text_of(typeof a.texte === 'string' ? a.texte : '') };
}

// ───── 비교 ─────
const list = (a: string[]) => a.length > 8 ? `${a.slice(0, 8).join(', ')} 외 ${a.length - 8}곳` : a.join(', ');
// 요청한 판의 본문 없이 비교한 EU 판본 변경 알림에 적는 말(바뀐 조·부속서를 적지 않는 이유).
export const body_missing_note = '판본 본문을 받지 못해 바뀐 곳을 특정하지 못함 — 링크에서 직접 확인';
const parts_note = (changed: string[]) => changed.length ? `바뀐 곳: ${list(changed)}` : '조항 본문은 그대로(서식·주석만)';
/** 2026-12-13(PR #59 6차 검토): 두 판의 본문을 실제로 받아 발췌를 만들었으면, 그때 알게 된 바뀐 조·부속서 이름(changed)을 알림에 채운다.
 *  - 첫 실행의 대조 판 불일치: 바뀐 곳이 비어 있으면 채운다(전과 같음).
 *  - 본문 없는 기록과 비교해 "특정하지 못함"으로 적힌 판본 변경: 발췌가 붙는데 요약이 "특정하지 못함"이면 서로 어긋나므로 바뀐 곳과 요약을 함께 고친다.
 *  받은 변경을 고쳐 그대로 돌려준다. */
export function with_changed_parts<T extends { kind: string; sections: string[]; summary: string }>(change: T, changed: string[]): T {
  if (change.sections.length) return change;
  if (change.kind === 'baseline_mismatch') change.sections = changed;
  else if (change.kind === 'new_version' && change.summary.includes(body_missing_note)) { change.sections = changed; change.summary = change.summary.replace(body_missing_note, parts_note(changed)); }
  return change;
}
export function compare_fr_snapshot(source: FrWatchSource, prev: FrWatchSnapshot | null, next: FrWatchSnapshot): FrWatchChange[] {
  const base = { source_id: source.id, label: source.label, url: source.url };
  if (source.kind === 'eu_act') {
    // 첫 실행이어도 라벨 규칙이 대조한 판(baseline)과 최신 통합본이 다르면 알린다(규칙이 이미 뒤처진 상태).
    if (!prev) return next.version !== source.baseline
      ? [{ ...base, kind: 'baseline_mismatch', sections: [], summary: `최신 통합본 ${version_date(next.version)}(${next.version ?? source.celex}) · 라벨 규칙 대조 판 ${version_date(source.baseline)} · 바뀐 조항을 읽고 규칙·기준 판본(law_confirm.ts) 갱신`, fingerprint: next.version ?? '' }]
      : [];
    if (next.version === prev.version) return [];
    // 한쪽이라도 요청한 판의 본문이 아니면(원법 본문으로 대신 채운 기록) 조·부속서를 비교하지 않는다 — 판이 바뀌었다는 것만 알린다.
    const inexact = prev.body_missing === true || next.body_missing === true;
    const keys = inexact ? [] : [...new Set([...Object.keys(prev.parts), ...Object.keys(next.parts)])];
    const changed_keys = keys.filter(k => prev.parts[k] !== next.parts[k]).sort(part_order);
    const changed = changed_keys.map(part_name);
    return [{ ...base, kind: 'new_version', sections: changed, summary: `새 통합본 ${version_date(next.version)}(이전 ${version_date(prev.version)}) · ${inexact ? body_missing_note : parts_note(changed)} · 라벨 규칙 반영 여부 확인`, fingerprint: [next.version ?? '', ...changed_keys.map(k => `${k}:${next.parts[k] ?? '-'}`), `이전 ${prev.checked_at}`, prev.version ?? '', ...changed_keys.map(k => `${k}:${prev.parts[k] ?? '-'}`)].join('|') }];
  }
  if (!prev) return [];
  if (source.kind === 'ec_guidance') {
    const added = next.items.filter(i => !prev.items.includes(i));
    return added.length ? [{ ...base, kind: 'new_items', sections: added.map(i => i.split(' | ')[0]), summary: `새 안내 문서 ${added.length}건 · 기존 해설 고시를 대체하는지 확인`, fingerprint: `${added.join('|')}|이전 ${prev.checked_at}|${prev.items.join('|')}` }] : [];
  }
  const nums = [...new Set([...Object.keys(prev.parts), ...Object.keys(next.parts)])].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
  const changed_nums = nums.filter(n => prev.parts[n] !== next.parts[n]);
  const changed = changed_nums.map(n => !prev.parts[n] ? `${n}(새 조항)` : !next.parts[n] ? `${n}(삭제·폐지)` : `${n}(시행 ${next.parts[n].split('|')[1] || '?'})`);
  // 이전 본문을 아는 조항만 발췌한다(예전 기록에는 본문이 없어 "새 조항"처럼 보이지 않게 뺀다). 새 조항은 이전 본문이 빈 글자.
  const excerpts = changed_nums.flatMap(n => {
    const before = prev.parts[n] ? prev.texts?.[n] : '', after = next.parts[n] ? next.texts?.[n] : '';
    if (before === undefined || after === undefined) return [];
    const e = excerpt_pair(before, after, n, `소비법 ${n}`);
    return e ? [e] : [];
  }).slice(0, excerpt_max_parts);
  // 2026-12-13(유정현 검토 ③): 같은 조항이 같은 시행일로 다시 바뀌어도 새 판 값(판 id·시행일·상태·본문 지문)이 달라 새 알림이 된다.
  return changed.length ? [{ ...base, kind: 'article_changed', sections: changed, summary: `조항 변경 ${changed.length}건: ${list(changed)} · 원문을 읽고 라벨 규칙 반영 여부 확인`, ...(excerpts.length ? { excerpts } : {}), fingerprint: [...changed_nums.map(n => `${n}:${next.parts[n] ?? '-'}`), `이전 ${prev.checked_at}`, ...changed_nums.map(n => `${n}:${prev.parts[n] ?? '-'}`)].join('|') }] : [];
}
