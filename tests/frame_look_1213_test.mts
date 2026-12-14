// 공통 틀 겉모양 변경(2026-12-13)이 각 탭이 기대는 약속을 깨지 않는지 확인한다.
// 탭들이 쓰는 것: 위 줄 높이 4.25rem, 오른쪽 자리 #top_bar_tools, 클래스 이름(.top_bar · .country_picker · .main_content), HOME의 사이드바 폭 계산.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const css = read("src/app/globals.css");
const frame = read("src/components/dashboard_frame.tsx");

test("위 줄: 높이 값과 탭이 버튼을 끼워 넣는 자리는 그대로", () => {
  assert.match(css, /\.top_bar \{[^}]*min-height: 4\.25rem;/);
  assert.match(frame, /"own" \? <div id="top_bar_tools" \/>/);
  assert.match(frame, /<header className="top_bar"/);
  assert.match(frame, /<CountrySelect country_code=\{country\?\.code\} \/>/);
  assert.match(frame, /className="sidebar_account_row">\s*<SidebarAccount \/>\s*<NoticesBell \/>/);
  assert.match(frame, /<main id="main_content" className="main_content">/);
});

test("사이드바: '수출국 · 나라' 줄은 없고 메뉴 주소의 국가 값은 그대로 넘긴다", () => {
  assert.doesNotMatch(frame, /className="menu_heading"/);
  assert.match(frame, /workspace_href\(`\/\$\{feature\.slug\}`, country\)/);
});

test("HOME 화면 맞춤 계산의 사이드바 폭이 공통 틀의 열 폭과 같다", () => {
  const columns = [...css.matchAll(/\.app_shell \{[^}]*grid-template-columns: ([\d.]+)rem minmax\(0, 1fr\);/g)].map((match) => match[1]);
  const open_rem = /const sidebar_open_rem = ([\d.]+);/.exec(read("src/features/home/home_dashboard.tsx"))?.[1];
  assert.equal(open_rem, columns.at(-1));
});

test("좁은 화면 규칙이 새 모양 규칙보다 뒤에 있다 (좁은 화면에서는 전과 같은 배치)", () => {
  assert.ok(css.indexOf("@media (max-width: 800px)") > css.indexOf("공통 틀 겉모양: HOME 규격"));
});
