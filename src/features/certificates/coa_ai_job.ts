// 끝난 AI 번역을 요청한 계정에게만 넘긴다 (PR #56 3차 리뷰).
// AI 응답 직후에만 계정을 확인하면, 그 뒤 원본 파일·표 서식을 읽는 동안(수 초) 같은 브라우저에서 계정이 바뀌었을 때
// 앞 계정이 요청한 번역이 새 계정의 화면이나 초안으로 들어간다. 그래서 화면에 넣거나 초안에 쓰는 바로 그 순간에 다시 확인한다.

export type AiDelivery = "shown" | "stored" | "skipped" | "account_changed";

/**
 * started_by: 번역을 요청한 계정 ID (account_id() 값)
 * who: 지금 계정 ID
 * prepare: 응답을 화면에 넣을 모양으로 만드는 일 (원본 파일·표 서식 읽기 — 오래 걸릴 수 있음)
 * on_screen: 요청한 성적서·언어가 지금 화면에 열려 있는지
 * show: 화면에 넣기 (기다림 없이 바로 끝나는 일이어야 한다 — 확인과 넣기 사이에 틈이 없게)
 * store: 다른 화면으로 옮겨 갔을 때 초안·끝난 AI 번역으로 저장. 안에서 여러 번 읽고 기다리므로, 쓰기 바로 앞에서 still_mine()을 불러
 *        false면 쓰지 않고 "account_changed"를 돌려준다
 */
export async function deliver_ai_result<T>(options: {
  started_by: string | null;
  who: () => Promise<string | null>;
  prepare: () => Promise<T>;
  on_screen: () => boolean;
  show: (body: T) => void;
  store: (body: T, still_mine: () => Promise<boolean>) => Promise<"stored" | "skipped" | "account_changed">;
}): Promise<AiDelivery> {
  // 계정을 확인할 수 없으면(null) 같다고 보지 않는다 (PR #56 4차 리뷰)
  const still_mine = async () => {
    const now = await options.who();
    return now !== null && now === options.started_by;
  };
  // 준비하기 전에도 본다 (계정이 이미 바뀌었으면 원본 파일을 읽지 않는다)
  if (!(await still_mine())) return "account_changed";
  const body = await options.prepare();
  // 준비하는 동안 바뀌었을 수 있다: 넣기 바로 앞에서 다시
  if (!(await still_mine())) return "account_changed";
  if (options.on_screen()) {
    options.show(body);
    return "shown";
  }
  return options.store(body, still_mine);
}
