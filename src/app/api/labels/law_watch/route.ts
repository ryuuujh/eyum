// 라벨 근거 자료 월 1회 자동 확인 실행 주소(예약 실행기용) — 2026-12-12 최유진, feature_spec §104.
// POST /api/labels/law_watch          때가 됐을 때만 확인(마지막 성공 후 30일, 실패한 출처는 다음 날 다시)
// POST /api/labels/law_watch?force=1  때와 상관없이 지금 확인
// GET도 같다(GET만 부를 수 있는 예약 실행기용, 예: Vercel Cron).
// 응답 { ran: false, reason: 'superseded' }(2026-12-13): 이 실행이 도는 동안 다른 실행이 먼저 저장했고, 최신 기준과 다시 비교해도 더 남길 것이 없었다(오류 아님 — 다시 부를 필요 없음).
// 응답에 rebased: true: 저장 충돌 뒤 최신 기준과 다시 비교해 이 실행만 본 변경을 저장했다. 계속 충돌하면 500(law_watch_failed) — 다음 호출이 다시 확인한다.
// 예약 실행기가 하루 한 번 부르면 된다. 어떤 실행기를 쓸지(배포 서버의 예약 실행·GitHub Actions·로컬 작업 스케줄러)는 개발환경 담당과 정한다(미정).
// 보호: Authorization: Bearer <LABEL_LAW_WATCH_SECRET>. 서버 환경변수가 없거나 16자보다 짧으면 실행하지 않는다(503).
//  외부 사이트를 부르고 DB에 쓰므로 로그인 계정이 아니라 예약 실행기만 부를 수 있게 했다. 응답에는 건수만 담는다(원문·키 없음).
import { createHash, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { LawWatchStoreMissing, run_label_law_watch } from '@/features/labels/server/law_watch_store';

export const dynamic = 'force-dynamic';
// SG PDF 2개 + FR 9개 출처(첫 실행·개정 시 원문 내려받기 포함, 2026-12-12 실제 실행 35초). 배포 서버의 실행 시간 제한용.
export const maxDuration = 300;

const digest = (s: string) => createHash('sha256').update(s).digest();
function authorized(req: Request): boolean | null {
  const secret = process.env.LABEL_LAW_WATCH_SECRET?.trim();
  if (!secret || secret.length < 16) return null;
  const given = req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? '';
  return timingSafeEqual(digest(given), digest(secret));
}

async function handle(req: Request) {
  const headers = { 'Cache-Control': 'no-store' };
  const ok = authorized(req);
  if (ok === null) return NextResponse.json({ error: 'not_configured' }, { status: 503, headers });
  if (!ok) return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers });
  try {
    const force = new URL(req.url).searchParams.get('force') === '1';
    return NextResponse.json(await run_label_law_watch({ force }), { headers });
  } catch (e) {
    if (e instanceof LawWatchStoreMissing) return NextResponse.json({ error: e.message }, { status: 503, headers });
    return NextResponse.json({ error: 'law_watch_failed' }, { status: 500, headers });
  }
}

export const POST = handle;
export const GET = handle;
