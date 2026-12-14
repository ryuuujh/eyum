// 12/9 박진혁 결정: 라벨 내용은 모두 AI 전송 가능, OpenAI 호출 절약용 번거로운 승인 장치는 기본 적용하지 않는다.
// 승인 판정 함수(check_*·reserve_ai_call)와 그 테스트는 그대로 두고, 라우트가 환경변수 LABELS_AI_APPROVAL_REQUIRED=true일 때만 쓴다.
// ★ 실제 AI 호출은 검증하지 않았다(소스 문자열·환경값 검사).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ai_approval_required} from '../server/ai_access.ts';
const route=f=>readFileSync(new URL(`../../../app/api/labels/${f}/route.ts`,import.meta.url),'utf8');
test('승인 장치는 기본 꺼져 있고 LABELS_AI_APPROVAL_REQUIRED=true일 때만 켜진다',()=>{
 assert.equal(ai_approval_required({}),false);
 for(const v of ['false','1','TRUE','',undefined])assert.equal(ai_approval_required({LABELS_AI_APPROVAL_REQUIRED:v}),false,String(v));
 assert.equal(ai_approval_required({LABELS_AI_APPROVAL_REQUIRED:'true'}),true);
});
test('번역·한국어 뜻·주의 문구 라우트 모두 같은 규칙을 쓴다: 꺼져 있으면 승인 목록·호출 장부를 읽지도 쓰지도 않고, 같은 사이트 요청 확인은 그대로다',()=>{
 for(const [f,check] of [['translate','check_ai_access'],['meaning','check_meaning_access'],['translate_note','check_note_access']]){
  const s=route(f);
  assert.ok(s.includes('const required = ai_approval_required();'),f);
  assert.ok(s.includes('const approvals = required ? load_ai_allowlist() : [];'),`${f} 목록 미사용`);
  assert.ok(s.includes(`required ? ${check}(`)&&s.includes('{ ok: true as const }'),`${f} 판정`);
  assert.ok(s.includes('reserve: () => required ? reserve_ai_call('),`${f} 호출 장부`);
  assert.ok(s.includes('is_same_origin('),`${f} 같은 사이트 확인 유지`);
 }
});
