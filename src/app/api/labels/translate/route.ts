// 12/4 박진혁: 라벨 AI 현지어 번역·알레르기 후보 추출 (POST /api/labels/translate)
// 브라우저는 제품 코드와 수출국만 보낸다. 원문은 서버가 제품 공유 데이터(라벨용·외부 공유 범위)에서 직접 읽어 만든다(클라이언트 원문 불신).
// 같은 사이트 요청만 받는다. 키·모델은 서버에서만 쓰고 응답에 넣지 않는다. 응답의 request는 브라우저가 지금 화면의 원문과 같은지 확인하는 데 쓴다.
import { get_shared_product } from '@/features/products/share';
import { ProductReadBlocked, product_read_error_message, product_read_status } from '@/features/products/data';
import { validate_product } from '@/features/labels/adapters/product_validator';
import { map_product } from '@/features/labels/adapters/product_mapper';
import { build_ai_request } from '@/features/labels/services/ai_translation';
import { translate_core } from '@/features/labels/server/ai_translate_server';
import { ai_approval_required, check_ai_access, is_same_origin, load_ai_allowlist, reserve_ai_call, shared_db_configured } from '@/features/labels/server/ai_access';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store' };

export async function POST(request: Request) {
  if (!is_same_origin(request.headers.get('origin'), request.headers.get('host'))) return Response.json({ status: 'forbidden', message: '허용되지 않은 요청이에요.' }, { status: 403, headers });
  let body: unknown;
  try { body = await request.json(); } catch { return Response.json({ status: 'bad_request', message: '요청 형식이 맞지 않아요.' }, { status: 400, headers }); }
  const { code, country } = (body ?? {}) as { code?: unknown; country?: unknown };
  if (typeof code !== 'string' || !code.trim() || code.length > 100 || (country !== 'fr' && country !== 'sg')) return Response.json({ status: 'bad_request', message: '제품 코드와 수출국(fr·sg)이 필요해요.' }, { status: 400, headers });
  // 12/9 PR #46 리뷰(제품 관리): 팀 DB에서 제품 읽기가 막히면 로그인 · 팀원 · 장애를 각각 안내
  let shared;
  try { shared = await get_shared_product(code, { for: '라벨', external: true }); }
  catch (e) {
    const status = product_read_status(e);
    const kind = e instanceof ProductReadBlocked ? (e.kind === 'login' ? 'login_required' : e.kind === 'member' ? 'member_required' : 'auth_unavailable') : 'read_failed';
    return Response.json({ status: kind, message: product_read_error_message(e) }, { status, headers });
  }
  if (!shared) return Response.json({ status: 'not_found', message: '제품을 찾을 수 없어요.' }, { status: 404, headers });
  let req;
  try { req = build_ai_request(map_product(validate_product(shared)), country); }
  catch { return Response.json({ status: 'invalid_product', message: '제품 데이터를 확인할 수 없어 AI로 보내지 않았어요.' }, { status: 422, headers }); }
  // 12/4: 외부 전송 허용 판정(기본 차단). 서버가 읽은 코드·제품명·요청 원자료 해시를 승인 목록과 대조한다(ai_access.ts). 차단되면 요청 원문도 돌려주지 않는다.
  // 12/9: 승인 장치는 기본 적용하지 않는다(ai_approval_required). 켠 경우에만 아래 판정·호출 장부를 쓴다.
  const required = ai_approval_required();
  const approvals = required ? load_ai_allowlist() : [];
  const access = required ? check_ai_access({ code: shared.code, name_ko: shared.name_ko }, approvals, shared_db_configured(), req) : { ok: true as const };
  if (!access.ok) return Response.json({ status: 'not_approved', message: access.reason }, { status: 200, headers });
  const client = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';
  // 실제 호출 직전에만 승인 호출 횟수 장부에 기록(캐시 재사용은 기록·호출 없음).
  const outcome = await translate_core.translate(req, client, { reserve: () => required ? reserve_ai_call(shared.code, country, approvals) : { ok: true as const } });
  return Response.json({ ...outcome, request: req }, { status: outcome.status === 'ok' || outcome.status === 'disabled' || outcome.status === 'empty' ? 200 : outcome.status === 'rate_limited' ? 429 : 200, headers });
}
