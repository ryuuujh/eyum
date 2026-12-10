// [식품 규제] 싱가포르 SFA 공식 출처 재확인 알림 (HOME ‘확인할 알림’ 카드용, 조회만)
// GET /api/regulations/notices → { available: true, unresolved, notices: [...] } (제품 관리 알림과 같은 모양)
// 재확인할 자료가 없으면 notices: []. 계산 방식은 src/features/regulations/sg_source_notices.ts
import { NextResponse } from "next/server";
import { list_sg_source_notices } from "@/features/regulations/sg_source_notices";
import { load_sg_reference } from "@/features/regulations/sg_reference_server";

// 오늘 날짜로 계산하므로 빌드 때 고정하지 않는다
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { sources } = await load_sg_reference();
    return NextResponse.json(list_sg_source_notices({ sources }));
  } catch {
    return NextResponse.json({ available: false, unresolved: 0, notices: [] }, { status: 503 });
  }
}
