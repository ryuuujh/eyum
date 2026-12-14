// HOME에서 읽는 확인된 규정 변경과 SFA 90일 재확인 알림.
import { NextResponse } from "next/server";
import { countries } from "@/lib/workspace_navigation";
import type { TabNotice } from "@/features/products/notice_passage";
import { load_regulation_changes, regulation_change_notice } from "@/features/regulations/regulation_changes";
import { list_sg_source_notices } from "@/features/regulations/sg_source_notices";
import { load_sg_reference } from "@/features/regulations/sg_reference_server";

// 오늘 날짜로 계산하므로 빌드 때 고정하지 않는다
export const dynamic = "force-dynamic";

export async function GET() {
  const feeds = await Promise.allSettled([
    load_sg_reference().then(({ sources }) => list_sg_source_notices({ sources }).notices),
    ...countries.map(async country => (await load_regulation_changes(country.code))
      .map(change => regulation_change_notice(country, change))),
  ]);
  const notices: TabNotice[] = [];
  for (const feed of feeds) if (feed.status === "fulfilled") notices.push(...feed.value);
  const partial = feeds.some(feed => feed.status === "rejected");
  const available = !partial || notices.length > 0;
  return NextResponse.json({ available, unresolved: notices.length, notices, ...(partial && available ? { partial } : {}) },
    { status: available ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
