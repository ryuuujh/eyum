// 제품 상세에 붙일 [원산지 확인서] 버튼 (Claude, 12/09). 제품 관리 담당자가 제품 상세 머리의 [내려받기] 옆에 한 줄로 넣는다:
//   import { OriginStatementLink } from '@/features/export_documents/components/origin_statement_link';
//   <OriginStatementLink code={p.code} />
// 버튼 모양은 제품 상세 [내려받기]와 같다. 다른 모양이 필요하면 className으로 바꾼다.
import Link from "next/link";
import { cx } from "@/components/ui";
import { origin_statement_href } from "../origin_statement";

export function OriginStatementLink({ code, className }: { code: string; className?: string }) {
  return (
    <Link href={origin_statement_href(code)} className={className ?? cx("rounded-md border border-slate-300 bg-white px-3 py-2 text-sm")}>
      원산지 확인서
    </Link>
  );
}
