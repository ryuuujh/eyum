// ③ 체크리스트의 서류별 증빙 첨부(2026-12-07). 로그인 사용자가 서류에 파일을 올리고 다시 연다.
//   - 연결 단위는 ‘준비 완료’ 체크와 같은 항목·기록이다(ready_checks.ts ready_items). CI·PL 같은 행 단위 서류는 행 ID, 한 규칙의 여러 서류는
//     ‘행 ID:서류 ID’, 대상 구성품·봉지가 정해지는 서류는 대상 범위까지 붙은 기록(‘키@범위’)이다. 그래서 ‘소스 A 원료 원산지’에 올린 파일은
//     대상이 ‘소스 A·B’로 바뀌면 기록이 달라 그 서류의 증빙으로 보이지 않는다. 대상을 구별할 수 없는 서류에는 첨부 칸이 없다.
//   - 제품(제품코드)·국가(SG·FR)·기록이 모두 같아야 같은 서류의 증빙이다. 같은 이름의 서류라도 제품·국가·대상이 다르면 섞이지 않는다.
//   - 첨부와 ‘준비 완료’ 체크는 독립이다. 파일을 올려도 체크하지 않고, 체크·해제해도 파일은 그대로다. 규제 판정도 바꾸지 않는다.
//   - 파일은 지우거나 덮어쓰지 않는다(교체 = 새 파일 한 건 추가). 지금 증빙은 같은 기록에 마지막으로 올린 파일이다.
//     ‘검토 결과 저장’은 그 순간의 증빙 파일 ID를 스냅샷에 남기므로, 이후 교체해도 이력은 당시 파일을 연다.
//   - 저장 위치: 비공개 Storage 버킷 regulation_evidence의 ‘<로그인 사용자 ID>/<파일 ID>’, 연결 정보는 regulation_evidence_files
//     (마이그레이션 20261207000300). 본인 계정만 읽고 올린다. 원래 파일명은 화면 표시용으로만 남기고 저장 경로에는 쓰지 않는다.
import type { Country } from "@/lib/workspace_navigation";

export type EvidenceRef = { id: string; name: string; archive?: true };
export type EvidenceFile = {
  detached?: boolean;
  id: string; product_code: string; country: Country["code"];
  // doc_key: 행·서류 식별자(ready_key), entry: 대상 범위까지 붙은 기록(체크와 같은 값)
  doc_key: string; entry: string;
  file_name: string; mime_type: string; size: number; created_at: string;
};

// 올릴 수 있는 파일(버킷 설정과 같게 둔다). 증빙으로 흔한 PDF·이미지·엑셀·워드.
export const evidence_types: Record<string, string> = {
  "application/pdf": "PDF",
  "image/png": "PNG",
  "image/jpeg": "JPG",
  "image/webp": "WEBP",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "XLSX",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "DOCX",
};
const extension_types: Record<string, string> = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};
export const evidence_max_bytes = 10 * 1024 * 1024;
export const evidence_accept = Object.keys(evidence_types).join(",");

// 화면 표시용 파일명: 경로·제어 문자를 빼고 200자로 자른다.
export function clean_file_name(name: string) {
  const base = name.split(/[\\/]/).pop() ?? "";
  const text = base.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return (text || "증빙 파일").slice(0, 200);
}

// 올리기 전 검사. 형식은 브라우저가 알려 준 MIME, 없으면 확장자로 정한다.
export function check_evidence_file(file: { name: string; size: number; type?: string }):
  { ok: true; name: string; type: string } | { ok: false; message: string } {
  const name = clean_file_name(file.name);
  const extension = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  const type = file.type && evidence_types[file.type] ? file.type : extension_types[extension];
  if (!type) return { ok: false, message: "PDF·이미지(PNG·JPG·WEBP)·엑셀·워드 파일만 올릴 수 있어요." };
  if (file.size <= 0) return { ok: false, message: "빈 파일은 올릴 수 없어요." };
  if (file.size > evidence_max_bytes) return { ok: false, message: "10MB 이하 파일만 올릴 수 있어요." };
  return { ok: true, name, type };
}

// 한 제품·국가의 지금 증빙: 기록(entry)마다 마지막으로 올린 파일. 다른 제품·국가의 파일은 넣지 않는다.
export function current_evidence(files: readonly EvidenceFile[], product_code: string, country: Country["code"]): Map<string, EvidenceRef> {
  const latest = new Map<string, EvidenceFile>();
  for (const file of files) {
    if (file.product_code !== product_code || file.country !== country) continue;
    const old = latest.get(file.entry);
    if (!old || old.created_at < file.created_at || (old.created_at === file.created_at && old.id < file.id)) latest.set(file.entry, file);
  }
  // 최신 파일을 먼저 정해야 삭제 뒤에 이전 판이 다시 나타나지 않는다.
  const current = new Map<string, EvidenceRef>();
  for (const [entry, file] of latest) {
    if (!file.detached) current.set(entry, { id: file.id, name: file.file_name });
  }
  return current;
}

