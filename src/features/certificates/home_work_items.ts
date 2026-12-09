// HOME '이어서 할 작업' 카드에 CoA 번역의 작성 중 번역본을 알려 준다 (HOME은 읽기만, CoA 저장소는 바꾸지 않음).
// - refresh_incomplete_work(): 브라우저 저장소(IndexedDB eyum_coa)에서 원본·번역본을 읽어 이 모듈 메모리에 목록을 담는다.
//   HOME이 처음 열 때·계정이 바뀔 때·다른 창에서 저장했을 때·HOME으로 돌아올 때 먼저 부른다. 저장소를 열지 못하면 오류를 던진다.
// - list_incomplete_work(): 담아 둔 목록을 바로 돌려준다. refresh 전이거나 서버 렌더링 중이면 빈 목록.
// 넣는 번역본: 임시 저장(draft)·보완 필요(needs_fix)·재검수 필요(needs_rereview). 검수 대기(review)·검수 완료(approved)는 뺀다
// (검수 대기는 검수자 차례라 작성자가 이어서 할 일이 아님. 팀 규칙이 바뀌면 incomplete_statuses만 고친다).
// 원본이 없는 번역본 등 깨진 한 건은 빼고 나머지는 돌려준다 (이때는 오류를 던지지 않음).
import type { WorkItem } from "../home/work_items_card";
import { list_originals, list_translations, type CoaStatus } from "./coa_storage";

const incomplete_statuses: readonly CoaStatus[] = ["draft", "needs_fix", "needs_rereview"];

let cached: WorkItem[] = [];

/** 번역본을 바로 여는 CoA 화면 주소 (coa_workspace.tsx가 coa·lang 값을 읽는다) */
export function coa_resume_url(original_id: string, target_lang: string) {
  return `/certificates?${new URLSearchParams({ coa: original_id, lang: target_lang })}`;
}

const text_or_null = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);

export async function refresh_incomplete_work(): Promise<void> {
  if (typeof window === "undefined") return;
  const [originals, translations] = await Promise.all([list_originals(), list_translations()]);
  const original_of = new Map(originals.filter((item) => item && typeof item.id === "string").map((item) => [item.id, item]));
  const items: WorkItem[] = [];
  for (const translation of translations) {
    try {
      if (!translation || !incomplete_statuses.includes(translation.status)) continue;
      const original = original_of.get(translation.original_id);
      if (!original || typeof translation.id !== "string" || typeof translation.target_lang !== "string" || !translation.target_lang) continue;
      const saved_at = new Date(translation.updated_at);
      if (Number.isNaN(saved_at.getTime())) continue;
      const country = text_or_null(translation.country);
      const history = Array.isArray(translation.history) ? translation.history : [];
      items.push({
        work_id: translation.id,
        work_type: "coa",
        title: text_or_null(translation.label) ?? text_or_null(original.title),
        product_name: text_or_null(original.product_name),
        country_code: country && /^[a-z]{2}$/i.test(country) ? country.toUpperCase() : null,
        status: "in_progress",
        last_action: text_or_null(history[history.length - 1]?.action),
        last_saved_at: saved_at.toISOString(),
        resume_url: coa_resume_url(original.id, translation.target_lang),
      });
    } catch {
      // 깨진 한 건만 뺀다
    }
  }
  cached = items.sort((a, b) => b.last_saved_at.localeCompare(a.last_saved_at));
}

export function list_incomplete_work(): WorkItem[] {
  if (typeof window === "undefined") return [];
  return cached;
}
