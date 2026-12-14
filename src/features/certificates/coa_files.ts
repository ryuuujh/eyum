// CoA 원본 파일 형식·크기 규칙 (브라우저·서버 공용).

export const max_file_bytes = 20 * 1024 * 1024;
export const docx_mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const xlsx_mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** 새로 올릴 수 있는 원본 형식: PDF·Word·엑셀·PNG·JPG (2026-12-11 담당자 요청 — TXT·CSV·WEBP는 새로 올리지 않음) */
export const original_types: Record<string, string[]> = {
  "application/pdf": [".pdf"],
  [docx_mime]: [".docx"],
  [xlsx_mime]: [".xlsx"],
  "image/png": [".png"],
  "image/jpeg": [".jpg", ".jpeg"],
};
/** 예전에 올려 둔 원본만 계속 열고 번역할 수 있는 형식 (새로 올리기는 막음) */
const legacy_types: Record<string, string[]> = {
  "image/webp": [".webp"],
  "text/plain": [".txt"],
  "text/csv": [".csv"],
};

export const original_accept = Object.values(original_types).flat().join(",");

/** AI가 파일을 직접 볼 수 있는 형식 (스캔본 글자 인식) */
export const ai_readable_mimes = ["application/pdf", "image/png", "image/jpeg", "image/webp"];
export const is_image_mime = (mime: string) => mime.startsWith("image/");

function ext_of(name: string) {
  const index = name.lastIndexOf(".");
  return index < 0 ? "" : name.slice(index).toLowerCase();
}

/** 파일 이름 → 형식. legacy: 예전 형식(TXT·CSV·WEBP)도 인정 (이미 저장된 원본을 서버에서 다시 읽거나 번역할 때) */
export function mime_for(name: string, legacy = false) {
  const ext = ext_of(name);
  const types = legacy ? { ...original_types, ...legacy_types } : original_types;
  return Object.keys(types).find((mime) => types[mime].includes(ext)) ?? null;
}

const magic: Record<string, (bytes: Uint8Array) => boolean> = {
  "application/pdf": (b) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46,
  "image/png": (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  "image/jpeg": (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  "image/webp": (b) => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45,
  [docx_mime]: (b) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04,
  [xlsx_mime]: (b) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04,
  "text/plain": (b) => !b.some((x) => x === 0),
  "text/csv": (b) => !b.some((x) => x === 0),
};

/** 확장자·크기·실제 내용이 맞는지. 문제가 없으면 null, 있으면 안내 문구 */
export function check_file(name: string, size: number, head: Uint8Array, legacy = false): string | null {
  const mime = mime_for(name, legacy);
  if (!mime) {
    const ext = ext_of(name);
    if (ext === ".doc" || ext === ".xls") return "예전 Word·Excel 형식(.doc·.xls)은 지원하지 않습니다. .docx·.xlsx 또는 PDF로 저장해 올려 주세요.";
    return "PDF, Word(.docx), Excel(.xlsx), PNG, JPG 파일만 올릴 수 있습니다.";
  }
  if (size === 0) return "빈 파일입니다.";
  if (size > max_file_bytes) return "파일 크기는 20MB 이하여야 합니다.";
  if (!magic[mime](head)) return "파일 내용이 확장자와 맞지 않습니다. 손상되었거나 다른 형식의 파일입니다.";
  return null;
}

export function format_bytes(size: number) {
  if (size < 1024) return `${size}B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)}KB`;
  return `${(size / 1024 / 1024).toFixed(1)}MB`;
}

/** 파일 이름에서 확장자를 뺀 이름 (성적서 이름 기본값) */
export const base_name = (name: string) => name.replace(/\.[^.]+$/, "");
