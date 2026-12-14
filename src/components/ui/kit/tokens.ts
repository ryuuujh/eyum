// [공용] 화면 규격 값 (12/11 UI 통일). 규격 문서: https://claude.ai/artifact/AicdEjSjZkgE9boDkDjSAv
// 색·크기를 화면 코드에 직접 적지 말고 여기 값을 쓴다. CSS에서는 kit.module.css의 var(--kit_*)를 쓴다.

export const kit_color = {
  outer_bg: '#dedfde',     // 화면 가장자리
  inner_bg: '#f1f2f1',     // 카드 뒤, 개수 알약, 연한 버튼
  card: '#ffffff',
  line: '#eceeed',         // 표 줄, 카드 안 나눔
  border: '#dcdedc',       // 입력 칸, 흰 버튼
  text: '#1c211f',
  text_sub: '#5d6461',     // 설명, 표 머리
  text_faint: '#9aa09c',   // 빈 값, 안내 예시
  accent: '#38643f',       // 주 버튼, 선택, 링크
  accent_tint: '#e6efe7',  // 선택된 줄, 완료 칩
  danger: '#a3382c',       // 삭제 확인 버튼
  danger_hover: '#8e3b31',
} as const;

/** 상태 색 4개 + 없음. 칩 문구는 각 탭이 넘긴다 (StatusChip). */
export const kit_tone = {
  done: { bg: '#e6efe7', fg: '#2f5b3a' },   // 확인됨, 저장됨, 완료
  warn: { bg: '#f6ead0', fg: '#7a5a12' },   // 확인 필요, 기다리는 중, 임시저장
  error: { bg: '#fcecec', fg: '#a3382c' },  // 빠짐, 저장 막힘, 실패
  info: { bg: '#e8eef6', fg: '#3b5a85' },   // 참고, 자동 감지
  none: { bg: '#f1f2f1', fg: '#5d6461' },   // 해당 없음, 보관됨
} as const;
export type KitTone = keyof typeof kit_tone;

/** 홈 캘린더 일정 색 (출장은 대시보드 초록을 쓰지 않음) */
export const kit_calendar = {
  meeting: { bg: '#e6efe7', fg: '#1c211f' },
  deadline: { bg: '#fcecec', fg: '#8e3b31' },
  trip: { bg: '#dde6ee', fg: '#2f4560', dot: '#8ea6bd' },
  consult: { bg: '#7d977f', fg: '#1c211f' },
  fair: { bg: '#bccbbd', fg: '#1c211f' },
  sunday: '#a9553c',
  saturday: '#4a6ea8',
  now_line: '#b2453f',
  alarm: '#c96f5e',
} as const;

/** 글자 크기 6단계 (px) */
export const kit_text = { title: 22, section: 16, body: 14, table: 13, small: 12, th: 12 } as const;
/** 모서리 (px) */
export const kit_radius = { card: 24, box: 14, input: 10, chip: 6, pill: 999 } as const;
/** 간격 (px) */
export const kit_space = { card_y: 18, card_x: 20, between_cards: 18, head_to_body: 12, between_buttons: 8, screen_edge: 28 } as const;
/** 높이 (px) */
export const kit_height = { button: 40, button_sm: 32, input: 38, table_row: 56, menu_item: 36 } as const;
