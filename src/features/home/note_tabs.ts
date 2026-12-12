// 메모를 쓸 수 있는 탭 (HOME 제외). 사이드바 메뉴(workspace_navigation features)의 이름을 그대로 쓴다.
// 탭에서 쓴 메모는 HOME 특이사항 메모의 초록 칩(관련 업무 자리)에 이 이름이 보인다.
import { features, find_country, workspace_href } from "../../lib/workspace_navigation";

/** 메모 아이콘을 두지 않는 화면: 내 계정(로그인) */
const excluded = new Set(["login_management"]);

export const note_tabs: Record<string, string> = Object.fromEntries(
  features.filter((feature) => !excluded.has(feature.slug)).map((feature) => [feature.slug, feature.title]),
);

export const is_note_tab = (value: unknown): value is string => typeof value === "string" && Object.hasOwn(note_tabs, value);

/**
 * 메모가 속한 탭: 그 탭의 메모 버튼으로 쓴 메모(source_tab) 또는 HOME에서 관련 업무로 탭을 고른 메모(work_category 'tab:…', 2026-12-12).
 * 탭 칩·탭 링크·탭 메모 버튼 숫자·[탭 메모] 거르기가 같이 쓴다. 없으면 null
 */
export function note_tab_of_note(note: { source_tab: string | null; work_category: string }): string | null {
  if (note.source_tab) return note.source_tab;
  const picked = note.work_category.startsWith("tab:") ? note.work_category.slice(4) : "";
  return is_note_tab(picked) ? picked : null;
}

/** 화면 주소(/products/hs_data 등)의 첫 칸으로 탭을 찾는다. HOME(/)·내 계정·모르는 주소면 null */
export function note_tab_of(pathname: string | null): string | null {
  const slug = (pathname ?? "").split("/")[1] ?? "";
  return is_note_tab(slug) ? slug : null;
}

/**
 * HOME에서 메모의 탭 칩을 누를 때 갈 주소. 수출국을 고르는 탭이면 메모를 쓸 때의 수출국(?country=fr)을 그대로 붙인다.
 * 예전 메모처럼 그 값이 없으면 메모의 관련 국가가 수출국(싱가포르·프랑스)일 때 그 국가로 연다.
 */
export function note_tab_href(tab: string, source_country: string | null, country_code: string | null) {
  const feature = features.find((item) => item.slug === tab);
  if (!feature?.country_scoped) return `/${tab}`;
  const country = find_country(source_country ?? undefined) ?? find_country(country_code?.toLowerCase());
  return workspace_href(`/${tab}`, country);
}
