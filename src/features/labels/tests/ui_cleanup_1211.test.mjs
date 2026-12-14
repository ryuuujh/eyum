// 2026-12-11(최유진, 담당자 요청): 제조일·로트 [직접 입력] 체크 삭제(값 유무로 표시), 분리 출력 면적 나란히, 로트 생략 조건 ⓘ, CI/PL과 같은 빨간 칸,
// 법령 확인 기록 화면 삭제, [저장] → 확인 담당자 창, 라벨 밑 안내("직접 수정됨 · 재검사 필요" 등) 삭제, "라벨 필수 사항" 제목 삭제·[입력 초기화] 아래로.
// 모의 제품·순수 함수와 소스 문자열 검사만 쓴다(브라우저 화면 확인은 validation.md에 따로 기록).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {demo_product} from './helpers/work_fixture.mjs';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import {initial_production,empty_production,required_missing,with_entry_flags,expiry_on_date_change,with_auto_expiry} from '../services/workspace_state.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import {lot_omission_problem} from '../services/label_output.ts';
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const css=readFileSync(new URL('../../../app/labels/labels.module.css',import.meta.url),'utf8');
const e=v=>({value:v,confirmed:v.trim()!==''});

for(const c of ['fr','sg'])test(`${c}: 표시 여부는 값으로 — 비워 두면 표시 안 함·필수 아님, 입력하면 표시(예전 저장본도 보이는 값 기준)`,()=>{
 const p=demo_product(),init=with_entry_flags(initial_production(p,c,'unit'));
 assert.equal(init.manufactured_enabled,false);assert.equal(init.lot_enabled,false);
 const miss=required_missing(init,'12개월',true);
 assert.ok(!miss.includes('제조일')&&!miss.includes('로트 번호'),'빈 제조일·로트는 필수 아님(로트는 생략 조건으로 따로 판정)');
 assert.ok(miss.includes('기한'),'제조일이 없으면 기한 직접 입력 필수');
 const typed=with_entry_flags({...init,manufactured_at:e('2026-12-01'),lot:e('L-1')});
 assert.equal(typed.manufactured_enabled,true);assert.equal(typed.lot_enabled,true);
 // 예전 저장본: "체크 켬 + 빈 값"(끌 수 없는 빨간 칸이 되던 경우) → 표시 안 함, "체크 끔 + 값 남음"(화면에 회색으로 보이던 값) → 보이는 값이라 표시
 const legacy_on=with_entry_flags({...empty_production(p,c,'unit'),manufactured_enabled:true,lot_enabled:true});
 assert.equal(legacy_on.manufactured_enabled,false);assert.equal(legacy_on.lot_enabled,false);
 const legacy_off=with_entry_flags({...empty_production(p,c,'unit'),manufactured_enabled:false,manufactured_at:e('2026-11-01'),lot_enabled:false,lot:e('OLD')});
 assert.equal(legacy_off.manufactured_enabled,true);assert.equal(legacy_off.lot_enabled,true);
 assert.equal(with_entry_flags(typed),typed,'바뀔 것이 없으면 같은 객체');
});

test('기한: 제조일을 처음 입력하면 제품 관리 기간으로 자동 계산, 기한을 지우면(직접 정정 해제) 다시 자동 계산',()=>{
 const p=demo_product(),init=with_entry_flags(initial_production(p,'fr','unit'));
 const next=with_entry_flags({...init,manufactured_at:e('2026-12-01')});
 const r=expiry_on_date_change(init,next,'12개월',false);
 assert.ok(r.input.expiry_at.value,'자동 계산된 기한');assert.notEqual(r.input.expiry_manual,true);
 const manual={...r.input,expiry_at:e('2027-01-15'),expiry_manual:true};
 assert.equal(with_auto_expiry(manual,'12개월').expiry_at.value,'2027-01-15','직접 고친 기한은 자동 계산이 덮지 않음');
 const cleared={...manual,expiry_at:e(''),expiry_manual:false};
 assert.equal(with_auto_expiry(cleared,'12개월').expiry_at.value,r.input.expiry_at.value,'지우면 다시 자동 계산');
});

test('로트 번호를 비워 둔 채 생략 조건을 못 채우면 사유가 나오고(빨간 칸), 조건을 채우면 없다',()=>{
 const p=demo_product();
 const sg=with_entry_flags(initial_production(p,'sg','unit'));
 assert.ok(lot_omission_problem(p,'sg',sg,'2026-12-11'),'SG 2026-01-30 이후: 포장 인쇄 LOT 확인 전에는 생략 불가');
 assert.equal(lot_omission_problem(p,'sg',{...sg,output_checks:{sg_lot_printed:true}},'2026-12-11'),null);
 assert.equal(lot_omission_problem(p,'sg',with_entry_flags({...sg,lot:e('L-9')}),'2026-12-11'),null,'로트를 입력하면 생략 판정 없음');
 const form=src('components/production_form.tsx');
 assert.ok(form.includes('missing={lot_empty&&Boolean(lot_problem)}'),'생략 조건 미충족이면 로트 칸 빨간 표시');
 // 2026-12-13: SG 포장 인쇄 LOT 확인은 입력 화면이 아니라 라벨 LOT 줄 [확인](로트를 비웠을 때만 보임 — output_checks sg_lot_empty).
 assert.ok(!form.includes("{lot_empty&&value.country==='sg'&&<label"),'입력 화면 체크박스 없음');
 const ws=src('components/label_workspace.tsx');assert.ok(ws.includes("sg_lot_empty:country_code==='sg'&&!context.lot.value.trim()"));
});

test('화면: 빨간 칸은 CI/PL 화면 .missing과 같음(테두리 #c62f2f·바탕 #fdeaea), 회색 잠금 없음',()=>{
 const cipl=readFileSync(new URL('../../export_documents/cipl.module.css',import.meta.url),'utf8');
 assert.ok(cipl.includes('.missing { border-color: #c62f2f !important; background: #fdeaea !important; }'),'CI/PL 기준(다른 담당자 파일, 읽기만)');
 assert.ok(css.includes('.workspace .missing_input { border-color: #c62f2f !important; background: #fdeaea !important; }'));
 assert.ok(!css.includes('.checked_field input:disabled')&&!css.includes('.date_toggle'));
});

// 2026-12-13(채주현, 전체 UI 통일 18차): 캔버스 배치대로 카드 머리에 제목 "라벨 필수 사항"과 [입력 초기화]를 다시 둔다(12/11 배치를 되돌림).
test('화면: 분리 출력 면적은 접힘 없이 라벨 부착 면적 다음(오른쪽), 카드 머리에 "라벨 필수 사항" 제목·[입력 초기화]',()=>{
 const ws=src('components/label_workspace.tsx');
 const a=ws.indexOf('>라벨 부착 면적 (mm)</span>'),b=ws.indexOf('<span>분리 출력 면적 (mm)</span>');
 assert.ok(a>0&&b>a&&!ws.includes('<details className={styles.area_parts}>'));
 assert.ok(ws.includes('<h2 id="label_production_title" className={styles.card_title}>라벨 필수 사항</h2>'));
 const head=ws.indexOf('<div className={styles.card_head}>'),form=ws.indexOf('<ProductionForm value={context}');
 assert.ok(head>0&&head<form&&ws.slice(head,head+400).includes('onClick={reset_production}>입력 초기화</button>'),'[입력 초기화]는 카드 머리');
 assert.equal((ws.match(/>입력 초기화<\/button>/g)||[]).length,1);
 assert.ok(css.includes('.card_head {'));
});

test('화면: [저장] → 확인 담당자 창(모달 dialog), Esc·취소는 저장 안 함',()=>{
 const d=src('components/reviewer_dialog.tsx');
 assert.ok(d.includes('d.showModal()')&&d.includes('onClose={on_close}')&&d.includes("if (value.trim()) on_submit();")&&d.includes('disabled={!value.trim()}'));
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes('onClick={()=>set_reviewer_open(true)}>저장</button>')&&ws.includes("set_auto_final({by:actual.by,")&&ws.includes("void save_work('final',next.by,next.prefix)")&&ws.includes('<ReviewerDialog value={reviewer}'));   // 2026-12-14(31차): [저장] 단추는 화면에서 숨김(CSS), 실제 부착용 PDF 내보내기 때 완료 기록 자동
 assert.ok(!ws.includes('className={styles.reviewer_form}'),'저장 버튼 아래 펼침 입력 줄 없음');
});

test('화면: 라벨 밑 안내 삭제 — 직접 수정됨·재검사 필요·다시 저장 필요·저장 안내·AI 진행/성공 안내 없음, 실패·오류 안내는 유지',()=>{
 const ws=src('components/label_workspace.tsx');
 for(const t of ["report('직접 수정됨 · 재검사 필요')",'다시 저장 필요\':\'\'','save_hint(','재저장 시 저장본 반영',"'AI 번역 중…'",'자동 번역 중(직접 입력 문구','한국어 뜻 생성 중(번역문 변경 없음)','if(changed.note)report(changed.note)'])assert.ok(!ws.includes(t),t);
 assert.ok(ws.includes("note_auto(k,'자동 번역 요청 실패 · 저장본 유지(검토 필요)')")&&ws.includes("`AI 번역 미적용 · ${ai_entry.message??'실패'}`"),'실패 안내는 남김');
 assert.ok(ws.includes("report(cause instanceof Error?cause.message:'저장 실패')"));
});

test('법령 확인 기록 삭제: 화면·출력 조건에서 빠지고, 다시 켤 수 있게 서비스·DB 이관 파일은 남음',()=>{
 const code=f=>src(f).replace(/\/\/.*$/gm,'').replace(/\{\/\*[\s\S]*?\*\/\}/g,'');   // 주석(삭제 경위 설명) 제외
 const ws=code('components/label_workspace.tsx'),rr='',gate=code('services/actual_print_gate.ts');   // 2026-12-13: 검토 결과 상자(review_result.tsx) 삭제
 assert.ok(!ws.includes('law_confirm')&&!ws.includes('account.laws')&&!rr.includes('law_confirm_sources')&&!rr.includes('function LawConfirmPanel'));
 assert.ok(!/\blaw\b\??:/.test(gate)&&!gate.includes("'법령 확인 기록 없음'"));
 assert.ok(src('services/law_confirm.ts').includes('export function law_confirm_status')&&src('services/supabase_law_confirm_repository.ts').length>0);
});

test('입력칸 모양 통일: 라벨 탭 글 입력칸·글 상자는 CI/PL .input과 같은 값(실선 1px·모서리·여백·14px·높이 38px·포커스 링), 체크박스 제외',()=>{
 const cipl=readFileSync(new URL('../../export_documents/cipl.module.css',import.meta.url),'utf8');
 assert.ok(cipl.includes('.input, .select, .textarea { width: 100%; border: 1px solid var(--color_border); border-radius: var(--radius_control); padding: 7px 10px; background: #fff; font: inherit; font-size: 14px; color: var(--color_text); }'),'CI/PL 기준(읽기만)');
 assert.ok(cipl.includes('.input:focus, .select:focus, .textarea:focus { outline: none; border-color: var(--color_primary); box-shadow: 0 0 0 3px var(--color_primary_tint); }'));
 const sel='.workspace :is(input:not([type=checkbox],[type=radio],[type=file]),textarea)';
 assert.ok(css.includes(`${sel} { box-sizing: border-box; border: 1px solid var(--color_border); border-radius: var(--radius_control); padding: 7px 10px; background: #fff; font: inherit; font-size: 14px;`),'실선 테두리(브라우저 기본 inset 입체 테두리 아님)');
 assert.ok(css.includes('.workspace input:not([type=checkbox],[type=radio],[type=file]) { min-height: 38px; line-height: 1.3; }'));
 assert.ok(css.includes(`${sel}:focus { outline: none; border-color: var(--color_primary); box-shadow: 0 0 0 3px var(--color_primary_tint); }`));
 assert.ok(!css.includes('.checked_field input[type="text"]'),'제조일·기한 칸만 높던 규칙 삭제');
});

test('현지 사업자 제목은 빨간 글씨로 쓰지 않음 — 빈 칸 테두리만 빨갛게(CI/PL과 같음)',()=>{
 const form=src('components/production_form.tsx');
 assert.ok(form.includes('<span className={styles.local_title}>현지 사업자 (수입자·유통업자·대리인)</span>'));
 assert.ok(!form.includes("styles.local_title} ${parties.length?'':styles.check_left}"));
 assert.ok(form.includes("empty?styles.missing_input:''"));
});

test('LOT 생략 사유 문장은 칸 아래에 쓰지 않음 — 조건·근거는 로트 번호 ⓘ, 미충족은 빨간 테두리만, 최종 저장 차단은 유지',()=>{
 const form=src('components/production_form.tsx'),ws=src('components/label_workspace.tsx');
 assert.ok(!form.includes('{lot_problem&&<p'));
 assert.ok(form.includes('근거: Directive 2011/91/EU 제5조 · 소비자법 R412-4')&&form.includes('근거: 식품규정 5(4)(da)'),'ⓘ에 FR·SG 생략 조건·근거');
 assert.ok(form.includes('missing={lot_empty&&Boolean(lot_problem)}'));
 assert.ok(ws.includes('const extra_errors=[...(lot_problem?[lot_problem]:[]'),'사유는 저장·출력 차단에 계속 쓰임');
});

test('ⓘ 안내: 커서 모양 그대로(기본 화살표), 안내 상자는 가로로 넓게(최대 34rem), 화면 밖으로 넘치면 왼쪽으로 당김',()=>{
 assert.ok(css.includes('.workspace .info_mark { color: var(--color_muted); font-size: var(--text_label); cursor: default; }'));
 assert.ok(css.includes('.info_mark .tip { left: 0; right: auto; width: max-content; min-width: 0; max-width: min(34rem, calc(100vw - 2rem)); white-space: pre-line; }'));
 const form=src('components/production_form.tsx');
 assert.ok(form.includes('onMouseEnter={e=>fit_tip(e.currentTarget)} onFocus={e=>fit_tip(e.currentTarget)}')&&form.includes("import { fit_tip } from './fit_tip';"));
 assert.ok(src('components/fit_tip.ts').includes('over = r.right - (document.documentElement.clientWidth - 8)'));
});

// 2026-12-11(담당자 요청): 숨은 툴팁은 자리를 차지하지 않고(display: none), 보일 때 화면 밖이면 왼쪽으로 당김.
test('미리보기 툴팁: 숨김은 display: none(가로 스크롤 없음), 400ms 지연은 animation, 미리보기에도 넘침 보정',()=>{
 assert.ok(/\.tip \{ visibility: hidden; opacity: 0; display: none;/.test(css),'숨은 툴팁은 자리를 차지하지 않음');
 for (const sel of ['.term:hover .tip, .term:focus-visible .tip','.part:hover > .tip, .part:focus-visible > .tip','.hint:hover .tip, .hint:focus-within .tip'])
  assert.ok(css.includes(`${sel} { display: block; visibility: visible; opacity: 1; animation: tip_in .12s ease 400ms backwards; }`),sel);
 assert.ok(css.includes('@keyframes tip_in { from { visibility: hidden; opacity: 0; } }'));
 assert.ok(!/\.tip[^{]*\{[^}]*transition:/.test(css),'display 전환과 맞지 않는 transition은 쓰지 않음');
 const sheet=src('components/label_sheet.tsx');
 assert.ok(sheet.includes("import { fit_tip_at } from './fit_tip';")&&sheet.includes('className={styles.sheet_wrap} onMouseOver={fit} onFocus={fit}>'));
});

// 2026-12-11(담당자 요청): 로트 ⓘ에서 "비워 두면 라벨에서 뺌" 삭제(생략 조건·근거만), Triman·스티커 가림·80 cm² 확인을 출력 전 확인·법령 목록에서 뺌, FR 글자 높이는 늘 1.2 mm.
test('로트 ⓘ 문구 정리 · Triman·스티커·80 cm² 확인 삭제', ()=>{
  const form=src('components/production_form.tsx');
  const lot=form.slice(form.indexOf('const lot_info='),form.indexOf('return <div className={styles.production_form}>'));
  assert.ok(!lot.includes('비워 두면 라벨에서 뺌')&&lot.includes('생략 조건(프랑스)')&&lot.includes('생략 조건(싱가포르)'),lot);
  const oc=src('services/output_checks.ts'),ws=src('components/label_workspace.tsx'),law=src('services/law_confirm.ts');
  for(const id of ['fr_triman','fr_small_pack','sticker_no_cover'])assert.ok(!new RegExp(`id: '${id}'`).test(oc),id);
  assert.ok(!ws.includes('fr_small_pack?')&&ws.includes('largest_surface_cm2:null')&&ws.includes('min_x_height_mm(country_code)'),'FR 글자 높이 1.2 mm 고정');
  assert.ok(!law.includes("label: '프랑스 환경법"),'법령 목록에서 Triman 뺌');
});

// 2026-12-11(담당자 요청).
test('분리 출력 이름은 A·B만 · 면적 칸 폭 3.25rem(좌우 여백 8px)', ()=>{
  const ws=src('components/label_workspace.tsx'),css=readFileSync(new URL('../../../app/labels/labels.module.css',import.meta.url),'utf8');
  // 2026-12-13(담당자 결정): 칸 이름은 A·B 대신 제품 정보·영양 정보(part_titles)로 바뀌었다.
  assert.ok(ws.includes("tag=part_titles[part]")&&ws.includes("<span>{tag}</span>")&&!ws.includes("'A 제품 정보'"));
  assert.ok(css.includes('.area_group { display: flex; flex-wrap: wrap; align-items: flex-start; gap: var(--space_3) var(--space_6); }'),'두 면적 칸 사이 1.5rem');
  assert.ok(css.includes('.area_input { width: 3.25rem;')&&css.includes('.workspace input.area_input { padding-left: 8px; padding-right: 8px; }'));
});

// 2026-12-11(담당자 요청): 제품 미선택 화면 없이 첫 제품을 바로 연다.
test('처음 들어오면 첫 제품을 바로 연다(HOME 이어서 링크는 그 작업을 기다림), 시작 카드 없음',()=>{
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes("const resume_pending=Boolean(work_key)&&!resume_notice&&(account.mode==='checking'||Boolean(work_repo));"));
 assert.ok(ws.includes("if(code||!country_code||!options?.length||list_error||resume_pending)return;\n    select_product(options[0].code);"));
 assert.ok(!ws.includes("'제품 선택 필요'")&&ws.includes("'제품 불러오는 중'"));
 assert.ok(!ws.includes('start_view')&&!css.includes('.start {'),'시작 카드는 없앰');
 assert.ok(ws.includes('<span role="status" className={styles.muted}>{status_text}</span>'));
});

// 2026-12-11(담당자 요청): 제품 탭·포장 구분·[내보내기] 줄.
test('상단 줄: 포장 구분은 회색 바탕 위 흰 선택, 내보내기는 같은 높이 버튼(화살표 아이콘), 탭 밑줄은 줄 아래 선에',()=>{
 // 2026-12-12(담당자 요청): 포장 구분 30px 버튼 + 바탕 여백 2px×2 = 34px, 내보내기 34px(채운 기본 버튼)
 assert.ok(css.includes('.segment { display: inline-flex; gap: 2px; padding: 2px; border-radius: 8px;'));
 assert.ok(css.includes('.segment button { height: 1.875rem;'));
 assert.ok(css.includes('.segment button[aria-pressed="true"] { background: var(--color_surface); color: var(--color_text);'));
 assert.ok(css.includes('.export_btn { display: inline-flex; align-items: center; gap: .3rem; height: 2.125rem;')&&css.includes('border: 0; border-radius: 8px; background: var(--color_primary); color: #fff;'));
 assert.ok(css.includes('.top_row > .tabs { flex: 1 1 auto; align-self: stretch;'));
 const header=src('components/label_header.tsx');
 assert.ok(header.includes('className={styles.export_btn} aria-haspopup="menu"')&&!header.includes('>내보내기 ▾<'));
});
