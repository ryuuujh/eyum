// 서버로 한 번에 보낼 수 있는 크기는 약 1MB다. 넘으면 올리기 전에 알려 준다
export const MAX_UPLOAD_BYTES = 900_000;
export const TOO_BIG = '파일 크기 초과(약 1MB까지). 필요한 부분만 남기거나 글로 붙여 넣기';
export const READ_FAILED = '읽기 오류. 잠시 후 다시 시도';
