// [공용] 라벨링 알림 (HOME "확인할 알림"에서 모아 보기용) — 발견 사항 42(feature_spec.md)
// GET /api/labels/notices        처리 안 된 알림만
// GET /api/labels/notices?all=1  처리한 것까지 (최근 30개)
// 2026-12-12(최유진, 유정현 안내 "HOME 알림이 /api/labels/notices를 부르는데 … 콘솔에 404가 남아요"):
// 라벨링 알림(법령 자료 변경·제품 원자료 변경에 따른 기존 라벨 재확인 등)의 저장 위치·계정 범위가 아직 정해지지 않아(DB 담당 협의),
// 지금은 "연결 전" 응답만 준다. HOME은 available=false를 404와 똑같이 '연결 전'으로 보므로 화면은 그대로이고 콘솔 404만 없어진다.
// 알림이 생기면 같은 주소에서 제품 관리 /api/products/notices와 같은 모양으로 돌려준다:
// { available, unresolved, notices: [{ id, source_tab: "labels", title, message, detected_at, state, link, category? }] }
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ available: false, unresolved: 0, notices: [] }, { headers: { 'Cache-Control': 'no-store' } });
}
