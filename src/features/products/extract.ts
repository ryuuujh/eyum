// 메일 · 사양서 글을 AI가 읽어 칸 값 뽑기 (Claude)
// 순서: ① 코드로 주소 · 연락처 · 단가는 [주소1]처럼 가리고 배합비는 지우기 → ② 칸 목록(이름만, ID 없이)과 함께 AI에 보내기
//       → ③ 돌아온 값의 가린 표시를 서버에서 원래 값으로 되돌려 미리보기로 → 사람이 고른 것만 저장 (상태는 "확인 필요")
// AI: OpenAI (팀 결정 11/26). 환경 설정에 OPENAI_API_KEY · OPENAI_MODEL. AI를 바꾸면 callModel()만 고친다.
import 'server-only';
import OpenAI from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';
import { extractText, getDocumentProxy } from 'unpdf';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { check_masks, find_leftovers, restore_masks, sanitize, sanitize_table } from '@/lib/sanitize';
import type { ProductDetail } from './data';
import type { Change } from './change';
import { build_detail_view } from './view';
import { COMPONENT_FIELDS } from './fields';
import { NUTRIENT_KEYS, type Nutrition } from './types';
import { NEW_COMP_PREFIX } from './apply_changes';
import { finished_product_names, has_unmapped_sample_numbers, is_product_name_column, is_sample_name_column, orphan_row_marker, packaging_subject_product, product_names_in, split_by_product, split_nutrition_samples } from './product_split';
import { import_value_issue } from './import_validation';
import { demo_read } from './demo_reader';
import { nutrition_basis_units } from './form';

/** 영양성분 숫자 칸 이름 (100g · 100mL당) */
export const NUTRIENT_LABEL: Record<keyof Nutrition, string> = {
  kcal: '열량(kcal)', sodium_mg: '나트륨(mg)', carb_g: '탄수화물(g)', sugar_g: '당류(g)', fat_g: '지방(g)', sat_fat_g: '포화지방(g)',
  trans_fat_g: '트랜스지방(g)', cholesterol_mg: '콜레스테롤(mg)', protein_g: '단백질(g)', fiber_g: '식이섬유(g)',
};
/** 자료에 처음 나온 구성품에 적을 수 있는 칸 (12/1). 구성품 제조원처럼 AI에 안 보내는 칸은 뺀다 */
export const NEW_COMP_FIELDS: Record<string, string> = {
  amount: '구성품 양 (한 개 양 × 개수, 예: 100 g × 2)',
  ...Object.fromEntries(COMPONENT_FIELDS.filter((d) => !d.hide_from_ai).map((d) => [d.key, d.label])),
  ...Object.fromEntries(NUTRIENT_KEYS.map((k) => [`nutrition.${k}`, `100g당 ${NUTRIENT_LABEL[k]}`])),
};
const NEW_COMP_KEYS = Object.keys(NEW_COMP_FIELDS) as [string, ...string[]];

const Result = z.object({
  mentioned_products: z.array(z.string()).describe('자료에 나오는 제품 이름들'),
  fields: z.array(z.object({
    id: z.string().describe('칸 번호 (예: f3)'),
    value: z.string(),
    evidence: z.string().describe('값을 찾은 자료 속 문장 그대로, 40자 이내'),
  })),
  // 칸 목록에 없는 구성품이 자료에 나오면 여기에 (12/1)
  new_components: z.array(z.object({
    name: z.string().describe('구성품 이름 (예: 쌀떡 A)'),
    fields: z.array(z.object({ key: z.enum(NEW_COMP_KEYS), value: z.string(), evidence: z.string() })),
  })),
});
export type ExtractResult = z.infer<typeof Result>;

const SYSTEM = `너는 식품 수출 서류 담당자를 돕는다. 제조사 등에서 받은 메일 · 사양서 글에서 제품 정보 칸에 들어갈 값을 찾아 준다.
규칙:
- 자료에 분명히 적힌 값만 적는다. 추측하거나 계산하지 않는다. 없으면 그 칸은 빼고 보낸다.
- [주소1] [전화2] [금액1] 같은 번호 붙은 표시는 일부러 가린 값이다. 어떤 칸의 값이 그 자리에 있으면 표시를 그대로 값으로 적는다 (예: 단가 칸 값 "[금액1]"). 가린 값을 짐작하거나 바꾸지 않는다.
- [주소] [배합비 제거됨]처럼 번호 없는 표시는 지운 자리다. 그 자리의 값은 적지 않는다.
- 구성품이 여러 개면 칸의 구성품 이름을 보고 맞는 구성품의 값만 넣는다.
- 원재료는 많이 든 순서대로 한 줄에 하나씩 적고, 원산지는 괄호에 넣는다. 하위 원료는 줄 앞에 "  - "를 붙인다. 함량(%)은 자료에 라벨 표기로 적혀 있을 때만 남긴다.
- 숫자 칸은 단위까지 적는다 (예: 7 g, 24개).
- 영양성분 숫자는 자료에 100g(또는 100mL)당으로 적힌 값만 적는다. 1회 제공량 기준 값만 있으면 적지 않는다.
- 칸 목록에 없는 구성품(자료에 처음 나온 구성품)은 new_components에 이름과 함께 적는다. 칸 목록에 이미 있는 구성품이면 fields에 적는다.
- 제품 하나가 여러 구성품으로 되어 있으면(예: 떡 100 g × 2, 소스 25 g) 구성품마다 양을 "100 g × 2"처럼 적는다.`;

export type Catalog = { id: string; key: string; scope: string; label: string; current: string | null; internal?: boolean; hidden?: boolean }[];

export function catalog_for(d: ProductDetail): Catalog {
  // 단가 같은 내부 칸도 묻되, 지금 값은 AI에 보여 주지 않는다. AI는 가린 표시([금액1])만 적을 수 있다
  const items = build_detail_view(d).info.flatMap((s) => s.items);
  const list: Omit<Catalog[number], 'id'>[] = items.map((t) => ({ key: t.key, scope: t.scope, label: t.def.label, current: t.value, internal: t.def.internal, hidden: t.def.hide_from_ai }));
  // 12/1: 제품명 · 구성품 양 · 영양성분 숫자도 묻는다 (새 등록을 자료 올리기부터 시작할 수 있게)
  const pname = d.product.name_ko && d.product.name_ko !== '새 제품' ? d.product.name_ko : null;
  list.unshift({ key: `product:${d.product.id}:name_ko`, scope: pname ?? '제품', label: '제품명 (한글)', current: pname });
  for (const pc of d.components) {
    const c = pc.component;
    list.push({ key: `component:${c.id}:amount`, scope: c.name, label: NEW_COMP_FIELDS.amount, current: pc.amount ? `${pc.amount} ${pc.unit} × ${pc.quantity ?? 1}` : null });
    for (const k of NUTRIENT_KEYS) {
      const v = pc.nutrition?.[k];
      list.push({ key: `component:${c.id}:nutrition.${k}`, scope: c.name, label: `${c.nutrition_basis === '100mL' ? '100mL' : '100g'}당 ${NUTRIENT_LABEL[k]}`, current: v == null ? null : String(v) });
    }
  }
  return list.map((x, i) => ({ id: `f${i + 1}`, ...x }));
}

/** 표의 행 → "열 제목: 값 | …" 줄. 제품명 열이 있는데 값이 빈 행은 어느 제품 것인지 알 수 없어 표식만 남긴다 (엑셀 · CSV 공통, 12/4 리뷰) */
function table_lines(head: string[], rows: Record<string, unknown>[]): string[] {
  const name_columns = head.filter(is_product_name_column);
  return rows.flatMap((r) => {
    const entries = Object.entries(r).filter(([k, v]) => String(v ?? '').trim() || is_sample_name_column(k));
    if (!entries.some(([, v]) => String(v ?? '').trim())) return [];
    if (name_columns.length && !name_columns.some((key) => String(r[key] ?? '').trim())) return [orphan_row_marker];
    return [entries.map(([k, v]) => `${k}: ${v}`).join(' | ')];
  });
}

/** 올린 파일 → 글. 표는 막힌 열(배합 · 단가 · 주소 등)을 먼저 뺀다 */
export async function file_to_text(name: string, buf: ArrayBuffer): Promise<{ text: string; dropped: string[] }> {
  if (/\.xlsx$/i.test(name)) {
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf);
    const parts: string[] = []; const dropped: string[] = [];
    wb.eachSheet((ws) => {
      const rows: Record<string, unknown>[] = []; let head: string[] = [];
      ws.eachRow((row, n) => {
        const vals = (row.values as unknown[]).slice(1).map((v) => (v == null ? '' : typeof v === 'object' && v && 'richText' in v ? (v as { richText: { text: string }[] }).richText.map((t) => t.text).join('') : String(v)));
        if (n === 1) head = vals.map((v, i) => v || `열${i + 1}`);
        else rows.push(Object.fromEntries(head.map((h, i) => [h, vals[i] ?? ''])));
      });
      const t = sanitize_table(rows); dropped.push(...t.droppedColumns);
      const table_rows = table_lines(head, t.rows);
      parts.push(`# ${ws.name}\n${table_rows.join('\n')}`);
    });
    return { text: parts.join('\n\n'), dropped };
  }
  if (/\.pdf$/i.test(name)) {
    // 글자가 들어 있는 PDF만 코드로 글을 뽑아 지운 뒤 보낸다. PDF 파일 자체는 AI로 보내지 않음
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const { text, totalPages } = await extractText(pdf, { mergePages: true });
    if (text.replace(/\s/g, '').length < 20 * totalPages) throw new ScannedPdfError();
    return { text, dropped: [] };
  }
  const raw = new TextDecoder('utf-8').decode(buf);
  if (/\.csv$/i.test(name)) {
    // 첫 행=열 제목, 나머지 행=제품·구성품 한 줄. 엑셀 표와 같게 막힌 열을 먼저 빼고 "열 제목: 값 | …" 줄로 바꾼다 (12/2)
    const grid = parse_csv(raw.replace(/^\uFEFF/, ''));
    const head = (grid[0] ?? []).map((v, i) =>
      /^product[ _-]*name$/i.test(v.trim()) ? 'Product Name' : v.trim() || `열${i + 1}`);
    const rows = grid.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
    const t = sanitize_table(rows);
    return { text: table_lines(head, t.rows).join('\n'), dropped: t.droppedColumns };
  }
  return { text: /\.eml$/i.test(name) ? eml_to_text(raw) : raw, dropped: [] };
}

function parse_csv(src: string): string[][] {
  const out: string[][] = []; let row: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) { if (ch === '"' && src[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && src[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some((v) => v.trim())) out.push(row); row = []; }
    else cur += ch;
  }
  row.push(cur); if (row.some((v) => v.trim())) out.push(row);
  return out;
}

/** 메일 파일(.eml): 보낸 사람 · 제목 · 날짜와 본문만 남긴다. =?UTF-8?B?…?= 처럼 인코딩된 머리글은 풀어 준다 (12/1) */
const html_to_text = (h: string) => h.replace(/<(style|script)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\n\s*\n+/g, '\n').trim();

/** 본문을 전송 인코딩(base64 · quoted-printable)대로 풀고, 여러 부분이면 글(text/plain) 부분만 쓴다. 글 부분이 없으면 그 이유를 글로 남긴다 */
function eml_body(head: string, body: string): string {
  const field = (h: string, k: string) => h.match(new RegExp(`^${k}:\\s*(.*)$`, 'im'))?.[1] ?? '';
  const dec = (h: string, b: string) => {
    const enc = field(h, 'Content-Transfer-Encoding').trim().toLowerCase();
    const cs = field(h, 'Content-Type').match(/charset="?([\w-]+)/i)?.[1] ?? 'utf-8';
    let bytes: Buffer;
    if (enc === 'base64') bytes = Buffer.from(b.replace(/\s+/g, ''), 'base64');
    else if (enc === 'quoted-printable') bytes = Buffer.from(b.replace(/=\r?\n/g, '').replace(/=([0-9a-f]{2})/gi, (_m, x: string) => String.fromCharCode(parseInt(x, 16))), 'latin1');
    else return b;
    try { return new TextDecoder(cs).decode(bytes); } catch { return bytes.toString('utf8'); }
  };
  const ct = field(head, 'Content-Type');
  const bd = ct.match(/boundary="?([^";\s]+)/i)?.[1];
  if (/multipart/i.test(ct) && bd) {
    // 부분을 안쪽까지 훑어 글(text/plain)을 먼저, 없으면 HTML에서 태그를 뗀 글을 쓴다. 첨부(attachment)는 건너뛴다
    let html = '';
    for (const part of body.split('--' + bd)) {
      const at = part.search(/\r?\n\r?\n/); if (at < 0) continue;
      const ph = part.slice(0, at).replace(/\r?\n[ \t]+/g, ' ');
      if (/Content-Disposition:\s*attachment/i.test(ph)) continue;
      const inner = eml_body(ph, part.slice(at).trim());
      if (/Content-Type:\s*multipart/i.test(ph)) { if (inner && !inner.startsWith('(이 메일에는')) return inner; continue; }
      if (/Content-Type:\s*text\/html/i.test(ph)) { html ||= inner; continue; }
      if (/Content-Type:\s*text\/plain/i.test(ph) || !/Content-Type:/i.test(ph)) return inner;
    }
    if (html) return html_to_text(html);
    return '(이 메일에는 글 본문 없음. 첨부 파일은 따로 업로드)';
  }
  if (/Content-Type:\s*text\/html/i.test(head)) return html_to_text(eml_body(head.replace(/text\/html/i, 'text/plain'), body));
  return dec(head, body);
}

function eml_to_text(raw: string): string {
  const decode = (v: string) => v.replace(/=\?utf-8\?([bq])\?([^?]*)\?=/gi, (_, enc: string, data: string) => {
    try {
      if (enc.toLowerCase() === 'b') return Buffer.from(data, 'base64').toString('utf8');
      return Buffer.from(data.replace(/_/g, ' ').replace(/=([0-9a-f]{2})/gi, (_m, h: string) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8');
    } catch { return data; }
  });
  const at = raw.search(/\r?\n\r?\n/);
  if (at < 0) return raw;
  const head = raw.slice(0, at).replace(/\r?\n[ \t]+/g, ' ');
  const body = eml_body(head, raw.slice(at).trim());
  const pick = (h: string) => head.match(new RegExp(`^${h}:\\s*(.*)$`, 'im'))?.[1];
  const lines = [['보낸 사람', pick('From')], ['제목', pick('Subject')], ['날짜', pick('Date')]].filter(([, v]) => v).map(([k, v]) => `${k}: ${decode(v!)}`);
  return [...lines, '', body].join('\n');
}

/** 스캔본(사진으로 된 PDF)은 글자를 뽑을 수 없어 주소를 지울 수 없음 → 받지 않음 */
export class ScannedPdfError extends Error {
  constructor() { super('이 PDF는 사진(스캔본)이라 글자를 읽을 수 없음. 주소를 지울 수 없어 AI로 보내지 않음. 필요한 부분을 글로 복사해 붙여 넣기'); }
}

/** 자료 속 제품명이 이 제품인지: 같거나, 이름 뒤에 규격(160g)·괄호만 더 붙은 경우만. '매운맛'처럼 말이 더 붙으면 다른 제품 (12/2 리뷰: 테스트 떡볶이 매운맛 350g이 테스트 떡볶이에 들어감) */
export function same_product_name(found: string, mine: string): boolean {
  const n = found.replace(/\s+/g, ''), m = mine.replace(/\s+/g, '');
  if (!m) return false;
  if (n === m) return true;
  // 이름 앞에는 아무것도 못 붙고, 뒤에는 '160g' · '(160g)' · '160g×2'처럼 숫자+단위 규격만 허용한다.
  // '컵떡볶이2' · '1kg컵떡볶이' · 'cup topokki l'처럼 숫자만 · 단위 글자만 · 앞에 붙는 말은 다른 제품 (12/4 리뷰)
  if (!n.startsWith(m)) return false;
  const spec = '\\d+(?:[.,]\\d+)?(?:kg|g|ml|l)(?:[x×*]\\d+)?';
  return new RegExp(`^(?:${spec}|\\(${spec}\\)|\\[${spec}\\])*$`, 'i').test(n.slice(m.length));
}

async function call_model(text: string, catalog: Catalog, product_name: string): Promise<ExtractResult> {
  const client = new OpenAI();
  const list = catalog.map((c) => `${c.id} | ${c.scope} | ${c.label}${c.internal ? ' | 가린 표시로만 적기' : c.current && !c.hidden ? ` | 지금 값: ${c.current}` : ''}`).join('\n');
  const res = await client.responses.parse({
    model: process.env.OPENAI_MODEL!,
    instructions: SYSTEM,
    input: `제품: ${product_name}\n\n칸 목록 (번호 | 구성품 | 항목):\n${list}\n\n<자료>\n${text}\n</자료>`,
    text: { format: zodTextFormat(Result, 'product_fields') },
    store: false,                       // 보낸 자료를 OpenAI 쪽에 저장하지 않음
  });
  if (!res.output_parsed) throw new Error('AI 답 읽기 실패. 다시 시도');
  return res.output_parsed;
}

/** AI 답 → 미리보기용 변경 목록. 가린 표시는 여기서 원래 값으로 되돌린다. */
export function to_changes(r: ExtractResult, catalog: Catalog, masks: Record<string, string> = {}, material?: string, filename = ''): Change[] {
  const by_id = new Map(catalog.map((c) => [c.id, c]));
  const out: Change[] = [];
  // 새 출처 적용 시 기존 영양표를 비우므로, 새 자료에서 다시 읽은 동일 수치도 선택 목록에 남긴다.
  const keep_same_value = (key: string) => key.endsWith(':amount')
    || (material !== undefined && /^component:[^:]+:nutrition\./.test(key));
  for (const f of r.fields) {
    const c = by_id.get(f.id.trim());
    if (!c) continue;
    const val = restore_masks(f.value.trim(), masks);
    const v = val.text.trim();
    // 내부 칸은 가린 표시에서 되돌린 값만 받는다 (AI가 내부 값을 지어내지 못하게)
    if (c.internal && !val.restored.length) continue;
    const token = /^\[금액\d{1,3}\]$/.test(f.value.trim()) ? f.value.trim() : '';
    const amount = token && c.key.endsWith(':unit_price') ? masks[token]?.trim() : undefined;
    const original_price = amount && /^\s*(?:USD|EUR|KRW|SGD|US\$|[$€₩])?\s*\d[\d,.]*\s*(?:USD|EUR|KRW|SGD|원|달러|유로)?\s*$/i.test(amount)
      ? amount : undefined;
    if (!v || (v === c.current && !keep_same_value(c.key) && !original_price) || out.some((x) => x.key === c.key)) continue;
    // 단가만 확인 화면에서 실제 자료 값과 비교할 수 있도록 원본 금액 토큰의 값만 남긴다.
    const ev = original_price ? `자료 원문 단가: ${original_price}` : f.evidence;
    out.push({ key: c.key, scope: c.scope, label: c.label, current: c.current, value: v, answer: '', evidence: ev.slice(0, 80), restored: val.restored.length > 0 || undefined });
  }
  // 자료에 처음 나온 구성품: 이름이 같은 구성품이 이미 있으면 그 칸으로, 없으면 'new~이름' 칸으로 (저장 전에 화면에서 구성품이 생긴다)
  const norm = (x: string) => x.replace(/\s+/g, '').toLowerCase();
  for (const nc of r.new_components ?? []) {
    const name = nc.name.trim().slice(0, 60);
    if (!name) continue;
    const known = catalog.find((c) => c.key.startsWith('component:') && norm(c.scope) === norm(name));
    for (const f of nc.fields) {
      if (!(f.key in NEW_COMP_FIELDS)) continue;
      const v = restore_masks(f.value.trim(), masks).text.trim();
      if (!v) continue;
      const hit = known && catalog.find((c) => c.key === `component:${known.key.split(':')[1]}:${f.key}`);
      if (hit && hit.hidden) continue;
      const key = hit ? hit.key : `component:${NEW_COMP_PREFIX}${name}:${f.key}`;
      if (out.some((x) => x.key === key) || (hit && v === hit.current && !keep_same_value(key))) continue;
      out.push({ key, scope: hit ? hit.scope : known ? known.scope : `${name} (새 구성품)`, label: hit ? hit.label : NEW_COMP_FIELDS[f.key], current: hit?.current ?? null, value: v, answer: '', evidence: f.evidence.slice(0, 80) });
    }
  }
  if (material !== undefined) {
    const bases = [...nutrition_basis_units(material)];
    if (bases.length === 1) {
      for (const change of out.filter((item) => /^component:[^:]+:nutrition\./.test(item.key))) {
        const key = change.key.replace(/:nutrition\..+$/, ':nutrition_source');
        if (out.some((item) => item.key === key)) continue;
        out.push({
          key, scope: change.scope, label: '영양성분 자료', current: catalog.find((item) => item.key === key)?.current ?? null,
          value: `${filename || '올린 영양성분 자료'} (100${bases[0]}당)`, answer: '', evidence: `자료 원문 기준: 100${bases[0]}당`,
        });
      }
    }
    return out.map((change) => /^component:[^:]+:nutrition(?:\.|_source$)/.test(change.key)
      ? { ...change, material_nutrition_bases: bases } : change);
  }
  return out;
}

/** AI 요청에 같이 붙는 기존 값(지금 값 · 구성품 이름 · 제품명)도 올린 글과 같은 규칙으로 가린다. 주소 · 연락처 · 금액이 남으면 그 값은 보내지 않는다 (12/2 리뷰: 영양자료 출처에 적힌 연락처) */
export function safe_for_ai(v: string | null): string | null {
  if (!v) return v;
  const m = sanitize(v).text;
  return find_leftovers(m, { allowPercent: true }).length || m !== v.trim() && /\[[^\]]*\d?\]/.test(m) ? '(값 있음 · 가림)' : m;
}

export async function extract_from_text(raw: string, d: ProductDetail, dropped: string[] = [], masks_in: unknown = {}, filename = '') {
  const orphan_rows = raw.split(/\r?\n/).filter((line) => line.trim() === orphan_row_marker);
  const orphan_warning = '엑셀에서 제품명이 비어 있는 행은 제품 확인 불가로 제외.';
  if (orphan_rows.length) raw = raw.split(/\r?\n/).filter((line) => line.trim() !== orphan_row_marker).join('\n');
  const csv = /\.csv$/i.test(filename);
  const product_rows = split_by_product(raw, csv);
  if (product_rows.length > 1 || (!csv && product_rows.length)) {
    const matching = product_rows.filter(({ product, aliases = [] }) => [product, ...aliases].some((candidate) =>
      [d.product.name_ko, d.product.name_en].some((name) => name && same_product_name(candidate.toLowerCase(), name.toLowerCase()))));
    if (matching.length !== 1) {
      const warning = '현재 제품의 행을 하나로 확인 불가. 해당 제품의 행만 선택해 다시 읽기';
      return { changes: [], warnings: [warning], removed: [], excluded_reason: warning, other_products: [] };
    }
    raw = matching[0].text;
  }
  const recorded_names = [d.product.name_ko, d.product.name_en].filter((name): name is string => !!name && name !== '새 제품');
  // 시료명이 있는 성적서의 '제품명:'은 시료가 아니라 완제품 이름이다 (12/4 리뷰: 제품명이 다른 수출과자여도 구성품 이름이 같으면 영양값이 선택됨)
  const has_sample = /^[ \t]*(?:시료[ \t]*명|검체[ \t]*명)/m.test(raw);
  const heading_names = has_sample ? product_names_in(raw).filter((entry) => entry.korean).map((entry) => entry.name)
    .filter((name) => !d.components.some((c) => same_product_name(name, c.component.name))) : [];
  const finished_names = [...finished_product_names(raw), ...heading_names];
  if (recorded_names.length && finished_names.some((name) => !recorded_names.some((current) => same_product_name(name.toLowerCase(), current.toLowerCase())))) {
    const warning = '성적서의 완제품명이 현재 제품과 다름. 시료명이 같아도 영양값 적용 불가.';
    return { changes: [], warnings: [warning], removed: [], excluded_reason: warning, other_products: [] };
  }
  if (has_unmapped_sample_numbers(raw)) {
    const warning = '여러 시료 번호를 구성품과 연결 불가. 시료별 이름 · 결과를 함께 적어 다시 읽기';
    return { changes: [], warnings: [warning], removed: [], excluded_reason: warning, other_products: [] };
  }
  const samples = split_nutrition_samples(raw);
  if (!samples.length) {
    const result = await extract_single_material(raw, d, dropped, masks_in, filename);
    return orphan_rows.length ? { ...result, warnings: [orphan_warning, ...result.warnings],
      excluded_reason: ('excluded_reason' in result ? result.excluded_reason : undefined)
        ?? (result.changes.length ? undefined : orphan_warning) } : result;
  }

  const results: Awaited<ReturnType<typeof extract_single_material>>[] = [];
  let unresolved = 0;
  for (const { sample, text } of samples) {
    const matches = d.components.filter(({ component }) => same_product_name(sample, component.name));
    if (matches.length !== 1 || samples.filter((item) => same_product_name(item.sample, matches[0].component.name)).length !== 1) {
      unresolved++;
      continue;
    }
    const [part] = matches;
    const result = await extract_single_material(text, { ...d, components: [part] }, dropped, masks_in, filename, part.component.id);
    results.push(result);
  }
  const warnings = results.flatMap((result) => result.warnings);
  if (orphan_rows.length) warnings.unshift(orphan_warning);
  if (unresolved) warnings.push(`등록 구성품과 하나로 연결할 수 없는 시료 ${unresolved}개는 자동 적용하지 않음. 시료명과 성적서 값 확인 필요`);
  return {
    changes: results.flatMap((result) => result.changes),
    warnings: [...new Set(warnings)],
    removed: [...new Set(results.flatMap((result) => result.removed))],
    other_products: [],
  };
}

async function extract_single_material(raw: string, d: ProductDetail, dropped: string[], masks_in: unknown, filename: string, sample_id?: string) {
  const masks = check_masks(masks_in);
  const s = sanitize(raw);
  const removed = Object.entries(s.removed).map(([k, n]) => `${k} ${n}곳`);
  if (dropped.length) removed.push(`표의 열 ${dropped.join(', ')}`);
  const warnings: string[] = [];
  if (!s.text.trim()) return { changes: [] as Change[], warnings: ['읽을 글 없음'], removed };
  // 지우지 못한 흔적(해외 주소 · 통화 없는 단가 등)이 있으면 AI를 부르지 않는다. 라벨 표기 함량(%)은 공개 정보라 허용
  const left = find_leftovers(s.text, { allowPercent: true });
  if (left.length) return { changes: [] as Change[], warnings: [`지우지 못한 민감정보가 있어 AI로 보내지 않음: ${[...new Set(left.map((l) => `${l.name} "${l.sample}"`))].join(', ')}. 글에서 지운 뒤 다시 전송`], removed };
  const current = d.product.name_ko;
  const known = Boolean(current && current !== '새 제품');
  const title = filename.replace(/^\d+[_ -]+/, '').replace(/\.[^.]+$/, '');
  const flavor = (value: string) => value.match(/매운\s*맛|치즈\s*맛|순한\s*맛|오리지널/g)?.map((x) => x.replace(/\s/g, '')) ?? [];
  const expected = flavor(current);
  const title_flavors = flavor(title);
  const reject = (reason: string) => ({ changes: [] as Change[], warnings: [reason], removed, other_products: [] as string[], excluded_reason: reason });
  const subject_product = packaging_subject_product(s.text);
  if (known && subject_product && !same_product_name(subject_product, current)) {
    return reject(`메일 제목의 제품(${subject_product})이 현재 제품(${current})과 달라 값 적용 불가.`);
  }
  if (known && expected.length && title_flavors.length && !title_flavors.some((x) => expected.includes(x))) {
    return reject(`파일 이름의 맛이 현재 제품(${current})과 달라 값 적용 불가.`);
  }
  const names = [...s.text.matchAll(/^[ \t]*(적용[ \t]*제품(?:명)?|완제품명|제품명|품목명|시료명)(?:[ \t]*[:：][ \t]*|[ \t]+)([^\r\n|]+)/gm)];
  const product_names = product_names_in(s.text);
  const english_name = product_names.find((entry) => !entry.korean)?.name;
  const matching_english_name = Boolean(english_name && d.product.name_en
    && same_product_name(english_name.toLowerCase(), d.product.name_en.toLowerCase()));
  if (known && english_name && d.product.name_en && !matching_english_name && !names.length) {
    return reject(`자료의 영문 제품명(${english_name})이 현재 제품의 영문명(${d.product.name_en})과 달라 제외.`);
  }
  const matches_component = (name: string) => d.components.some((c) =>
    same_product_name(name.trim().replace(/\s*\((?:떡볶이떡|떡류)\)$/, ''), c.component.name));
  if (known) {
    const matches = (name: string) => same_product_name(name.trim(), current) || matches_component(name);
    const explicit = names.filter((m) => /적용|완제품/.test(m[1]));
    if (explicit.length && explicit.some((m) => !same_product_name(m[2].trim(), current))) {
      return reject(`본문의 적용 제품이 현재 제품(${current})과 달라 값 적용 불가.`);
    }
    if (names.length && !names.some((m) => matches(m[2]))) {
      return reject(`자료에 적힌 이름(${[...new Set(names.map((m) => m[2].trim()))].join(' · ')})이 현재 제품(${current}) 또는 등록 구성품과 일치하지 않아 제외. 다른 제품 자료는 해당 제품에서 업로드`);
    }
  }
  const catalog = catalog_for(d);
  let r: ExtractResult;
  // 12/1 (채채 결정 '둘 다'): AI 키가 없으면 시연용 코드 읽기로 읽는다. '항목 이름 + 값' 형식만 읽어서 AI보다 놓치는 값이 많다
  if (!process.env.OPENAI_API_KEY || !process.env.OPENAI_MODEL) {
    r = demo_read(s.text, catalog, d.product.name_ko);
    warnings.push('AI 키 없음: 시연용 코드 읽기. "항목 이름 + 값" 형식만 읽어 실제 AI보다 누락 가능.');
  } else try { r = await call_model(s.text, catalog.map((c) => ({ ...c, scope: safe_for_ai(c.scope) ?? '', current: safe_for_ai(c.current) })), safe_for_ai(d.product.name_ko) ?? ''); }
  catch (e) {
    const msg = e instanceof OpenAI.AuthenticationError ? 'AI 키 불일치. 환경 설정의 OPENAI_API_KEY 확인 필요'
      : e instanceof OpenAI.RateLimitError ? 'AI 사용량 한도 도달. 잠시 후 다시 시도'
      : e instanceof OpenAI.APIConnectionError ? 'AI 연결 실패. 잠시 후 다시 시도'
      : e instanceof Error && e.message.startsWith('AI 답') ? e.message : 'AI 읽기 실패. 다시 시도';
    return { changes: [] as Change[], warnings: [msg], removed };
  }
  // 새 등록(제품명이 아직 없음)이면 자료 속 첫 제품을 이 제품으로 보고, 두 번째부터 다른 제품으로 본다
  const fresh = !d.product.name_ko || d.product.name_ko === '새 제품';
  const korean_heading = product_names.find((entry) => entry.korean)?.name;
  const declared_parts = s.text.split(/\r?\n/).flatMap((line) => {
    const match = line.trim().match(/^(.+?)[ \t]+\d+(?:\.\d+)?[ \t]*(?:mL|g)[ \t]+\d+$/i);
    return match ? [match[1]] : [];
  });
  const others = (subject_product ? [subject_product] : r.mentioned_products).filter((n, i) => n && !(fresh && i === 0)
    && !same_product_name(n, d.product.name_ko) && !matches_component(n)
    && !(matching_english_name && same_product_name(n.toLowerCase(), d.product.name_en!.toLowerCase()))
    && !(korean_heading && (fresh || same_product_name(korean_heading, current)) && english_name
      && same_product_name(n.toLowerCase(), english_name.toLowerCase()))
    && !declared_parts.some((part) => same_product_name(n, part)));
  if (!fresh && others.length) return reject(`현재 제품(${current})과 다른 제품(${others.join(', ')})이 있어 값 적용 불가.`);
  if (!fresh && filename && !names.length) {
    const normalize = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const material = normalize(`${title} ${s.text}`);
    const related = matching_english_name || [current, ...d.components.map((c) => c.component.name)].some((name) => {
      const candidate = normalize(name);
      return candidate.length >= 2 && material.includes(candidate);
    }) || r.mentioned_products.some((n) => same_product_name(n, current) || matches_component(n));
    if (!related) return reject(`현재 제품 · 등록 구성품과의 관계 확인 불가로 값 적용 불가. 현재 제품의 메모라면 자료 첫 줄에 “제품명: ${current}”를 적고 다시 읽기`);
  }
  if (others.length) warnings.push(`자료에 다른 제품(${others.join(', ')})도 나옴. 이 제품 값인지 확인 필요.`);
  const bases = nutrition_basis_units(s.text);
  let changes = to_changes(r, catalog, masks, s.text, filename);
  const group_by_name = new Map<string, typeof d.components>();
  for (const part of d.components) {
    const name = part.component.name.replace(/\s+/g, '').toLowerCase();
    const group = group_by_name.get(name) ?? [];
    group.push(part);
    group_by_name.set(name, group);
  }
  const ambiguous_ids = new Map([...group_by_name.values()].filter((group) => group.length > 1)
    .flatMap((group) => group.map(({ component }) => [component.id, component.name] as const)));
  const ambiguous_names = new Set<string>();
  changes = changes.filter((change) => {
    if (!change.key.startsWith('component:')) return true;
    const name = ambiguous_ids.get(change.key.split(':')[1]);
    if (!name) return true;
    ambiguous_names.add(name);
    return false;
  });
  if (ambiguous_names.size) {
    const warning = `이름이 같은 구성품(${[...ambiguous_names].join(', ')})이 있어 어느 구성품의 값인지 확인 불가. 제품 관리에서 구성품 이름을 구분하고 자료에도 같은 이름 기재`;
    if (!changes.length) return reject(warning);
    warnings.push(warning);
  }
  if (sample_id) changes = changes.filter((change) => change.key.startsWith(`component:${sample_id}:nutrition`));
  else if (!/\.csv$/i.test(filename)) {
    const labels: Record<string, string> = { hs6: 'HS(?:[ _-]*code|[ \\t]*코드)?', ctn_net_kg: 'CTN[ \\t]*순중량', ctn_gross_kg: 'CTN[ \\t]*총중량', ctn_size: 'CTN[ \\t]*크기' };
    for (const [key, label] of Object.entries(labels)) {
      const field = catalog.find((item) => item.key === `product:${d.product.id}:${key}`);
      const lines = [...s.text.matchAll(new RegExp(`(?:^|\\|)[ \\t]*(?:[-•][ \\t]*)?${label}[ \\t]*[:：][ \\t]*([^\\r\\n|]+)`, 'gim'))];
      if (!field || lines.length !== 1) continue;
      const raw_value = lines[0][1].split(/,\s*(?=CTN\s*순중량|CTN\s*총중량|CTN\s*크기|입수|1개당|팔레트)/i)[0].trim();
      const value = key === 'hs6' && /^\d{4}\.\d{2}$/.test(raw_value) ? raw_value.replace('.', '') : raw_value;
      const change: Change = { ...field, value, answer: '', evidence: lines[0][0].trim().slice(0, 80) };
      if (import_value_issue(change)) changes = [...changes.filter((item) => item.key !== field.key), change];
    }
  }
  if (/\.csv$/i.test(filename)) {
    const [row] = split_by_product(s.text, true);
    const hs = [...(row?.text ?? '').matchAll(/(?:^|\|)[ \t]*HS(?:[ _-]*code|\s*코드)?[ \t]*[:：][ \t]*(\d{4}\.?\d{1,2})[ \t]*(?=\||$)/gi)];
    changes = changes.filter((change) => !change.key.endsWith(':hs6'));
    const field = catalog.find((item) => item.key.endsWith(':hs6'));
    const value = hs.length === 1 ? hs[0][1].replace('.', '') : null;
    const verified_row = row && (!known || [row.product, ...(row.aliases ?? [])].some((candidate) =>
      [current, d.product.name_en].some((name) => name && same_product_name(candidate.toLowerCase(), name.toLowerCase()))));
    if (field && value && verified_row && value !== field.current) {
      changes.push({ ...field, value, answer: '', evidence: hs[0][0].trim() });
    }
  }
  if (!changes.length && matching_english_name) warnings.push('영문 제품명이 현재 제품과 일치. 새로 채울 값 없음.');
  if (!changes.length && bases.size && !matching_english_name) {
    return reject(bases.size > 1
      ? '자료에 100g당과 100mL당 기준이 섞여 영양값 적용 불가.'
      : `자료의 기준은 100${[...bases][0]}당. 단위가 맞는 구성품의 양 먼저 입력`);
  }
  if (subject_product) {
    const title_field = catalog.find((field) => field.key.endsWith(':name_ko'));
    if (title_field) {
      const index = changes.findIndex((change) => change.key === title_field.key);
      if (index >= 0) changes.splice(index, 1);
      if (fresh && changes.length) changes.unshift({ ...title_field, value: subject_product, answer: '', evidence: '메일 제목의 포장 사양' });
    }
  }
  return { changes, warnings, removed, other_products: others };
}
