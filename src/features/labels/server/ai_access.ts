// 12/4 박진혁: AI 외부 전송 허용 판정(서버 전용 로직). 공용 로그인·권한 구조가 아직 없으므로 기본은 "모두 차단".
// - 허용: 로컬 전용 승인 목록(private_data/labels_ai_allowlist.json, Git 제외)에 제품 코드와 "서버에 저장된" 제품명,
//   그리고 그 국가로 보낼 요청 원자료의 해시(sha256)가 모두 일치할 때만. 승인 이후 원자료가 바뀌면 해시가 달라져 차단된다.
//   브라우저가 보낸 제품 코드·같은 사이트 여부·제품명만으로는 허용하지 않는다(판정은 서버가 읽은 제품 데이터로).
// - 공용 DB(Supabase)가 연결된 환경이면 실제 기업 데이터일 수 있으므로 목록과 관계없이 차단한다.
// - 실제 호출 횟수: 승인 항목의 국가별 상한(max_calls)을 넘지 않도록 호출 "직전"에 로컬 장부
//   (private_data/labels_ai_call_ledger.json, Git 제외)에 기록한다. 새로고침·서버 재시작으로 초기화되지 않는다. 장부를 읽거나 쓸 수 없으면 차단.
// - 승인 목록에는 가상 시연 제품만 넣는다. 원재료 산지(origin)도 요청에 들어가므로 실제 기업 원재료 산지의 외부 전송은 승인되지 않았다(별도 승인 전 금지).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AiRequest } from '../services/ai_translation';

type Country = 'fr' | 'sg';
// 12/7: notes = 사용자가 직접 입력한 주의 문구 "정확한 전송 내용"의 승인 해시 목록(국가별, build_note_request 요청의 sha256). 문구가 한 글자라도 다르면 해시가 달라져 차단된다.
// note_max_calls = 주의 문구 번역의 추가 호출 상한일 뿐 전송 승인이 아니다(notes 해시가 맞지 않으면 상한이 남아 있어도 차단).
export type AiApproval = { code: string; name_ko: string; requests?: Partial<Record<Country, string>>; max_calls?: Partial<Record<Country, number>>; notes?: Partial<Record<Country, string[]>>; note_max_calls?: Partial<Record<Country, number>>; note?: string;
  // 12/8(번역 2차): 한국어 역번역 요청(현지어 문구 → 한국어 뜻)의 "정확한 전송 내용" 승인 해시와 별도 호출 상한. 목록에 없으면 차단(자동 승인 없음).
  meanings?: Partial<Record<Country, string[]>>; meaning_max_calls?: Partial<Record<Country, number>> };
export type AccessResult = { ok: true } | { ok: false; reason: string };
export type LedgerEntry = { code: string; country: Country; at: string; kind?: 'note' | 'meaning' };   // kind가 없으면 제품 원자료 번역 호출(기존 기록)

export function ai_request_hash(req: AiRequest | object): string { return createHash('sha256').update(JSON.stringify(req)).digest('hex'); }

export function check_ai_access(product: { code: string; name_ko: string }, approved: AiApproval[], shared_db: boolean, req: AiRequest): AccessResult {
  if (shared_db) return { ok: false, reason: '공용 DB 연결 환경에서는 AI 전송을 막아 둡니다(권한 구조 완성 전).' };
  const hit = approved.find(a => a.code === product.code);
  if (!hit) return { ok: false, reason: '승인된 가상 시연 제품이 아니라 AI로 보내지 않았어요.' };
  if (hit.name_ko !== product.name_ko) return { ok: false, reason: '승인 목록과 제품명이 달라 AI로 보내지 않았어요.' };
  const approved_hash = hit.requests?.[req.country];
  if (!approved_hash) return { ok: false, reason: '이 수출국의 승인된 원자료가 없어 AI로 보내지 않았어요.' };
  if (approved_hash !== ai_request_hash(req)) return { ok: false, reason: '승인 이후 제품 원자료가 바뀌어 AI로 보내지 않았어요.' };
  return { ok: true };
}

// 12/7: 직접 입력한 주의 문구 전송 허용 판정. 제품 원자료 승인(check_ai_access)과 같은 기본 차단 원칙에 "정확한 전송 내용(문구 해시) 승인"을 더한다.
export function check_note_access(product: { code: string; name_ko: string }, approved: AiApproval[], shared_db: boolean, req: AiRequest): AccessResult {
  if (shared_db) return { ok: false, reason: '공용 DB 연결 환경에서는 AI 전송을 막아 둡니다(권한 구조 완성 전).' };
  const hit = approved.find(a => a.code === product.code);
  if (!hit) return { ok: false, reason: '승인된 가상 시연 제품이 아니라 주의 문구를 AI로 보내지 않았어요.' };
  if (hit.name_ko !== product.name_ko) return { ok: false, reason: '승인 목록과 제품명이 달라 주의 문구를 AI로 보내지 않았어요.' };
  const list = hit.notes?.[req.country];
  if (!Array.isArray(list) || !list.includes(ai_request_hash(req))) return { ok: false, reason: '이 주의 문구는 전송이 승인되지 않아 AI로 보내지 않았어요(정확한 전송 내용 승인 필요).' };
  return { ok: true };
}

// 12/8(번역 2차): 한국어 역번역 요청 전송 허용 판정 — 제품 원자료·주의 문구 승인과 같은 기본 차단 원칙(가상 시연 제품 + 정확한 요청 내용 해시 승인 필요).
export function check_meaning_access(product: { code: string; name_ko: string }, approved: AiApproval[], shared_db: boolean, req: { country: Country }): AccessResult {
  if (shared_db) return { ok: false, reason: '공용 DB 연결 환경에서는 AI 전송을 막아 둡니다(권한 구조 완성 전).' };
  const hit = approved.find(a => a.code === product.code);
  if (!hit) return { ok: false, reason: '승인된 가상 시연 제품이 아니라 한국어 뜻 확인 요청을 AI로 보내지 않았어요.' };
  if (hit.name_ko !== product.name_ko) return { ok: false, reason: '승인 목록과 제품명이 달라 AI로 보내지 않았어요.' };
  const list = hit.meanings?.[req.country];
  if (!Array.isArray(list) || !list.includes(ai_request_hash(req))) return { ok: false, reason: '이 한국어 뜻 확인 요청은 전송이 승인되지 않아 AI로 보내지 않았어요(정확한 전송 내용 승인 필요).' };
  return { ok: true };
}

const private_path = (root: string, file: string) => join(root, 'private_data', file);

// 승인 목록 읽기. 파일이 없거나 형식이 틀리면 빈 목록(= 모두 차단).
export function load_ai_allowlist(root = process.cwd()): AiApproval[] {
  try {
    const raw: unknown = JSON.parse(readFileSync(private_path(root, 'labels_ai_allowlist.json'), 'utf8'));
    return Array.isArray(raw) ? raw.filter((x): x is AiApproval => !!x && typeof x === 'object' && typeof (x as AiApproval).code === 'string' && typeof (x as AiApproval).name_ko === 'string') : [];
  } catch { return []; }
}
// 같은 사이트 요청 확인: 브라우저 Origin의 호스트와 요청 Host가 같아야 한다.
// (request.url은 서버 설정 주소(localhost)로 바뀔 수 있어 127.0.0.1로 연 화면을 막던 문제 수정, 12/4)
export function is_same_origin(origin: string | null, host: string | null): boolean {
  if (!origin || !host) return false;
  try { return new URL(origin).host === host; } catch { return false; }
}
// 12/9 박진혁 결정: 라벨에 들어가는 내용은 모두 AI로 보내도 되고 OpenAI 호출을 아끼려고 번거롭게 하지 않는다. 그래서 위 승인 장치(승인 목록·요청 해시·공용 DB 차단·호출 상한/장부)는
// 기본으로 적용하지 않는다(라우트가 이 값이 true일 때만 check_*·reserve_ai_call을 쓴다). 다시 켜려면 서버 환경변수 LABELS_AI_APPROVAL_REQUIRED=true. 같은 사이트 요청 확인·서버 키 사용·응답 검증은 그대로다.
export function ai_approval_required(env: Record<string, string | undefined> = process.env): boolean { return env.LABELS_AI_APPROVAL_REQUIRED === 'true'; }
export function shared_db_configured(): boolean { return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()); }

// 실제 호출 직전 1회 예약: 국가별 상한 안이면 장부에 먼저 적고 허용. 상한 미설정·초과·장부 오류는 차단(호출 안 함).
export function reserve_ai_call(code: string, country: Country, approved: AiApproval[], root = process.cwd(), now = () => new Date().toISOString(), kind?: 'note' | 'meaning'): AccessResult {
  const hit = approved.find(a => a.code === code);
  const max = (kind === 'note' ? hit?.note_max_calls?.[country] : kind === 'meaning' ? hit?.meaning_max_calls?.[country] : hit?.max_calls?.[country]) ?? 0;
  if (!(Number.isInteger(max) && max > 0)) return { ok: false, reason: '승인된 호출 횟수가 없어 AI로 보내지 않았어요.' };
  const path = private_path(root, 'labels_ai_call_ledger.json');
  let calls: LedgerEntry[] = [];
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as { calls?: unknown };
    if (!Array.isArray(raw.calls)) return { ok: false, reason: '호출 기록을 읽을 수 없어 AI로 보내지 않았어요.' };
    calls = raw.calls as LedgerEntry[];
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code !== 'ENOENT') return { ok: false, reason: '호출 기록을 읽을 수 없어 AI로 보내지 않았어요.' };
  }
  const used = calls.filter(c => c.code === code && c.country === country && (c.kind ?? '') === (kind ?? '')).length;
  if (used >= max) return { ok: false, reason: `승인된 실제 호출 횟수(${max}회)를 모두 사용해 AI로 보내지 않았어요.` };
  try { writeFileSync(path, JSON.stringify({ calls: [...calls, { code, country, at: now(), ...(kind ? { kind } : {}) }] }, null, 1)); }
  catch { return { ok: false, reason: '호출 기록을 남길 수 없어 AI로 보내지 않았어요.' }; }
  return { ok: true };
}
