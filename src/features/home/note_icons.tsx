// 메모 줄 동작 아이콘 (해결 완료·되돌리기·수정·삭제). HOME 특이사항 메모(notes_card.tsx)와 각 탭 메모 창(tab_note_button.tsx)이 함께 쓴다.
// 글자 대신 아이콘, 이름은 마우스를 올리면(title) 보인다.
const icon_paths = {
  resolve: "M5 12.5l4.5 4.5L19 7.5",
  reopen: "M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5",
  edit: "M4 20h4L18.5 9.5l-4-4L4 16v4zM13.5 6.5l4 4",
  remove: "M4 7h16M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5M10 11v5M14 11v5",
};

export function NoteIcon({ name, size = 15 }: { name: keyof typeof icon_paths; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={icon_paths[name]} />
    </svg>
  );
}
