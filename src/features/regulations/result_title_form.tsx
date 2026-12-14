"use client";

// ‘검토 결과 저장’을 누르면 버튼 아래에 여는 이력 제목 입력(2026-12-09). 기본 제목(result_title.ts default_result_title)을 채워 두고
// 사용자가 고친 뒤 ‘이 제목으로 저장’을 누르거나 Enter로 저장한다. ‘취소’·Esc는 저장하지 않고 닫는다(검토 내용은 그대로).
// 비었거나 너무 길면 저장하지 않고 그 자리에서 알린다. 저장 요청·상태는 화면(regulation_review.tsx)이 맡는다.
// 글자 수는 정리한 값의 코드 포인트 수(result_title.ts result_title_length)로, 제출 검증(clean_result_title)과 같다.
// input에 maxLength를 두지 않는다: maxLength는 UTF-16 단위라 그림 문자(‘🍡’ 2단위)를 120자 전에 잘라 버린다(2026-12-09 후속).
// 넘치는 제목은 자르지 않고 그대로 두어 안내하고, 저장하지 않는다.
import { useEffect, useRef, useState } from "react";
import { clean_result_title, result_title_length, result_title_max } from "./result_title";
import styles from "./regulations.module.css";

export function ResultTitleForm({ id, initial, on_submit, on_cancel }: {
  id: string; initial: string; on_submit: (title: string) => void; on_cancel: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [value, set_value] = useState(initial);
  const [error, set_error] = useState<string | null>(null);
  // 열 때 제목 칸에 초점을 두고 전체를 선택해 바로 고쳐 쓸 수 있게 한다.
  useEffect(() => { input.current?.focus({ preventScroll: true }); input.current?.select(); }, []);
  const length = result_title_length(value);
  const over = length > result_title_max;
  const over_text = `제목은 ${result_title_max}자 이하로 적어 주세요. (${length}/${result_title_max}자)`;

  return <form className={styles.title_form} data-result-title-form aria-labelledby={`${id}_label`}
    onSubmit={(event) => {
      event.preventDefault();
      const title = clean_result_title(value);
      if (!title) { set_error(length ? over_text : "제목을 적어 주세요."); input.current?.focus(); return; }
      on_submit(title);
    }}
    onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); on_cancel(); } }}>
    <label id={`${id}_label`} htmlFor={id}>이력 제목</label>
    <input ref={input} id={id} name="result_title" type="text" value={value} autoComplete="off"
      aria-invalid={error || over ? true : undefined} aria-describedby={`${id}_hint`}
      onChange={(event) => { set_value(event.currentTarget.value); set_error(null); }} />
    <small id={`${id}_hint`} className={error || over ? styles.title_error : undefined} role={error ? "alert" : undefined} data-result-title-hint
      data-result-title-length={length}>
      {error ?? (over ? over_text : `검토 결과 보관함에 이 제목으로 남아요. 저장할 때마다 별도 이력이 돼요. (${length}/${result_title_max}자)`)}
    </small>
    <div className={styles.title_actions}>
      <button type="button" onClick={on_cancel} data-result-title-cancel>취소</button>
      <button type="submit" className={styles.primary} data-result-title-submit>이 제목으로 저장</button>
    </div>
  </form>;
}
