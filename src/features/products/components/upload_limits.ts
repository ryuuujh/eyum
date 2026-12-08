// 12/7 채채: 실제 기업 파일이 10MB 정도라 4MB → 10MB (next.config.mjs serverActions.bodySizeLimit도 함께)
export const MAX_UPLOAD_BYTES = 10_000_000;
export const FILE_ACCEPT = '.pdf,.docx,.xlsx,.csv,.txt,.eml,.md,.html,.htm,.png,.jpg,.jpeg,.webp';
export const IMAGE_GUIDANCE = '사진(png · jpg · webp)과 스캔 PDF는 AI가 글자를 받아 적습니다. 다른 형식의 사진은 글을 복사해 붙여 넣어 주세요.';
/** 사진 · 스캔본을 AI로 보내기 전 안내 (12/7 채채 결정: AI가 이미지를 직접 읽기) */
// 12/7 채채: 전개도 · 라벨에 인쇄된 제조원 주소 · 상담실 번호는 시중에 나가는 공개 정보 → 사진은 '포장에 인쇄된 자료만'으로 안내
export const IMAGE_SEND_NOTICE = '사진 · 스캔본은 이미지 그대로 AI(OpenAI)로 보내 글자를 받아 적습니다. 전개도 · 라벨 · 영양성분표처럼 포장에 인쇄되는 자료만 올려 주세요. 배합비가 든 사양서, 단가표, 담당자 연락처가 적힌 내부 문서 사진은 올리지 마세요.';
/** AI가 받아 적은 글 확인 안내 */
export const IMAGE_READ_NOTE = '사진에서 AI가 받아 적은 글입니다. 숫자 · 단위가 원본과 같은지 대조한 뒤 보내 주세요. [판독 불가]는 원본에서 직접 확인이 필요한 곳입니다.';
const READABLE_IMAGE = /^\.(?:png|jpe?g|webp)$/i;
export const is_image_file = (file: Pick<File, 'name'>) => READABLE_IMAGE.test(file.name.slice(file.name.lastIndexOf('.')));
export const TOO_BIG = '파일은 한 개당 10MB까지 올릴 수 있습니다. 필요한 부분만 남기거나 글로 붙여 넣어 주세요.';
export const MAX_IMAGE_BYTES = 30_000_000;
export const IMAGE_TOO_BIG = '사진은 한 장당 30MB까지 올릴 수 있습니다.';
export const READ_FAILED = '읽기 오류. 잠시 후 다시 시도';

export function material_file_issue(file: Pick<File, 'name' | 'size' | 'type'>) {
  const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
  if (!READABLE_IMAGE.test(extension) && (file.type.startsWith('image/') || /^\.(?:heic|heif|gif|bmp|tiff?|avif|svg)$/i.test(extension))) return IMAGE_GUIDANCE;
  if (extension === '.doc') return '이전 Word 형식(.doc)입니다. Word에서 .docx 또는 글자를 선택할 수 있는 PDF로 저장해 올려 주세요.';
  if (!FILE_ACCEPT.split(',').includes(extension)) return 'PDF·Word(.docx)·엑셀(.xlsx)·HTML·글 파일·사진(png·jpg·webp)을 올려 주세요.';
  if (file.size === 0) return '빈 파일입니다. 내용이 있는 자료를 올려 주세요.';
  // 사진은 보내기 전에 브라우저에서 줄이므로(shrink_image) 원본은 30MB까지 받는다
  if (READABLE_IMAGE.test(extension) ? file.size > MAX_IMAGE_BYTES : file.size > MAX_UPLOAD_BYTES) return READABLE_IMAGE.test(extension) ? IMAGE_TOO_BIG : TOO_BIG;
}
