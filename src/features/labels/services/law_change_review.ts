// 2026-12-13 최유진(담당자 결정): 근거 자료가 바뀌면 기계가 바뀐 내용·혜윰 제품 해당 여부·영향 받는 [확인] 줄·고치는 안·출처를 정리해 보여 주고,
// 라벨 규칙 반영은 사람이 승인한다(자동 반영 없음). feature_spec §124.
// 이 파일은 순수 계산만 한다: 바뀐 본문 발췌(이전·이후), AI에 보낼 입력, AI 답 형식(zod), AI 답 검증, HOME 한 줄.
// - AI 답은 그대로 믿지 않는다. 인용은 실제 발췌 본문에 있는 글자여야 하고(없으면 "인용 확인 실패"로 표시),
//   [확인] 줄은 실제 있는 확인 id만 남기고, 시행일은 이후 본문에 그 날짜 문장이 있을 때만 보인다. 출처 주소는 AI가 아니라 자동 확인 기록(DB url)에서만 쓴다.
// - AI에는 공식 공개 원문 발췌와 라벨 규칙의 [확인] 제목·근거 조항만 보낸다. 제품·기업 자료·개인정보는 보내지 않는다.
import { z } from 'zod';
import type { LabelCountry } from './label_generator';
import type { OutputCheckContext } from './output_checks';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { output_checks } from './output_checks.ts';

// 바뀐 곳 하나의 발췌. part = 조·부속서 id(art_9 · anx_II) 또는 소비법 조항 번호(R412-9) 또는 PDF 쪽(p12).
// before가 빈 글자면 새로 생긴 곳, after가 빈 글자면 삭제된 곳. cut_* = 앞·뒤를 잘라 냈는지(화면에 … 표시).
export type ChangeExcerpt = { part: string; name: string; before: string; after: string; cut_start: boolean; cut_end: boolean };

export const excerpt_max_chars = 1500;   // 발췌 한쪽의 최대 글자 수
export const excerpt_context = 240;      // 바뀐 곳 앞뒤로 남기는 글자 수
export const excerpt_max_parts = 6;      // 알림 하나에 담는 바뀐 곳 수

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

/** 이전·이후 본문에서 같은 앞부분·뒷부분을 덜어 내고 바뀐 곳과 앞뒤 문맥만 남긴다. 같으면 null. */
export function excerpt_pair(before: string, after: string, part: string, name: string): ChangeExcerpt | null {
  const a = norm(before), b = norm(after);
  if (a === b) return null;
  if (!a || !b) {
    const t = a || b;
    return { part, name, before: a ? t.slice(0, excerpt_max_chars) : '', after: b ? t.slice(0, excerpt_max_chars) : '', cut_start: false, cut_end: t.length > excerpt_max_chars };
  }
  const max = Math.min(a.length, b.length);
  let p = 0;
  while (p < max && a[p] === b[p]) p++;
  let q = 0;
  while (q < max - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q++;
  // 앞부분은 둘이 같으므로 시작 위치도 같다. 단어 중간에서 자르지 않도록 공백 뒤에서 시작한다.
  let start = Math.max(0, p - excerpt_context);
  if (start > 0) { const sp = a.lastIndexOf(' ', start); start = sp >= 0 && sp >= start - 40 ? sp + 1 : start; }
  const end_of = (s: string) => {
    let end = Math.min(s.length, s.length - q + excerpt_context);
    if (end < s.length) { const sp = s.indexOf(' ', end); end = sp >= 0 && sp <= end + 40 ? sp : end; }
    return Math.min(end, start + excerpt_max_chars);
  };
  const ea = end_of(a), eb = end_of(b);
  return { part, name, before: a.slice(start, ea), after: b.slice(start, eb), cut_start: start > 0, cut_end: ea < a.length || eb < b.length };
}

// ───── 라벨 규칙의 [확인] 목록 ─────
export type ReviewTarget = { id: string; title: string; basis: string };
/** 그 나라 라벨에 나올 수 있는 [확인] 전체(개별포장·외박스, 조건부 확인 포함). 같은 id는 근거를 합친다. */
export function review_targets(country: LabelCountry): ReviewTarget[] {
  const by_id = new Map<string, ReviewTarget>();
  // SG 표시 의무 있음·없음은 서로 배타적이다. 각 선택에서 나타나는 확인을 합치고,
  // 화면에 새 조건이 생기면 이곳도 함께 검토하도록 모든 조건의 값을 지정한다.
  const duties = country === 'sg' ? [false, true] : [false];
  for (const pack of ['unit', 'outer'] as const) for (const required of duties) {
    const context: Required<OutputCheckContext> = {
      sg_lot_empty: true, sg_nutrition_held: true, sg_nip_duty_none: country === 'sg' && !required, sg_nip_duty_yes: required,
      empty_conditional: ['storage', 'instructions'], storage_conditional: true, frozen: true, gluten_free_claim: true, organic: true,
    };
    for (const c of output_checks(country, pack, context)) {
      const had = by_id.get(c.id);
      // 같은 제목의 선택지는 표시 조건까지 전달해야 항목별 영향 범위를 구분할 수 있다.
      const include_choice = c.group === 'sg_nutrients' || c.group === 'sg_date_size';
      if (!had) by_id.set(c.id, { id: c.id, title: include_choice ? `${c.title} · ${c.label}` : c.title, basis: c.basis });
      else if (!had.basis.includes(c.basis)) had.basis = `${had.basis} · ${c.basis}`;
    }
  }
  // 제품별 추가 확인은 문구·수치·담당자 입력을 보내지 않고 분야별 고정 제목과 근거만 검토한다.
  const fr = country === 'fr';
  return [...by_id.values(),
    { id: country+'_nutrition_claims', title:'영양·건강 강조와 표시 기준량',
      basis:fr?'EU 1924/2006 제5·8·9·10조 · 부속서 · EU 1169/2011 제7·31조 · 부속서 XIV':'싱가포르 식품규정 8A·9·9A·9B · HPB 영양표시 가이드 부록 I' },
    { id: country+'_product_conditions', title:'제품 유형·보관 조건과 적용 예외',
      basis:fr?'EU 1169/2011 제17·24·25조 · 부속서 VI·X':'싱가포르 식품규정 10·79·184A~D · 제2·16부속표' },
    { id: country+'_food_law', title:'식품명·원산지·사업자 주소·원료 함량과 고형량',
      basis:fr?'EU 1169/2011 제7·8·9·17·22·26조 · 부속서 VIII · 부속서 IX · EU 2018/775 제2·3조':'싱가포르 식품규정 5(4)(a)·(d)·(e)' },
    { id: country+'_ingredient_law', title:'알레르기·글루텐 저감·첨가물과 추가 경고',
      basis:fr?'EU 1169/2011 제21조 · 부속서 II · 부속서 III · EU 1333/2008 제24조 · 부속서 V · EU 828/2014 부속서':'싱가포르 식품규정 5(4)(b)·(c)·(f) · 151A · 250B' },
  ];
}

// 근거 문장(예: "EU 1169/2011 제18조 · 부속서 VII Part A · 규칙 1333/2008 부속서 V · 프랑스 소비법 R412-9")에서 법령 번호별로 인용한 조·부속서를 모은다.
// 법령 번호가 없는 칸은 앞 칸의 법령을 이어받는다. 소비법 조항 번호(R412-9 등)는 법령과 상관없이 그대로 모은다.
export function cited_parts(targets: ReviewTarget[]): { acts: Map<string, Set<string>>; codes: Set<string> } {
  const acts = new Map<string, Set<string>>(), codes = new Set<string>();
  for (const t of targets) {
    let act: string | null = null;
    for (const seg of t.basis.split(' · ')) {
      act = /\b(\d{2,4}\/\d{2,4})\b/.exec(seg)?.[1] ?? act;
      for (const m of seg.matchAll(/\b([RDL]\d{3}-\d+(?:-\d+)?)\b/g)) codes.add(m[1]);
      if (!act) continue;
      const set = acts.get(act) ?? new Set<string>();
      // "제2·3조"처럼 한 번에 여러 조를 적은 것도 나눈다
      for (const m of seg.matchAll(/제(\d+[a-z]?(?:·\d+[a-z]?)*)조/g)) for (const n of m[1].split('·')) set.add(`art_${n}`);
      for (const m of seg.matchAll(/부속서\s+([IVXL]+)\b/g)) set.add(`anx_${m[1]}`);
      acts.set(act, set);
    }
  }
  return { acts, codes };
}
/** 출처 이름(예: "EU 식품정보제공규정 1169/2011")의 법령 번호 */
export const act_number = (label: string): string | null => /\b(\d{2,4}\/\d{2,4})\b/.exec(label)?.[1] ?? null;

/** 바뀐 곳 발췌를 고른다: [확인] 근거가 인용한 곳 먼저, 그다음 원래 순서. 최대 excerpt_max_parts개. */
export function pick_excerpts(all: ChangeExcerpt[], cited: Set<string>): ChangeExcerpt[] {
  return all.map((e, i) => ({ e, i, hit: cited.has(e.part) ? 0 : 1 })).sort((x, y) => x.hit - y.hit || x.i - y.i).slice(0, excerpt_max_parts).map(x => x.e);
}

// ───── AI 입력·답 형식 ─────
// 혜윰 제품 해당 여부 판단용 설명(제품 종류만 — 기업 원본·제품별 자료는 넣지 않는다).
export const product_profile = 'Hyeyum exports prepacked Korean rice cake foods (rice cakes, tteokbokki kits with sauce powder or sauce, some frozen and some ambient) to consumers in France and Singapore through importers. Labels are printed stickers in the local language placed on the retail pack and on the outer carton. Products may carry a gluten-free claim on some items; no health claims.';

export type LawReviewInput = {
  country: 'FR' | 'SG';
  source_label: string;
  change_summary: string;   // 자동 확인이 만든 한 줄(판 번호·바뀐 곳)
  excerpts: ChangeExcerpt[];
  checks: ReviewTarget[];
};

export const law_review_schema = z.object({
  summary_ko: z.string(),                       // 바뀐 내용 2~3문장(한국어)
  applies: z.enum(['yes', 'no', 'unclear']),    // 혜윰 제품 라벨에 해당하는가
  applies_reason_ko: z.string(),
  effective_date: z.string().nullable(),        // YYYY-MM-DD(본문에 적혀 있을 때만)
  effective_quote: z.string().nullable(),       // 그 날짜가 적힌 이후 본문 문장(그대로 인용)
  changes: z.array(z.object({ part: z.string(), before_quote: z.string(), after_quote: z.string(), meaning_ko: z.string() })),
  affected_checks: z.array(z.object({ id: z.string(), reason_ko: z.string(), proposal_ko: z.string() })),
  other_impact_ko: z.string().nullable(),       // [확인] 밖 영향(라벨 줄 문구 등). 없으면 null
});
export type LawReviewRaw = z.infer<typeof law_review_schema>;

export const law_review_instructions = `You review a change in an official food labelling source for a label-making tool. Answer in Korean (fields ending in _ko) and return only the JSON format.
You get: the source name, an automatic one-line change summary, excerpts of the changed parts (text before and after, each may be cut at the start or end), the label rule checks of the tool (id, title, legal basis), and a short product profile.
Rules:
- Use only the excerpts. Do not use outside knowledge about the law and do not guess what is not in the excerpts. If the excerpts are not enough, say so and use applies = "unclear".
- summary_ko: what changed, in 2-3 short sentences. Formatting-only changes (numbering, footnotes, punctuation) must be called formatting-only.
- changes: for each changed part you discuss, give part exactly as given in the excerpt, before_quote and after_quote copied character for character from that excerpt's before and after text (empty string when that side is empty), each at most 300 characters, and meaning_ko.
- applies: "yes" only if the changed text clearly applies to the products in the profile; "no" if it clearly does not (for example only alcoholic drinks, infant formula, meat, or non-food); otherwise "unclear". Give the reason in applies_reason_ko.
- affected_checks: only ids from the given checks whose title or legal basis concerns the changed text. For each, reason_ko and proposal_ko (what the person should change in that check or the label rule, or "변경 불필요" with why). Empty list if none.
- effective_date and effective_quote: only if the after text itself states a date of application or entry into force; copy that sentence into effective_quote. Otherwise both null.
- other_impact_ko: impact on label wording outside the checks, or null.
- Never invent article numbers, dates, quotes or URLs.`;

/** AI에 보낼 입력(JSON). 발췌·[확인] 목록·제품 종류 설명뿐이다. */
export function law_review_request(input: LawReviewInput): string {
  return JSON.stringify({
    country: input.country,
    source: input.source_label,
    automatic_summary: input.change_summary,
    excerpts: input.excerpts.map(e => ({ part: e.part, name: e.name, before: e.before, after: e.after, cut_start: e.cut_start, cut_end: e.cut_end })),
    checks: input.checks,
    product_profile,
  });
}

// ───── AI 답 검증 ─────
export type LawReviewChange = { part: string; name: string; before_quote: string; after_quote: string; meaning_ko: string; quote_ok: boolean };
export type LawReviewAffected = { id: string; title: string; reason_ko: string; proposal_ko: string };
export type LawReviewAi = {
  model: string; created_at: string;
  summary_ko: string; applies: 'yes' | 'no' | 'unclear'; applies_reason_ko: string;
  effective_date: string | null; effective_quote: string | null;
  changes: LawReviewChange[]; affected: LawReviewAffected[]; other_impact_ko: string | null;
  problems: string[];   // 검증에서 걸린 점(인용 확인 실패·없는 확인 id·시행일 문장 없음)
};
// DB label_law_notices.review에 담는 모양: 기계가 뽑은 발췌(늘) + AI 정리(성공했을 때만).
export type LawNoticeReview = { excerpts: ChangeExcerpt[]; ai: LawReviewAi | null; ai_error: string | null };

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const has_quote = (text: string, quote: string) => !norm(quote) || norm(text).includes(norm(quote));

/** AI 답을 형식 검사하고, 인용·확인 id·시행일을 실제 자료와 대조한다. 형식이 틀리면 null. */
export function verify_law_review(raw: unknown, input: LawReviewInput, meta: { model: string; created_at: string }): LawReviewAi | null {
  const parsed = law_review_schema.safeParse(raw);
  if (!parsed.success) return null;
  const r = parsed.data, problems: string[] = [];
  const by_part = new Map(input.excerpts.map(e => [e.part, e]));
  const changes: LawReviewChange[] = r.changes.slice(0, excerpt_max_parts * 2).map(c => {
    const e = by_part.get(c.part);
    const quote_ok = Boolean(e) && has_quote(e!.before, c.before_quote) && has_quote(e!.after, c.after_quote) && Boolean(norm(c.before_quote) || norm(c.after_quote));
    if (!quote_ok) problems.push(`인용 확인 실패: ${e?.name ?? c.part} — 원문 발췌에 없는 글자(아래 원문 발췌로 직접 확인)`);
    return { part: c.part, name: e?.name ?? c.part, before_quote: clip(c.before_quote, 400), after_quote: clip(c.after_quote, 400), meaning_ko: clip(c.meaning_ko, 600), quote_ok };
  });
  const titles = new Map(input.checks.map(c => [c.id, c.title]));
  const seen = new Set<string>();
  const affected: LawReviewAffected[] = [];
  for (const a of r.affected_checks) {
    if (!titles.has(a.id)) { problems.push(`없는 [확인] id 제외: ${clip(a.id, 40)}`); continue; }
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    affected.push({ id: a.id, title: titles.get(a.id)!, reason_ko: clip(a.reason_ko, 600), proposal_ko: clip(a.proposal_ko, 600) });
  }
  let effective_date = r.effective_date && /^\d{4}-\d{2}-\d{2}$/.test(r.effective_date) ? r.effective_date : null;
  let effective_quote = effective_date ? r.effective_quote : null;
  if (effective_date && !(effective_quote && norm(effective_quote) && input.excerpts.some(e => has_quote(e.after, effective_quote!)))) {
    problems.push('시행일 제외: 이후 본문에서 날짜 문장을 찾지 못함');
    effective_date = null; effective_quote = null;
  }
  return {
    model: meta.model, created_at: meta.created_at,
    summary_ko: clip(r.summary_ko, 800), applies: r.applies, applies_reason_ko: clip(r.applies_reason_ko, 600),
    effective_date, effective_quote: effective_quote ? clip(effective_quote, 400) : null,
    changes, affected, other_impact_ko: r.other_impact_ko ? clip(r.other_impact_ko, 600) : null, problems,
  };
}

// ───── 화면 문구 ─────
export const applies_text: Record<LawReviewAi['applies'], string> = { yes: '혜윰 제품 해당', no: '혜윰 제품 해당 없음', unclear: '혜윰 제품 해당 여부 확인 필요' };

/** HOME 알림의 짧은 설명: AI 정리가 있으면 "요약 첫 문장 · 해당 여부 · [확인] n줄 영향", 없으면 자동 확인 문구 그대로. */
export function home_message(message: string, review: LawNoticeReview | null | undefined): string {
  const ai = review?.ai;
  if (!ai) return message;
  const first = /^(.+?[.。!?](?=\s|$))/.exec(ai.summary_ko)?.[1] ?? ai.summary_ko;
  return clip([first, applies_text[ai.applies], ai.affected.length ? `[확인] ${ai.affected.length}줄 영향` : '[확인] 영향 없음', '라벨 탭에서 자세히'].join(' · '), 300);
}

/** DB에서 읽은 review 값이 이 모양인지(손상·예전 값이면 null). */
export function read_notice_review(v: unknown): LawNoticeReview | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Partial<LawNoticeReview>;
  if (!Array.isArray(r.excerpts)) return null;
  const ai = r.ai && typeof r.ai === 'object' && typeof (r.ai as LawReviewAi).summary_ko === 'string' && Array.isArray((r.ai as LawReviewAi).changes) && Array.isArray((r.ai as LawReviewAi).affected) ? r.ai as LawReviewAi : null;
  return { excerpts: r.excerpts.filter(e => e && typeof e.part === 'string' && typeof e.before === 'string' && typeof e.after === 'string') as ChangeExcerpt[], ai, ai_error: typeof r.ai_error === 'string' ? r.ai_error : null };
}
