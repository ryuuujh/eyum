// 12/4 박진혁: 라벨 AI 번역 호출 관리(서버 전용 로직, 모델 호출 함수는 주입). 테스트는 모의 call_model로만 검증한다.
// - 캐시 키 = sha256(요청 원문 + 대상국 + 모델 + 프롬프트·응답 형식 버전). 같은 원자료·대상국이면 다시 호출하지 않는다.
//   캐시 값은 요청 원문에서 나온 번역뿐이라, 같은 원문을 보낸 요청에만 같은 결과가 돌아간다(다른 제품 데이터가 섞이지 않음).
// - 같은 키 요청이 동시에 오면 한 번만 호출(진행 중 Promise 공유). 실패도 짧게 기억해 반복 호출을 막는다(무제한 재시도 없음).
// - 호출량 제한: 요청자별 분당·전체 분당·전체 일일 상한. 입력 길이 상한. 시간 초과.
// - 보내기 전 민감정보 검사(주입, 서버는 공용 sanitize 사용). 걸리면 호출하지 않는다.
// - 2026-12-11(최유진, 담당자 요청):
//   첫 응답을 검사(validate_ai_response)해 확인 필요 사항(검사 문제·AI 불확실·원문 충돌)이 있으면, 그 내용을 review_findings로 붙여 같은 요청을 한 번 더 번역시킨다(자동 재번역 1회).
//   재번역 결과도 같은 검사를 거치고, 확인 필요 사항이 줄었을 때만 쓴다(아니면 첫 결과 유지). 재번역도 호출량 제한·승인 장부(reserve)를 그대로 거치며, 막히면 첫 결과를 쓴다.
//   남은 확인 필요 사항은 지금처럼 라벨 검토 결과 "AI 번역 확인 필요"로 보이고 그 줄은 확정 문구로 쓰지 않는다(원문 보존).
import { createHash } from 'node:crypto';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { ai_max_request_chars, ai_prompt_version, ai_request_has_work, ai_request_text, ai_schema_version, validate_ai_response } from '../services/ai_translation.ts';
import type { AiRequest, AiResult } from '../services/ai_translation';

export type TranslateOutcome =
  | { status: 'ok'; result: AiResult; cached: boolean; key: string }
  | { status: 'disabled' | 'empty' | 'too_large' | 'unsafe' | 'rate_limited' | 'not_approved' | 'failed' | 'invalid'; message: string };
// 12/4: 실제 호출 직전 1회 예약(승인 호출 횟수 장부). 캐시·진행 중 요청으로 끝나면 부르지 않는다.
export type TranslateOptions = { reserve?: () => { ok: true } | { ok: false; reason: string } };
export type CoreDeps = {
  model: string | null;                                   // null이면 AI 꺼짐(키·모델 없음)
  call_model: (req: AiRequest, model: string, signal: AbortSignal, findings?: string[]) => Promise<unknown>;   // findings: 자동 재번역 때 이전 응답의 확인 필요 사항
  check_safe?: (text: string) => string[];                // 민감정보 흔적 이름 목록(비면 안전)
  now?: () => number;
  limits?: Partial<typeof default_limits>;
};
export const default_limits = { per_client_per_min: 6, global_per_min: 20, global_per_day: 200, timeout_ms: 45000, cache_ms: 24 * 3600 * 1000, failure_ms: 2 * 60 * 1000, max_cache: 200 };

// 자동 재번역에 넘길 확인 필요 사항(= 화면의 "AI 번역 확인 필요"·원문 보존 사유가 되는 것). 비면 재번역하지 않는다.
export function ai_findings(r: AiResult): string[] {
  return [...new Set([
    ...r.problems,
    ...r.texts.filter(t => t.uncertain || t.conflict).map(t => `${t.id}: ${t.note || (t.conflict ? 'conflicts with source' : 'uncertain')}`),
    // 2026-12-13: 구성품 이름 충돌(name_conflict)도 재번역에 넘긴다. 빠져 있어 재번역에서도 같은 이름이 나왔다.
    ...r.components.filter(c => c.name_conflict).map(c => `component name ${c.source_name} (${c.name_text}): ${c.name_conflict}`),
    ...r.components.flatMap(c => c.ingredients.filter(i => i.uncertain || i.conflict).map(i => `ingredient ${i.path} (${i.source}): ${i.note || (i.conflict ? 'conflicts with source' : 'uncertain')}`)),
  ])];
}
export const ai_retranslate_max = 1;   // 자동 재번역 횟수 상한(무제한 재시도 없음)

export function create_translate_core(deps: CoreDeps) {
  const limits = { ...default_limits, ...(deps.limits ?? {}) };
  const now = deps.now ?? (() => Date.now());
  const cache = new Map<string, { at: number; outcome: TranslateOutcome }>();
  const inflight = new Map<string, Promise<TranslateOutcome>>();
  const calls: { at: number; client: string }[] = [];
  const key_of = (req: AiRequest, model: string) => createHash('sha256').update(JSON.stringify({ req, model, p: ai_prompt_version, s: ai_schema_version })).digest('hex');
  function allow(client: string): boolean {
    const t = now();
    while (calls.length && t - calls[0].at > 24 * 3600 * 1000) calls.shift();
    const minute = calls.filter(c => t - c.at < 60000);
    if (calls.length >= limits.global_per_day || minute.length >= limits.global_per_min || minute.filter(c => c.client === client).length >= limits.per_client_per_min) return false;
    calls.push({ at: t, client });
    return true;
  }
  async function translate(req: AiRequest, client: string, opts: TranslateOptions = {}): Promise<TranslateOutcome> {
    if (!deps.model) return { status: 'disabled', message: 'AI 번역 꺼짐(서버 설정 없음) · 원문과 번역 필요 상태 유지' };
    if (!ai_request_has_work(req)) return { status: 'empty', message: '번역할 원문 없음' };
    const text = ai_request_text(req);
    if (JSON.stringify(req).length > ai_max_request_chars) return { status: 'too_large', message: '번역할 원문 길이 초과 · AI 전송 안 함' };
    const left = deps.check_safe?.(text) ?? [];
    if (left.length) return { status: 'unsafe', message: `민감정보로 보이는 내용(${[...new Set(left)].join(', ')}) 포함 · AI 전송 안 함` };
    const model = deps.model;
    const key = key_of(req, model);
    const hit = cache.get(key);
    if (hit && now() - hit.at < (hit.outcome.status === 'ok' ? limits.cache_ms : limits.failure_ms)) return hit.outcome.status === 'ok' ? { ...hit.outcome, cached: true } : hit.outcome;
    const running = inflight.get(key);
    if (running) return running;
    if (!allow(client)) return { status: 'rate_limited', message: 'AI 번역 요청 과다 · 잠시 중단 · 잠시 후 다시 열기' };
    const reserved = opts.reserve?.();
    if (reserved && !reserved.ok) return { status: 'not_approved', message: reserved.reason };
    const job = (async (): Promise<TranslateOutcome> => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), limits.timeout_ms);
      let result: AiResult;
      try {
        const raw = await deps.call_model(req, model, ctrl.signal);
        try { result = validate_ai_response(req, raw, model); } catch { return { status: 'invalid', message: 'AI 응답 형식 오류 · 사용 안 함' } as TranslateOutcome; }
      } catch (e) {
        return { status: 'failed', message: ctrl.signal.aborted ? 'AI 응답 시간 초과' : e instanceof Error && e.message.startsWith('AI') ? e.message : 'AI 번역 실패' };
      } finally { clearTimeout(timer); }
      // 자동 재번역: 확인 필요 사항을 붙여 다시 번역하고, 줄었을 때만 바꾼다. 실패·시간 초과·제한이면 첫 결과를 그대로 쓴다.
      for (let round = 0; round < ai_retranslate_max; round++) {
        const findings = ai_findings(result);
        if (!findings.length || !allow(client)) break;
        const again = opts.reserve?.();
        if (again && !again.ok) break;
        const ctrl2 = new AbortController();
        const timer2 = setTimeout(() => ctrl2.abort(), limits.timeout_ms);
        try {
          const next = validate_ai_response(req, await deps.call_model(req, model, ctrl2.signal, findings), model);
          if (ai_findings(next).length < findings.length) result = next; else break;
        } catch { break; } finally { clearTimeout(timer2); }
      }
      return { status: 'ok', result, cached: false, key };
    })();
    inflight.set(key, job);
    try {
      const outcome = await job;
      if (cache.size >= limits.max_cache) cache.delete(cache.keys().next().value as string);
      cache.set(key, { at: now(), outcome });
      return outcome;
    } finally { inflight.delete(key); }
  }
  return { translate, key_of, stats: () => ({ cached: cache.size, inflight: inflight.size, calls_today: calls.length }) };
}
