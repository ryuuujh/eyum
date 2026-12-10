// 12/10 PR #53 후속(유정현 검토): 미리보기 하단 상태 줄의 "저장 가능" 조건 안내.
// 저장 DB 미적용·권한 없음·연결 실패·로그인 필요처럼 저장 자체를 할 수 없는 상태(can_save=false)에서는 "입력하면 저장 가능"·"임시저장 가능"이라고 알리지 않는다.
// 이때 저장 불가 사유는 저장소 안내(store_readiness.store_notice)가 따로 보여 주고, 입력 누락·오류는 저장 가능 여부와 무관한 사실만 남긴다.
// 저장 가능 상태(can_save=true)의 문구는 기존과 같다. 이 함수는 안내 문구만 만들며 저장 버튼 활성 조건·최종 저장 차단 판정은 바꾸지 않는다.
// works_notice: 저장소 안내(미적용·권한·로그인·연결 실패·상태 확인 불가). 비어 있지 않으면 저장 성공을 약속하는 문구를 쓰지 않는다(연결 실패·확인 불가는 저장 시도는 가능하지만 "입력하면 저장 가능"이라고 알리지 않음).
export type SaveHintInput = { can_save: boolean; works_notice?: string; selected: boolean; missing: number; input_errors: number; final_gate: number };
export function save_hint(i: SaveHintInput): string {
  if (!i.selected) return '';
  if (i.can_save && !i.works_notice) {
    if (i.missing) return `빨간 칸 ${i.missing}개 입력 시 저장 가능`;
    if (i.input_errors) return `라벨 필수 사항 입력 오류 ${i.input_errors}건 수정 시 저장 가능`;
    if (i.final_gate) return `최종 저장 전 해결 항목 ${i.final_gate}종 · 임시저장 가능`;
    return '';
  }
  if (i.missing) return `빨간 칸 ${i.missing}개 미입력`;
  if (i.input_errors) return `라벨 필수 사항 입력 오류 ${i.input_errors}건`;
  return '';
}
