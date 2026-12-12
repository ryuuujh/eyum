# kit: E:YUM 화면 규격 부품

12/11 UI 통일 규격을 코드로 옮긴 공용 부품. 규격 문서: https://claude.ai/artifact/AicdEjSjZkgE9boDkDjSAv

- 위치: `src/components/ui/kit/` (12/11 유정현님 확인)
- 기존 `src/components/ui/` 파일, `globals.css`, 사이드바, 상단 바는 건드리지 않는다.
- 적용 순서: 제품 관리 탭 먼저 → 다른 탭은 각자 기능 작업이 끝난 뒤 순서대로.
- 글꼴 Noto Sans KR 불러오기(@font-face)는 앱 바깥 틀 작업 때 홈 담당과 같이. 그 전엔 `kit_scope_class`가 Noto Sans KR → 지금 글꼴 순서로 지정만 한다.

| 파일 | 부품 |
|---|---|
| tokens.ts | 색 10개, 상태 색, 캘린더 색, 글자 크기, 모서리, 간격, 높이 |
| button.tsx | `Button` (primary, secondary, soft, text, danger / md 40, sm 32), `ButtonLink` |
| status_chip.tsx | `StatusChip` (색 tone 5가지, 문구는 탭이 넘김), `CountPill` |
| field.tsx | `Field`, `TextInput`(unit, invalid), `Select`, `TextArea` |
| menu.tsx | `MenuButton` (내려받기 ▾, 다른 양식 ▾, more로 ⋯) |
| modal.tsx | `KitModal` (sm 440, lg 720), `ConfirmDialog` (danger면 빨간 실행 버튼) |
| page_head.tsx | `PageHead` B안 (pickers → 구분선 → actions) |
| card.tsx | `Card`, `Empty`, `Skeleton` |
| table.tsx | `kit_table` 클래스, `Blank` (빈 값 —) |
| tabs.tsx | `UnderlineTabs` (개수), `Segmented` (보기 전환) |
| toast.tsx | `Toast` (저장 알림) |

## 버튼 이름
파일 받기는 모두 `내려받기 ▾`, 중간 저장은 `임시저장`, 임시저장을 다시 여는 버튼은 `이전 작업`.

## 예
```tsx
<PageHead title="식품 규제" desc="수출국 기준으로 원재료와 첨가물 확인"
  pickers={<><Select className={kit_picker_class}>…</Select><Select className={kit_picker_class}>…</Select></>}
  actions={<><Button>이전 작업</Button><Button kind="primary">검토 시작</Button></>} />
<StatusChip tone="warn" count={3}>확인 필요</StatusChip>
<MenuButton label="내려받기" items={[{ label: '엑셀', desc: 'CI, PL 두 시트', on_select: down_xlsx }, { label: 'PDF', on_select: down_pdf }]} />
```
