// 두 언어로 나란히 찍힌 같은 줄 합치기 (merge_twin_lines)
import assert from "node:assert/strict";
import test from "node:test";
import { merge_twin_lines, verify_pair, type DocBlock } from "../src/features/certificates/coa_document.ts";

const line = (id: string, kind: "title" | "heading" | "paragraph", source: string, target: string, more: Partial<DocBlock> = {}): DocBlock => ({ id, kind, source, target, ...more }) as DocBlock;

test("번역이 같은 이어진 두 줄(원문은 다름)은 앞 칸 하나로 합치고 원문은 두 줄로 남긴다", () => {
  const out = merge_twin_lines([line("b1", "title", "PHIẾU KẾT QUẢ KIỂM NGHIỆM", "TEST REPORT"), line("b2", "paragraph", "TEST REPORT", "Test  report"), line("b3", "paragraph", "Số: 1", "No: 1")]);
  assert.equal(out.length, 2);
  assert.equal(out[0].id, "b1");
  assert.equal(out[0].kind, "title");
  assert.equal(out[0].kind !== "table" && out[0].source, "PHIẾU KẾT QUẢ KIỂM NGHIỆM\nTEST REPORT");
  assert.equal(out[1].id, "b3");
});

test("합치지 않는 경우: 원문까지 같음, 번역이 다름, 글자 없는 값, 쪽이 갈림, 표", () => {
  const same_source = [line("b1", "paragraph", "N/A", "N/A"), line("b2", "paragraph", "N/A", "N/A")];
  assert.equal(merge_twin_lines(same_source), same_source);
  const other = [line("b1", "title", "시험성적서", "Certificate of Analysis"), line("b2", "paragraph", "Certificate of Analysis", "Analysis certificate")];
  assert.equal(merge_twin_lines(other), other);
  const digits = [line("b1", "paragraph", "1 234", "1234"), line("b2", "paragraph", "1234", "1234")];
  assert.equal(merge_twin_lines(digits), digits);
  const valued = [line("b1", "paragraph", "Số: 12", "No: 12"), line("b2", "paragraph", "No: 12", "No: 12")];
  assert.equal(merge_twin_lines(valued), valued);
  const pages = [line("b1", "title", "시험성적서", "Test Report", { page: 1 }), line("b2", "title", "Test Report", "Test Report", { page: 2 })];
  assert.equal(merge_twin_lines(pages), pages);
  const with_table: DocBlock[] = [line("b1", "title", "시험성적서", "Test Report"), { id: "b2", kind: "table", rows: [] }];
  assert.equal(merge_twin_lines(with_table), with_table);
});

test("한 줄에 두 언어로 이어 쓴 원문을 한 번만 옮기면 같은 번호를 두 번 세지 않는다", () => {
  const messages = (source: string, target: string) => verify_pair(source, target).map((issue) => issue.message);
  // 지어낸 각주 줄: 앞 토막(번호 포함)과 뒤 토막의 값이 같고, 번역은 한 번
  assert.deepEqual(messages("4. (*) Phép thử theo ISO/IEC 17025/ Method is accredited with ISO/IEC 17025.", "4. (*) The test is accredited with ISO/IEC 17025."), []);
  assert.deepEqual(messages("2. Hàm lượng chì 0,5 mg/kg/ Lead content 0,5 mg/kg", "2. Lead content 0,5 mg/kg"), []);
  // 번역 값이 틀리면 그대로 알린다
  assert.notDeepEqual(messages("4. (*) Phép thử ISO/IEC 17025/ Method ISO/IEC 17025.", "4. (*) The test ISO/IEC 17026."), []);
  // 두 토막의 값이 다르면 나눠 보지 않는다
  assert.notDeepEqual(messages("2. Hàm lượng chì 0,5 mg/kg/ Lead content 0,6 mg/kg", "2. Lead content 0,5 mg/kg"), []);
  // 글 없는 값 나눔('5 / 5')은 병기가 아니다
  assert.notDeepEqual(messages("Result: 5 / 5", "Result: 5"), []);
  // 앞 토막은 이름표만, 뒤 토막에 이름표 + 값 (지어낸 머리말 줄)
  assert.deepEqual(messages("Điểm tiếp nhận 1/ Service Office 1: Room 12, Street 34", "Service Office 1: Room 12, Street 34"), []);
  assert.notDeepEqual(messages("Điểm tiếp nhận 1/ Service Office 1: Room 12, Street 34", "Service Office 1: Room 12, Street 35"), []);
  assert.deepEqual(messages("Điểm tiếp nhận 1/Service Office 1: Room 12", "Service Office 1: Room 12"), []);
  // AI가 '/'를 마침표로 옮겨 적은 줄: 두 토막의 글자 체계가 다를 때만(베트남어 ↔ 영어)
  assert.deepEqual(messages("4. (*) Phép thử được công nhận theo yêu cầu của ISO/IEC 17025. Method is accredited with ISO/IEC 17025.", "4. (*) The test is accredited with ISO/IEC 17025."), []);
  assert.notDeepEqual(messages("Lead is 0,5 mg/kg. Lead is 0,5 mg/kg again.", "Lead is 0,5 mg/kg."), []);
  // 앞 토막에만 있는 값을 빠뜨리면 알린다
  assert.notDeepEqual(messages("Mẫu 7 chai/ Sample: Room 12", "Sample: Room 12"), []);
  // 두 번 모두 옮긴 번역은 전처럼 통과
  assert.deepEqual(messages("Chì 5 mg/kg / Lead 5 mg/kg", "Lead 5 mg/kg / Lead 5 mg/kg"), []);
});
