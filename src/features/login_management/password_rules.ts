// 비밀번호 바꾸기에서 서버로 보내기 전에 화면이 거르는 입력 규칙 (12/11). 화면 없이 시험할 수 있게 따로 둔다.
export const password_min_length = 8;

export const same_password_text = "지금 비밀번호와 다른 비밀번호 필요";

/** 보내기 전에 화면에서 거르는 입력 오류. 문제가 없으면 빈 글자 */
export function password_input_error(current_password: string, new_password: string, repeated_password: string) {
  if (!current_password) return "지금 비밀번호 입력 필요";
  if (new_password.length < password_min_length) return `새 비밀번호는 ${password_min_length}자 이상`;
  if (new_password !== repeated_password) return "새 비밀번호 두 칸이 서로 다름";
  if (new_password === current_password) return same_password_text;
  return "";
}
