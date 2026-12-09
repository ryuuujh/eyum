// 12/8 박진혁(번역 2차): 한국어 역번역(현지어 문구 → 한국어 뜻) 호출 관리(서버 전용 로직, 모델 호출 함수는 주입 — 테스트는 모의 call_model만 사용한다).
// translate_core와 같은 원칙: 키·모델이 없으면 꺼짐, 민감정보 검사, 길이 상한, 요청자별·전체 호출 제한, 호출 직전 승인 호출 횟수 예약(reserve), 시간 초과, 응답 형식·내용 재검증.
// 승인 대조(check_meaning_access)는 route가 이 함수를 부르기 전에 한다. 이 파일은 승인 목록·호출 장부를 직접 읽거나 쓰지 않는다(reserve 주입).
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시 (pdf_review_document.ts와 같은 방식)
import { meaning_request_has_work, meaning_request_text, validate_meaning_response } from '../services/meaning_request.ts';
import type { MeaningRequest, MeaningResult } from '../services/meaning_request';

export type MeaningOutcome =
  | { status: 'ok'; results: MeaningResult[]; model: string }
  | { status: 'disabled' | 'empty' | 'too_large' | 'unsafe' | 'rate_limited' | 'not_approved' | 'failed' | 'invalid'; message: string };
export type MeaningDeps = {
  model: string | null;
  call_model: (req: MeaningRequest, model: string, signal: AbortSignal) => Promise<unknown>;
  check_safe?: (text: string) => string[];
  now?: () => number;
  limits?: Partial<typeof meaning_limits>;
};
export const meaning_limits = { per_client_per_min: 4, global_per_min: 10, global_per_day: 100, timeout_ms: 45000, max_chars: 4000 };

export function create_meaning_core(deps: MeaningDeps) {
  const limits = { ...meaning_limits, ...(deps.limits ?? {}) };
  const now = deps.now ?? (() => Date.now());
  const calls: { at: number; client: string }[] = [];
  function allow(client: string): boolean {
    const t = now();
    while (calls.length && t - calls[0].at > 24 * 3600 * 1000) calls.shift();
    const minute = calls.filter(c => t - c.at < 60000);
    if (calls.length >= limits.global_per_day || minute.length >= limits.global_per_min || minute.filter(c => c.client === client).length >= limits.per_client_per_min) return false;
    calls.push({ at: t, client });
    return true;
  }
  async function meaning(req: MeaningRequest, client: string, opts: { reserve?: () => { ok: true } | { ok: false; reason: string } } = {}): Promise<MeaningOutcome> {
    if (!deps.model) return { status: 'disabled', message: 'AI가 꺼져 있어요(서버 설정 없음). 한국어 뜻은 그대로 "확인 필요"로 둡니다.' };
    if (!meaning_request_has_work(req)) return { status: 'empty', message: '한국어 뜻을 확인할 문구가 없어요.' };
    const text = meaning_request_text(req);
    if (text.length > limits.max_chars) return { status: 'too_large', message: '문구가 너무 길어 AI로 보내지 않았어요.' };
    const left = deps.check_safe?.(text) ?? [];
    if (left.length) return { status: 'unsafe', message: `민감정보로 보이는 내용(${[...new Set(left)].join(', ')})이 있어 AI로 보내지 않았어요.` };
    if (!allow(client)) return { status: 'rate_limited', message: 'AI 요청이 많아 잠시 멈췄어요. 잠시 뒤 다시 눌러 주세요.' };
    const reserved = opts.reserve?.();
    if (reserved && !reserved.ok) return { status: 'not_approved', message: reserved.reason };
    const model = deps.model, ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), limits.timeout_ms);
    try {
      const raw = await deps.call_model(req, model, ctrl.signal);
      try { return { status: 'ok', results: validate_meaning_response(req, raw), model }; } catch { return { status: 'invalid', message: 'AI 응답 형식이 맞지 않아 쓰지 않았어요.' }; }
    } catch (e) {
      return { status: 'failed', message: ctrl.signal.aborted ? 'AI 응답 시간이 초과됐어요.' : e instanceof Error && e.message.startsWith('AI') ? e.message : 'AI 요청에 실패했어요.' };
    } finally { clearTimeout(timer); }
  }
  return { meaning, stats: () => ({ calls_today: calls.length }) };
}
