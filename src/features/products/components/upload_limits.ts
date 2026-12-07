export const MAX_UPLOAD_BYTES = 4_000_000;
export const FILE_ACCEPT = '.pdf,.docx,.xlsx,.csv,.txt,.eml,.md,.html,.htm';
export const IMAGE_GUIDANCE = '사진과 스캔본은 이 화면에서 글자를 인식할 수 없습니다. 민감정보를 가릴 수 있도록 텍스트를 복사해 붙여 넣거나, 글자를 선택할 수 있는 PDF로 올려 주세요.';
export const TOO_BIG = '파일은 한 개당 4MB까지 올릴 수 있습니다. 필요한 부분만 남기거나 글로 붙여 넣어 주세요.';
export const READ_FAILED = '읽기 오류. 잠시 후 다시 시도';

export function material_file_issue(file: Pick<File, 'name' | 'size' | 'type'>) {
  const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
  if (file.type.startsWith('image/') || /^\.(?:png|jpe?g|webp|heic|heif|gif|bmp|tiff?|avif|svg)$/i.test(extension)) return IMAGE_GUIDANCE;
  if (extension === '.doc') return '이전 Word 형식(.doc)입니다. Word에서 .docx 또는 글자를 선택할 수 있는 PDF로 저장해 올려 주세요.';
  if (!FILE_ACCEPT.split(',').includes(extension)) return 'PDF·Word(.docx)·엑셀(.xlsx)·HTML·글 파일을 올려 주세요.';
  if (file.size === 0) return '빈 파일입니다. 내용이 있는 자료를 올려 주세요.';
  if (file.size > MAX_UPLOAD_BYTES) return TOO_BIG;
}
