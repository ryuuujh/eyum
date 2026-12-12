// [지금은 쓰이지 않음 — 2026-12-13 담당자 요청으로 보관함에서 '수정' 낱말을 뺐다. 이 파일과 tests/coa_edit_mark_test.mts는 지워도 된다]
// 보관함 번역본 줄의 '수정' 표시 기준 (2026-12-13 담당자 요청).
// 임시저장 단계에서 고친 것은 작업의 일부라 '수정'으로 보이지 않고,
// 검수 완료한 번역본의 번역 내용이 바뀌었을 때만 보인다.
//  - 팀 보관함은 DB가 번역 칸이 바뀔 때마다 edited_at을 적는다(임시저장본을 고칠 때도). 그래서 저장할 때가 아니라 보일 때 가린다.
//  - 임시저장본을 검수 완료하면: 내용 저장(edited_at)이 먼저, 검수 완료(approved_at)가 뒤 → 표시 없음.
//  - 검수 완료한 번역본을 고쳐 다시 검수 완료하면: 두 시각이 같다 → 표시.
//  - 검수 완료 뒤 고쳐서 재검수 필요로 저장하면(브라우저 보관함): edited_at이 뒤 → 표시.

type Marked = { edited_at?: string | null; approved_at: string | null };

/** '수정 날짜·시각'을 보일지: 검수 완료한 적이 있고, 마지막 내용 수정이 마지막 검수 완료와 같은 때이거나 그 뒤일 때만 */
export function shows_edited(translation: Marked) {
  if (!translation.edited_at || !translation.approved_at) return false;
  const edited = Date.parse(translation.edited_at);
  const approved = Date.parse(translation.approved_at);
  return Number.isFinite(edited) && Number.isFinite(approved) && edited >= approved;
}
