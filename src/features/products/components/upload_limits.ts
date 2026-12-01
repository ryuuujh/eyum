// 서버로 한 번에 보낼 수 있는 크기는 약 1MB다. 넘으면 올리기 전에 알려 준다
export const MAX_UPLOAD_BYTES = 900_000;
export const TOO_BIG = '파일이 너무 커요(약 1MB까지). 필요한 부분만 남기거나 글로 붙여 넣어 주세요.';
export const READ_FAILED = '읽는 중 문제가 생겼어요. 잠시 뒤에 다시 해 주세요.';
