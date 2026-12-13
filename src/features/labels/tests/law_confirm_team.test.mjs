// 2026-12-10 최유진(담당자 결정): ① 법령 확인 기록 팀 공유 ② 실제 부착용 출력은 로그인한 사용자만 ③ FR 기한 뒤 보관 조건 배치.
// 팀 공유 저장소는 모의 DB(tests/helpers/fake_supabase.mjs)로만 검증한다. 실제 공유 DB는 보류한 SQL(db_draft/label_law_confirms.sql, 2026-12-13 자동 적용 대상에서 뺌)을 적용한 뒤 검증 대상이다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {supabase_law_confirm_repository,law_store_message,law_fallback_note} from '../services/supabase_law_confirm_repository.ts';
import {storage_law_repository,law_confirm_status,rules_baseline,law_where_text} from '../services/law_confirm.ts';
import {AccountChangedError} from '../services/work_repository.ts';
import {storage_after_date} from '../services/label_output.ts';
import {create_fake_db} from './helpers/fake_supabase.mjs';
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const mem=()=>{const m=new Map();return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,v)};};
const setup=()=>{const db=create_fake_db();const a=db.client('user-a'),b=db.client('user-b');
 return {db,a,b,repo_a:supabase_law_confirm_repository(a,'user-a',storage_law_repository(mem())),repo_b:supabase_law_confirm_repository(b,'user-b',storage_law_repository(mem()))};};

test('팀 공유: 한 팀원이 남긴 기록을 다른 팀원 PC에서 그대로 보고, 확인 시각은 서버 시각', async()=>{
 const {db,repo_a,repo_b}=setup();
 db.now=()=> '2026-12-10T03:00:00.000Z';
 const empty=await repo_b.load();
 assert.deepEqual([empty.where,empty.records,empty.note],['team',{},null]);
 const rec=await repo_a.save('fr','  최유진  ');
 assert.deepEqual(rec,{country:'fr',by:'최유진',at:'2026-12-10T03:00:00.000Z',baseline:rules_baseline.id});
 const seen=await repo_b.load();
 assert.deepEqual(seen.records.fr,rec,'다른 팀원에게 같은 기록');
 assert.equal(seen.records.sg,undefined,'나라별로 따로');
 assert.equal(law_confirm_status(seen.records.fr,'fr',new Date('2026-12-11T00:00:00Z')).fresh,true);
 assert.equal(db.label_law_confirms[0].confirmed_by,'user-a','기록 계정은 서버가 채움');
});

test('팀 공유: 나라별 가장 최근 기록으로 판단하고 이전 기록은 지우지 않는다', async()=>{
 const {db,repo_a,repo_b}=setup();
 db.now=()=> '2026-11-01T00:00:00.000Z'; await repo_a.save('sg','가');
 db.now=()=> '2026-12-10T00:00:00.000Z'; await repo_b.save('sg','나');
 const r=await repo_a.load();
 assert.equal(r.records.sg.by,'나');
 assert.equal(db.label_law_confirms.length,2,'이력 보존');
});

test('팀 공유: 팀원이 아니면 기록이 보이지 않고 저장도 거절(브라우저 기록으로 대신하지 않음)', async()=>{
 const {db,repo_a,repo_b}=setup();
 await repo_a.save('fr','가');
 db.set_non_member('user-b');
 const r=await repo_b.load();
 assert.deepEqual([r.where,r.records],['team',{}]);
 await assert.rejects(repo_b.save('fr','나'),e=>{assert.match(law_store_message(e),/권한 없음\(혜윰 팀원만\)/);return true;});
 assert.equal(db.label_law_confirms.length,1);
});

test('DB 미적용(표 없음)일 때만 이 브라우저 기록으로 대신하고 그 사실을 알린다', async()=>{
 const db=create_fake_db();db.law_deployed=false;
 const store=mem();const repo=supabase_law_confirm_repository(db.client('user-a'),'user-a',storage_law_repository(store));
 const r=await repo.load();
 assert.deepEqual([r.where,r.note],['browser',law_fallback_note]);
 const rec=await repo.save('sg','가');
 assert.equal(rec.by,'가');
 assert.equal((await repo.load()).records.sg.by,'가','브라우저에 남음');
 assert.equal(db.label_law_confirms.length,0,'DB에는 쓰지 않음');
});

test('그 밖의 오류(연결 실패)·계정 전환은 브라우저 기록으로 대신하지 않는다', async()=>{
 const db=create_fake_db();
 const store=mem();const repo=supabase_law_confirm_repository(db.client('user-a'),'user-a',storage_law_repository(store));
 db.inject=async op=>op.kind==='from'?{message:'TypeError: Failed to fetch'}:null;
 await assert.rejects(repo.load(),e=>{assert.match(law_store_message(e),/연결 실패/);return true;});
 db.inject=null;
 const c=db.client('user-a');const r2=supabase_law_confirm_repository(c,'user-a',storage_law_repository(mem()));
 c.sign_in('user-b');
 await assert.rejects(r2.load(),AccountChangedError);
 await assert.rejects(r2.save('fr','가'),AccountChangedError);
 assert.equal(db.label_law_confirms.length,0);
});

test('저장 함수 입력 검사(나라·이름)와 로그인 필요', async()=>{
 const {db,repo_a}=setup();
 await assert.rejects(repo_a.save('fr','   '));
 const out=db.client(null);
 const {error}=await out.rpc('label_law_confirm_save',{p_country_code:'FR',p_name:'가',p_baseline:rules_baseline.id});
 assert.equal(error.message,'login required');
 const bad=await db.client('user-a').rpc('label_law_confirm_save',{p_country_code:'US',p_name:'가',p_baseline:rules_baseline.id});
 assert.equal(bad.error.code,'22023');
});

test('FR 표시 순서: 기한 바로 뒤에 보관 조건(부속서 X 1(b)·2(b)), SG·기한 줄 없음은 그대로', ()=>{
 const rows=['product_name','ingredients','storage','instructions','expiry_date','lot','origin'].map(key=>({key}));
 assert.deepEqual(storage_after_date(rows,'fr').map(r=>r.key),['product_name','ingredients','instructions','expiry_date','storage','lot','origin']);
 assert.deepEqual(storage_after_date(rows,'sg'),rows);
 const no_date=rows.filter(r=>r.key!=='expiry_date');
 assert.deepEqual(storage_after_date(no_date,'fr'),no_date);
 assert.deepEqual(rows.map(r=>r.key)[2],'storage','원래 배열은 바꾸지 않음');
});

test('화면 연결: 팀 공유 저장소·로그인 조건·FR 보관 조건 배치 (2026-12-11 법령 확인 기록 화면은 뺌 — 저장소 코드는 남김)', ()=>{
 const ws=src('components/label_workspace.tsx'),acc=src('components/use_label_account.ts'),rr='',sheet=src('components/label_sheet.tsx');   // 2026-12-13: 검토 결과 상자(review_result.tsx) 삭제
 assert.ok(acc.includes('supabase_law_confirm_repository(client, ready, storage_law_repository(browser_backend()))'));
 assert.ok(acc.includes('laws: storage_law_repository(backend)'),'개발 환경(mock)은 이 브라우저');
 assert.ok(ws.includes("signed_in:account.mode==='db'||account.mode==='mock'"));
 assert.ok(!ws.includes('account.laws'),'2026-12-11(담당자 요청): 화면에서 기록을 불러오거나 쓰지 않는다');
 assert.ok(!/load_law_confirms|save_law_confirm\b/.test(ws),'브라우저 직접 기록 제거');
 assert.ok(!rr.includes("law.where ?? '로그인 후 기록'")&&!rr.includes('팀 공유는 DB 담당 협의 후'));
 assert.ok(sheet.includes('storage_after_date(rows, country_code)'));
 assert.deepEqual(law_where_text,{team:'팀 공유 기록(혜윰 팀원 모두 조회)',browser:'이 브라우저에만 기록'});
 const sql=readFileSync(new URL('../db_draft/label_law_confirms.sql',import.meta.url),'utf8');
 for(const k of ['create table if not exists public.label_law_confirms','enable row level security','label_law_confirms_team_select','public.is_eyum_member()','security definer','confirmed_at       timestamptz not null default now()'])assert.ok(sql.includes(k),k);
 assert.ok(!/grant (insert|update|delete)/i.test(sql),'직접 쓰기 권한 없음');
});
