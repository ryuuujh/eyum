// 이어서 할 작업: 각 서류 탭이 준 공급자(provider)에서 작성 중 작업을 모은다 (HOME은 읽기만).
// - list_incomplete(): 탭이 가진 목록을 바로 돌려준다 (브라우저 저장을 읽는 탭은 이것만)
// - refresh(): 선택. DB(Supabase)에서 목록을 새로 받아 오는 탭(라벨링)은 HOME을 처음 열 때·로그인 계정이 바뀔 때
//   이것을 먼저 부르고 끝난 뒤 list_incomplete()를 읽는다 (다른 창 저장·HOME 창으로 돌아올 때도)
// 한 탭이 실패해도 다른 탭 작업은 그대로 보이고, 실패한 탭 이름만 따로 돌려준다.
import type { WorkItem } from "./work_items_card";

export type WorkProvider = {
  /** 화면에 쓰는 탭 이름 (예: 라벨링) */
  label: string;
  list_incomplete: () => WorkItem[];
  refresh?: () => Promise<void>;
};

export type WorkLoad = { items: WorkItem[]; failed: string[] };

export async function load_work_items(providers: WorkProvider[], with_refresh = true): Promise<WorkLoad> {
  const results = await Promise.all(
    providers.map(async (provider) => {
      try {
        if (with_refresh && provider.refresh) await provider.refresh();
        return { items: provider.list_incomplete(), failed: null };
      } catch {
        return { items: [] as WorkItem[], failed: provider.label };
      }
    }),
  );
  return {
    items: results.flatMap((result) => result.items),
    failed: results.flatMap((result) => (result.failed ? [result.failed] : [])),
  };
}
