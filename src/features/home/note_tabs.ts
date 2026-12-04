// 메모를 쓸 수 있는 탭 (HOME 제외). 사이드바 메뉴(workspace_navigation features)의 이름을 그대로 쓴다.
// 탭에서 쓴 메모는 HOME 특이사항 메모의 초록 칩(관련 업무 자리)에 이 이름이 보인다.
import { features } from "../../lib/workspace_navigation";

/** 메모 아이콘을 두지 않는 화면: 내 계정(로그인) */
const excluded = new Set(["login_management"]);

export const note_tabs: Record<string, string> = Object.fromEntries(
  features.filter((feature) => !excluded.has(feature.slug)).map((feature) => [feature.slug, feature.title]),
);

export const is_note_tab = (value: unknown): value is string => typeof value === "string" && value in note_tabs;

/** 화면 주소(/products/hs_data 등)의 첫 칸으로 탭을 찾는다. HOME(/)·내 계정·모르는 주소면 null */
export function note_tab_of(pathname: string | null): string | null {
  const slug = (pathname ?? "").split("/")[1] ?? "";
  return is_note_tab(slug) ? slug : null;
}
