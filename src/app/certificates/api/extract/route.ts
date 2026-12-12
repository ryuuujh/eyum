// CoA 전용: 원본 파일에서 글자 읽기 (외부 서비스 사용 안 함)
// POST /certificates/api/extract  (multipart: file)
// → { status: extracted | ocr_required | failed, method, text, note, pages, missing_pages(글자를 못 읽은 PDF 쪽) }
import { NextResponse } from "next/server";
import { check_file, mime_for } from "../../../../features/certificates/coa_files";
import { extract_original } from "../../../../features/certificates/coa_extract_server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "파일을 받지 못했습니다." }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "파일이 없습니다." }, { status: 400 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const problem = check_file(file.name, file.size, bytes.subarray(0, 16), true);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  const result = await extract_original(bytes, mime_for(file.name, true)!);
  return NextResponse.json(result);
}
