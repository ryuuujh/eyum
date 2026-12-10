-- 식품 규제 탭: 저장한 검토 결과에 사용자가 정한 이력 제목(2026-12-09).
-- ‘검토 결과 저장’을 누르면 화면이 ‘제품명 · 수출국명 · 저장일’을 기본값으로 채우고, 사용자가 고친 제목을 저장한다.
-- 이 칸이 생기기 전에 저장한 결과는 null이고, 화면이 같은 형식으로 저장 시각의 날짜를 넣어 보인다(기존 행은 바꾸지 않는다).
-- 결과는 지금처럼 읽기·추가만 한다(제목 고치기 없음 → 저장 당시 제목 그대로). 소유자·RLS·트리거는 기존 그대로다.
alter table public.regulation_review_results
  add column title text check (title is null or (char_length(title) between 1 and 120 and title = btrim(title)));

grant insert (title) on public.regulation_review_results to authenticated;
