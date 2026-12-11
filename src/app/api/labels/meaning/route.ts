// 12/8 박진혁(번역 2차): 현지어 문구의 한국어 뜻(AI 역번역) 확인 (POST /api/labels/meaning)
// 브라우저는 제품 코드·수출국·문구 목록을 보낸다. 제품·제품명은 서버가 제품 공유 데이터에서 직접 읽어 승인 목록과 대조한다(코드·이름은 클라이언트를 믿지 않음).
// 안전장치는 번역·주의 문구 route와 같다: 같은 사이트 요청만, 공용 DB 환경 차단, 가상 시연 제품만, 입력 길이·개수 상한, 민감정보 검사, 그리고
// "이 요청의 정확한 전송 내용(해시)"이 승인 목록 meanings에 있어야 하며(자동 승인 없음), 호출 직전 meaning_max_calls 상한을 장부(kind: meaning)에 기록한다.
import { get_shared_product } from '@/features/products/share';
import { ProductReadBlocked, product_read_error_message, product_read_status } from '@/features/products/data';
import { prepare_meaning_request } from '@/features/labels/services/meaning_request';
import { meaning_core } from '@/features/labels/server/meaning_server';
import { ai_approval_required, check_meaning_access, is_same_origin, load_ai_allowlist, reserve_ai_call, shared_db_configured } from '@/features/labels/server/ai_access';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store' };

export async function POST(request: Request) {
  if (!is_same_origin(request.headers.get('origin'), request.headers.get('host'))) return Response.json({ status: 'forbidden', message: '허용되지 않은 요청이에요.' }, { status: 403, headers });
  let body: unknown;
  try { body = await request.json(); } catch { return Response.json({ status: 'bad_request', message: '요청 형식이 맞지 않아요.' }, { status: 400, headers }); }
  const prepared = prepare_meaning_request(body);
  if (!prepared.ok) return Response.json({ status: prepared.status, message: prepared.message }, { status: prepared.status === 'too_large' ? 413 : 400, headers });
  // 12/10: 팀 DB에서 제품 읽기가 막히면(로그인 · 팀원 아님 · 장애) 500 오류가 아니라 안내로 돌려준다(translate 라우트와 같은 처리).
  let shared;
  try { shared = await get_shared_product(prepared.code, { for: '라벨', external: true }); }
  catch (e) {
    const status = product_read_status(e);
    const kind = e instanceof ProductReadBlocked ? (e.kind === 'login' ? 'login_required' : e.kind === 'member' ? 'member_required' : 'auth_unavailable') : 'read_failed';
    return Response.json({ status: kind, message: product_read_error_message(e) }, { status, headers });
  }
  if (!shared) return Response.json({ status: 'not_found', message: '제품을 찾을 수 없어요.' }, { status: 404, headers });
  // 12/9: 승인 장치는 기본 적용하지 않는다(ai_approval_required). 켠 경우에만 아래 판정·호출 장부를 쓴다.
  const required = ai_approval_required();
  const approvals = required ? load_ai_allowlist() : [];
  const access = required ? check_meaning_access({ code: shared.code, name_ko: shared.name_ko }, approvals, shared_db_configured(), prepared.req) : { ok: true as const };
  if (!access.ok) return Response.json({ status: 'not_approved', message: access.reason }, { status: 200, headers });
  const client = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';
  const country = prepared.req.country;
  const outcome = await meaning_core.meaning(prepared.req, client, { reserve: () => required ? reserve_ai_call(shared.code, country, approvals, undefined, undefined, 'meaning') : { ok: true as const } });
  return Response.json({ ...outcome, request: prepared.req }, { status: outcome.status === 'rate_limited' ? 429 : 200, headers });
}
