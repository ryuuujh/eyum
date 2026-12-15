// CoA 전용: AI(OpenAI) 처리. 키는 서버 환경변수에만 있다.
// GET  /certificates/api/ai                → { enabled, provider, model, reason }
// POST /certificates/api/ai  (multipart)
//   action=detect    text              → { language }
//   action=ocr       file              → { text }
//   action=translate text 또는 file, source, target → { blocks, model, source_language } (source_language: AI가 판단한 원문 언어, 모르면 "unknown").
//                                                     서명·직인 자리(marks)는 2026-12-11 자동 서명 옮기기를 빼며 함께 뺐다
//   action=gloss     texts(JSON 문자열 배열) → { korean } (번역문의 한국어 뜻, 같은 순서. 번역본 [한국어 뜻 표시]를 켤 때만)
// 담당자가 [AI 번역]을 누를 때만 호출한다. 화면에서 [취소]하면 요청이 끊기고 OpenAI 호출도 함께 멈춘다. 원문 내용은 서버 기록에 남기지 않는다.
import { NextResponse } from "next/server";
import { db, request_access_token } from "@/features/products/data";
import { deployment_user_allowed } from "@/features/login_management/demo_access";
import { AiUnavailableError, ai_model, ai_status, detect_language_ai, gloss_korean, gloss_limits, ocr_document, translate_document } from "../../../../features/certificates/coa_ai_server";
import { ai_readable_mimes, check_file, mime_for } from "../../../../features/certificates/coa_files";
import { is_known_language } from "../../../../features/certificates/coa_languages";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const headers = { "Cache-Control": "private, no-store" };
const login_required = { status: 401, message: "로그인한 뒤 다시 시도해 주세요." };
const auth_unavailable = { status: 503, message: "로그인 상태를 확인하지 못했습니다. 잠시 뒤 다시 시도해 주세요." };

// CoA 보관함과 같은 팀원 기준을 적용한다. 제품 편집 권한이나 예시 모드만으로는 AI를 사용할 수 없다.
async function check_coa_access() {
  const token = await request_access_token();
  if (!token) return login_required;
  try {
    const client = db();
    if (!client) return auth_unavailable;
    const { data, error } = await client.auth.getUser(token);
    if (error) {
      const status = error.status;
      return status && status >= 400 && status < 500 && status !== 408 && status !== 429
        ? login_required : auth_unavailable;
    }
    if (!data.user?.id || data.user.is_anonymous) return login_required;
    if (!deployment_user_allowed(data.user.id) || data.user.app_metadata?.eyum_member !== true) {
      return { status: 403, message: "혜윰 팀원 계정으로만 CoA AI를 사용할 수 있습니다." };
    }
    return null;
  } catch {
    return auth_unavailable;
  }
}

export async function GET() {
  const denied = await check_coa_access();
  if (denied) {
    return NextResponse.json({ enabled: false, model: "", reason: denied.message }, { status: denied.status, headers });
  }
  return NextResponse.json(ai_status(), { headers });
}

const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status, headers });

async function read_file(form: FormData) {
  const file = form.get("file");
  if (!(file instanceof File)) return null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const problem = check_file(file.name, file.size, bytes.subarray(0, 16), true);
  if (problem) throw new Error(problem);
  const mime = mime_for(file.name, true)!;
  if (!ai_readable_mimes.includes(mime)) throw new Error("AI가 직접 읽을 수 있는 파일은 PDF·이미지뿐입니다.");
  return { bytes, mime };
}

export async function POST(request: Request) {
  // 프록시 뒤의 내부 주소가 브라우저 주소와 다를 수 있어 브라우저의 출처 판정을 우선한다.
  const site = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  if (site ? site !== "same-origin" : origin && origin !== new URL(request.url).origin) {
    return fail("허용되지 않은 출처의 요청입니다.", 403);
  }
  const denied = await check_coa_access();
  if (denied) return fail(denied.message, denied.status);
  const status = ai_status();
  if (!status.enabled) return fail(status.reason ?? "AI를 사용할 수 없습니다.", 503);
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail("요청을 읽지 못했습니다.");
  }
  const action = String(form.get("action") ?? "");
  const text = typeof form.get("text") === "string" ? String(form.get("text")).slice(0, 200_000) : "";
  try {
    if (action === "detect") {
      if (!text.trim()) return fail("판단할 원문이 없습니다.");
      return NextResponse.json({ language: await detect_language_ai(text) }, { headers });
    }
    if (action === "ocr") {
      const file = await read_file(form);
      if (!file) return fail("글자를 인식할 파일이 없습니다.");
      return NextResponse.json({ text: await ocr_document(file.bytes, file.mime) }, { headers });
    }
    if (action === "translate") {
      const source = String(form.get("source") ?? "unknown");
      const target = String(form.get("target") ?? "");
      // 언어: 목록의 언어 또는 [+ 언어 추가]에서 이름을 직접 적은 언어(x:이름, 글자만)
      if (!is_known_language(target)) return fail("번역 언어를 골라 주세요.");
      if (source !== "unknown" && !is_known_language(source)) return fail("원본 언어가 올바르지 않습니다.");
      // 글자와 원본 파일이 같이 오면(글자를 읽은 PDF) 글은 글자로, 모양은 파일로 본다
      const file = await read_file(form);
      if (!text.trim() && !file) return fail("번역할 원문이 없습니다.");
      const { blocks, source_language } = await translate_document({ text: text.trim() || null, file, source, target }, request.signal);
      return NextResponse.json({ blocks, model: ai_model, source_language }, { headers });
    }
    if (action === "gloss") {
      // 번역문 → 한국어 뜻 (검수 참고용). texts: 문자열 배열(JSON)
      let texts: unknown;
      try {
        texts = JSON.parse(String(form.get("texts") ?? "[]"));
      } catch {
        return fail("요청을 읽지 못했습니다.");
      }
      if (!Array.isArray(texts) || !texts.length || !texts.every((item) => typeof item === "string")) return fail("한국어로 옮길 번역문이 없습니다.");
      const list = texts as string[];
      if (list.length > gloss_limits.items || list.reduce((sum, item) => sum + item.length, 0) > gloss_limits.chars) return fail("번역문이 너무 길어 한 번에 옮길 수 없습니다.");
      // 번역문의 언어 (같은 글자라도 언어마다 뜻이 다르다: 프랑스어 pain = 빵, 영어 pain = 통증)
      const lang = String(form.get("lang") ?? "");
      if (!is_known_language(lang)) return fail("번역문의 언어가 올바르지 않습니다.");
      return NextResponse.json({ korean: await gloss_korean(list, lang, request.signal) }, { headers });
    }
    return fail("알 수 없는 요청입니다.");
  } catch (error) {
    if (error instanceof AiUnavailableError) return fail(error.message, 503);
    const message = error instanceof Error ? error.message : "AI 처리 중 오류가 났습니다.";
    return fail(message.slice(0, 300), 502);
  }
}
