// 12/8 박진혁(번역·한국어 뜻 2차 개선): 이미 목표 언어(SG 영어·FR 프랑스어)로 쓰인 문구의 "한국어 뜻"만 AI로 확보하는 요청·응답 검증·적용(순수 함수).
// - 번역문 자체는 바꾸지 않는다. 결과는 줄의 back(for_text = 요청한 정확한 문구)에만 붙고, 그 문구가 바뀌면 for_text와 달라져 자동으로 무효가 된다(오래된 뜻 재사용 방지).
// - 요청은 "정확한 전송 내용 해시" 승인을 받은 것만 서버가 보낸다(자동 승인 없음). 이 파일은 외부 호출을 하지 않는다.
// - 응답 검증은 키워드 규칙(한글 포함·숫자 일치·부정 의미·알레르기 분류 일치)이며 의미·법령 검증 완료가 아니다. 어긋나면 불확실로 표시한다.
import { z } from 'zod';
import type { DraftRow, LabelDraft } from './label_generator';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { allergen_groups_in, target_allergen_groups } from './ai_checks.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { has_hangul, row_untranslated, identity_row_keys, number_row_keys, back_ok } from './meaning_display.ts';

export type MeaningItem = { id: string; text: string; lang: 'en' | 'fr' };
export type MeaningRequest = { country: 'fr' | 'sg'; items: MeaningItem[] };
export const meaning_max_items = 12;
// 2026-12-13: AI 번역 줄(주의 문구·원재료 등)도 독립 재번역을 받도록 문구 한도를 600자에서 1200자로 올렸다(FR 주의 문구가 560자 안팎).
export const meaning_max_chars = 1200;
export const meaning_prompt_version = 'meaning-3';   // 2026-12-13 meaning-2: 원문 없이 직역(독립 재번역) · meaning-3: 직역 예시를 A안 표기로
// 역번역을 요청하지 않는 줄: 식별 정보·수치·영양표·제조원(상호는 번역하지 않고 보존).
const skip_keys = [...identity_row_keys, ...number_row_keys, 'nutrition', 'manufacturer'];

export const back_valid = back_ok;
// 2026-12-13: AI 번역 줄의 back_ko는 번역과 같은 호출에서 한국어 원문을 보며 쓴 값이라 원문을 그대로 베끼는 경우가 많다(독립 확인이 아님).
// 그래서 AI 번역 줄도 번역문만 보낸 별도 호출(의미 확인)로 독립 재번역(back)을 받는다. back_ko는 자동 검사의 보조로만 쓴다.
// 한국어 뜻을 새로 받을 줄: 목표 언어로 이미 쓰인(미번역·한국어 아님) 문구이고, 현재 문구에 대응하는 AI 한국어 뜻이 아직 없는 줄.
// 12/8(자동 번역): 제품명·제조국처럼 제품 관리에 등록된 한국어 값이 있는 줄은 그 등록값을 한국어 뜻으로 쓰므로(툴팁에 "제품 관리 등록값" 표시) AI 역번역을 요청하지 않는다.
const registered_meaning_keys = ['product_name', 'origin'];
export function rows_needing_meaning(draft: LabelDraft): DraftRow[] {
  return draft.rows.filter(r => r.text.trim() && !skip_keys.includes(r.key) && !(registered_meaning_keys.includes(r.key) && r.meaning?.trim()) && !has_hangul(r.text) && !row_untranslated(r, draft.country) && !back_valid(r)
    && r.text.length <= meaning_max_chars).slice(0, meaning_max_items);
}
export function build_meaning_request(draft: LabelDraft): MeaningRequest {
  return { country: draft.country, items: rows_needing_meaning(draft).map(r => ({ id: r.key, text: r.text, lang: draft.country === 'fr' ? 'fr' as const : 'en' as const })) };
}
export const meaning_request_has_work = (req: MeaningRequest): boolean => req.items.length > 0;
export const meaning_request_text = (req: MeaningRequest): string => req.items.map(i => i.text).join('\n');

// 서버: 브라우저가 보낸 본문을 요청으로 정리한다(제품 코드는 서버가 따로 읽어 승인 대조). 길이·개수·형식 제한.
export function prepare_meaning_request(body: unknown): { ok: true; code: string; req: MeaningRequest } | { ok: false; status: 'bad_request' | 'too_large'; message: string } {
  const { code, country, items } = (body ?? {}) as { code?: unknown; country?: unknown; items?: unknown };
  if (typeof code !== 'string' || !code.trim() || code.length > 100 || (country !== 'fr' && country !== 'sg') || !Array.isArray(items)) return { ok: false, status: 'bad_request', message: '제품 코드·수출국·문구 목록 필요' };
  if (!items.length) return { ok: false, status: 'bad_request', message: '한국어 뜻 확인 대상 문구 없음' };
  if (items.length > meaning_max_items) return { ok: false, status: 'too_large', message: '1회 확인 가능 문구 수 초과' };
  const seen = new Set<string>(), out: MeaningItem[] = [];
  for (const x of items) {
    const { id, text } = (x ?? {}) as { id?: unknown; text?: unknown };
    if (typeof id !== 'string' || !id || seen.has(id) || skip_keys.includes(id) || typeof text !== 'string' || !text.trim()) return { ok: false, status: 'bad_request', message: '문구 형식 오류' };
    if (text.length > meaning_max_chars) return { ok: false, status: 'too_large', message: '문구 길이 초과' };
    if (has_hangul(text)) return { ok: false, status: 'bad_request', message: '한국어가 섞인 문구는 한국어 뜻 확인 대상 아님' };
    seen.add(id); out.push({ id, text: text.normalize('NFC').trim(), lang: country === 'fr' ? 'fr' : 'en' });
  }
  return { ok: true, code: code.trim(), req: { country, items: out } };
}

// ───── 응답 ─────
export const meaning_response_schema = z.object({ items: z.array(z.object({ id: z.string(), ko: z.string(), uncertain: z.boolean(), note: z.string() })) });
export type MeaningResult = { id: string; ko: string; uncertain: boolean; note: string };
const nums = (s: string) => (s.match(/\d+(?:[.,]\d+)?/g) ?? []).map(x => Number(x.replace(',', '.'))).sort((a, b) => a - b);
const neg_foreign = /\b(?:not|no|never|without|avoid|do not|don't|ne|pas|jamais|sans|interdit)\b|n't/i;
const neg_ko = /않|없|말|금지|마십시오|하지|불가|피하|제외/;
// 형식·id 일치가 깨지면 throw(응답 전체를 쓰지 않음). 내용 검사에서 걸리면 uncertain=true + 사유(적용은 되지만 확인 필요로 표시).
export function validate_meaning_response(req: MeaningRequest, raw: unknown): MeaningResult[] {
  const parsed = meaning_response_schema.safeParse(raw);
  if (!parsed.success) throw new Error('AI 응답 형식 오류');
  const got = new Map<string, MeaningResult>();
  for (const it of parsed.data.items) { if (got.has(it.id)) throw new Error('중복 id'); got.set(it.id, { ...it, ko: it.ko.normalize('NFC').trim() }); }
  if (got.size !== req.items.length || req.items.some(i => !got.has(i.id))) throw new Error('요청과 응답 id 불일치');
  return req.items.map(item => {
    const r = got.get(item.id)!, notes: string[] = r.note ? [r.note] : [];
    let uncertain = r.uncertain;
    if (!r.ko || !has_hangul(r.ko)) { uncertain = true; notes.push('한국어 뜻이 비었거나 한국어가 아님'); }
    if (JSON.stringify(nums(item.text)) !== JSON.stringify(nums(r.ko))) { uncertain = true; notes.push('숫자가 원문과 다름'); }
    if (neg_foreign.test(item.text) && !neg_ko.test(r.ko)) { uncertain = true; notes.push('부정·금지 의미가 한국어 뜻에 보이지 않음'); }
    const a = [...new Set(target_allergen_groups(item.text))].sort().join(','), b = [...new Set(allergen_groups_in(r.ko))].sort().join(',');
    if (a !== b) { uncertain = true; notes.push('알레르기 분류가 원문과 다름'); }
    return { id: item.id, ko: r.ko, uncertain, note: notes.join(' · ') };
  });
}

// ───── 줄에 적용 ─────
// 적용 조건: 요청한 정확한 문구가 지금 줄 문구와 같고, 이미 현재 문구에 대응하는 AI 뜻이 없을 때만. 번역문·상태·사유·등록 뜻은 건드리지 않는다.
export function apply_meaning_results(draft: LabelDraft, req: MeaningRequest, results: MeaningResult[], model: string): { draft: LabelDraft; applied: string[]; skipped: { id: string; reason: string }[] } {
  const applied: string[] = [], skipped: { id: string; reason: string }[] = [];
  const rows = draft.rows.map(row => {
    const item = req.items.find(i => i.id === row.key), res = results.find(r => r.id === row.key);
    if (!item || !res) return row;
    if (draft.country !== req.country) { skipped.push({ id: row.key, reason: 'country' }); return row; }
    if (row.text !== item.text) { skipped.push({ id: row.key, reason: 'text_changed' }); return row; }          // 요청 뒤 문구가 바뀜 → 오래된 응답
    if (back_valid(row)) { skipped.push({ id: row.key, reason: 'already' }); return row; }
    applied.push(row.key);
    return { ...row, back: { for_text: row.text, ko: res.ko, model, uncertain: res.uncertain, note: res.note } };
  });
  return applied.length ? { draft: { ...draft, rows }, applied, skipped } : { draft, applied, skipped };
}

// 12/8(자동 번역): 자동으로 받은 한국어 뜻은 초안(drafts)·원본·미저장 상태를 건드리지 않고 별도 저장소에 두었다가 표시할 때 줄에 붙인다.
// 문구가 정확히 같은 줄에만 붙고(for_text), 이미 현재 문구에 대응하는 뜻(AI 번역의 역번역·back)이 있으면 덮지 않는다. 저장하면 붙은 뜻도 함께 저장된다.
export function merge_back(draft: LabelDraft, store: Record<string, NonNullable<DraftRow['back']>> | undefined): LabelDraft {
  if (!store) return draft;
  let changed = false;
  const rows = draft.rows.map(r => {
    const b = store[r.key];
    if (!b || skip_keys.includes(r.key) || b.for_text !== r.text || back_valid(r)) return r;
    changed = true;
    return { ...r, back: b };
  });
  return changed ? { ...draft, rows } : draft;
}
