// 2026-12-11(최유진): 툴팁(role=tooltip)이 화면 오른쪽 밖으로 넘치면 넘친 만큼 왼쪽으로 당긴다(화면 왼쪽 8px 안쪽까지만).
// 생산 정보 ⓘ(production_form)와 라벨 미리보기 한국어 뜻 툴팁(label_sheet)이 함께 쓴다. 툴팁은 보일 때만 자리를 차지한다(labels.module.css .tip display: none).
export const fit_tip = (el: HTMLElement) => {
  const t = el.querySelector<HTMLElement>(':scope > [role="tooltip"]') ?? el.querySelector<HTMLElement>('[role="tooltip"]');
  if (!t) return;
  t.style.left = '';
  const r = t.getBoundingClientRect(), over = r.right - (document.documentElement.clientWidth - 8);
  if (over > 0) t.style.left = `${-Math.min(over, Math.max(0, r.left - 8))}px`;
};

// 미리보기처럼 툴팁이 많은 영역: 마우스·초점이 들어온 요소에서 위로 올라가며 툴팁을 직접 가진 가장 가까운 요소를 찾아 맞춘다.
export const fit_tip_at = (target: EventTarget | null, root: HTMLElement) => {
  for (let el = target instanceof HTMLElement ? target : null; el && el !== root; el = el.parentElement) {
    if (el.querySelector(':scope > [role="tooltip"]')) { fit_tip(el); return; }
  }
};
