// [공용] 라벨링 알림 (HOME "확인할 알림"에서 모아 보기용) — 발견 사항 42(feature_spec.md)
// GET /api/labels/notices        처리 안 된 알림만
// GET /api/labels/notices?all=1  처리한 것까지 (최근 30개)
// 2026-12-12(최유진): "연결 전" 응답 대신 라벨 근거 자료 자동 확인 알림(label_law_notices, feature_spec §104)을 돌려준다.
//  모양은 제품 관리 /api/products/notices와 같다: { available, unresolved, notices: [{ id, source_tab: "labels", title, message, detected_at, state, link, category }] }
//  로그인: 제품 관리 알림과 같은 기준 — 팀 DB에서는 로그인한 혜윰 팀원만(Authorization 머리글 또는 로그인 쿠키), 로컬 DB에서는 확인 없이.
//   토큰이 없거나 틀리면 401, 팀원이 아니면 403, 로그인 확인 서버 장애는 503.
//  DB 설정이 없거나 마이그레이션 전(표 없음)이면 { available: false } → HOME은 '연결 전'으로 본다.
import { NextResponse } from 'next/server';
import { request_access_token, team_reader_check } from '@/features/products/data';
import { list_label_law_notices } from '@/features/labels/server/law_watch_store';

export const dynamic = 'force-dynamic';

const empty = { available: false, unresolved: 0, notices: [] };

export async function GET(req: Request) {
  const headers = { 'Cache-Control': 'no-store' };
  const check = await team_reader_check(await request_access_token()).catch(() => 'unavailable' as const);
  if (check === 'login') return NextResponse.json({ error: 'login_required', ...empty }, { status: 401, headers });
  if (check === 'member') return NextResponse.json({ error: 'member_required', ...empty }, { status: 403, headers });
  if (check === 'unavailable') return NextResponse.json({ error: 'auth_unavailable', ...empty }, { status: 503, headers });
  try {
    const all = new URL(req.url).searchParams.get('all') === '1';
    return NextResponse.json(await list_label_law_notices({ all }), { headers });
  } catch {
    return NextResponse.json({ error: 'notice_read_failed', ...empty }, { status: 503, headers });
  }
}
