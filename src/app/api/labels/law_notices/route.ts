// 라벨 탭의 근거 자료 변경 알림 상세 — 2026-12-13 최유진, feature_spec §124.
// GET  /api/labels/law_notices?country=FR|SG   그 나라 알림(처리 안 된 것 전체 + 최근 처리한 것 10개)과 원문 발췌·AI 정리
// POST /api/labels/law_notices  { id }         [확인 완료]: 처리 시각·처리한 사람(로그인 이메일, 로컬 DB에서는 "로컬")을 남긴다
// 로그인: HOME 알림(/api/labels/notices)과 같은 기준 — 팀 DB에서는 로그인한 혜윰 팀원만. 토큰 없음·틀림 401, 팀원 아님 403, 로그인 확인 장애 503.
// DB 설정이 없거나 마이그레이션 전(표 없음)이면 GET은 { available: false }, POST는 503.
// [확인 완료]는 "알림을 읽고 확인했다"는 기록일 뿐 라벨 규칙을 바꾸지 않는다(규칙 반영은 사람이 코드로, 다음 단계에서 DB 규칙 + [반영]).
import { NextResponse } from 'next/server';
import { editor_label, request_access_token, team_reader_check } from '@/features/products/data';
import { LawWatchStoreMissing, list_law_notice_details, resolve_law_notice } from '@/features/labels/server/law_watch_store';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const empty = { available: false, notices: [] };

async function guard(): Promise<{ token?: string; fail?: NextResponse }> {
  const token = await request_access_token();
  const check = await team_reader_check(token).catch(() => 'unavailable' as const);
  if (check === 'login') return { fail: NextResponse.json({ error: 'login_required', ...empty }, { status: 401, headers }) };
  if (check === 'member') return { fail: NextResponse.json({ error: 'member_required', ...empty }, { status: 403, headers }) };
  if (check === 'unavailable') return { fail: NextResponse.json({ error: 'auth_unavailable', ...empty }, { status: 503, headers }) };
  return { token };
}

export async function GET(req: Request) {
  const { fail } = await guard();
  if (fail) return fail;
  const country = new URL(req.url).searchParams.get('country')?.toUpperCase();
  if (country !== 'FR' && country !== 'SG') return NextResponse.json({ error: 'country_required', ...empty }, { status: 400, headers });
  try {
    return NextResponse.json(await list_law_notice_details(country), { headers });
  } catch (e) {
    console.error('[api/labels/law_notices] 읽기 실패', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'notice_read_failed', ...empty }, { status: 503, headers });
  }
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  const { token, fail } = await guard();
  if (fail) return fail;
  const body = await req.json().catch(() => null) as { id?: unknown } | null;
  const id = typeof body?.id === 'string' ? body.id : '';
  if (!uuid.test(id)) return NextResponse.json({ error: 'id_required' }, { status: 400, headers });
  try {
    const by = (await editor_label(token).catch(() => null)) ?? '로컬';
    const ok = await resolve_law_notice(id, by);
    return ok ? NextResponse.json({ ok: true }, { headers }) : NextResponse.json({ error: 'not_found_or_resolved' }, { status: 409, headers });
  } catch (e) {
    if (e instanceof LawWatchStoreMissing) return NextResponse.json({ error: e.message }, { status: 503, headers });
    console.error('[api/labels/law_notices] 처리 저장 실패', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'notice_resolve_failed' }, { status: 500, headers });
  }
}
