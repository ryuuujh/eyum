'use client';
import type { ReactNode } from 'react';
import { fit_tip } from './fit_tip';
import { cx, ui } from '../../../components/ui';
import type { Entry, LocalParty, Party, ProductionInput } from '../services/label_output';
import { party_field_problem } from '../services/production_safety';
import { empty_party, empty_local_party, exporter_default_country, exporter_missing, expiry_discrepancy, parse_period, period_note } from '../services/workspace_state';
import styles from '../../../app/labels/labels.module.css';
// 칸 폭은 내용 길이에 맞춘 고정 폭 클래스(w_*)로 정한다. 12/3 PM 요청: 가로폭이 과하게 길지 않게.
type Width = 'w_date'|'w_short'|'w_mid'|'w_name'|'w_addr';
// 12/3 화면 정리(PM): "자료 확인" 체크를 모두 없앴다. 모든 칸은 값을 입력하면 확인한 값으로 본다(빈 칸은 미확인). 날짜·사업자 검증은 review_production이 그대로 한다.
// 12/6(E14)~12/7: 수출자는 상자(fieldset) 안 사업자명·주소·연락처(선택) 칸이었고, 12/3 PM 결정으로 접어 두었다(details).
// 2026-12-12(최유진, 담당자 요청):
//  수출자는 FR·SG 모두 법정 필수 표시가 아니다(라벨 필수는 현지 사업자). 접기·상자를 없애고 [수출자 (선택)] 체크 상자를 두며,
//  체크하면 현지 사업자처럼 제목 아래 한 줄(사업자명·주소·연락처)이 나온다. 체크를 풀면 입력값을 지우고 라벨에서 뺀다(exporter = null).
//  빨간 칸 기준은 그대로: 한 칸이라도 입력하면 사업자명·주소를 요구한다(workspace_state.exporter_missing). 소재국은 화면에 없고 기본값 KR.
// 2026-12-13(담당자 결정): 혜윰은 수출자 = 제조원이므로 이 칸을 [제조원 (선택)]으로 바꾸고, 라벨에는 제조원 줄(Manufacturer·Fabricant)로 낸다.
//  저장 칸 이름은 예전 저장본과 맞추려고 exporter 그대로 둔다(label_output.review_production이 제조원 줄로 옮김).
function ExporterInput({party,onChange}:{party:Party|null;onChange:(p:Party|null)=>void}) {
 const on=party!==null;
 const p=party??{...empty_party(),country:exporter_default_country};
 const gap=exporter_missing(party);
 const input=(key:'name'|'address',label:string,width:Width)=>{const e=p[key],red=gap.includes(`제조원 ${label}`);return <input className={`${cx(ui.input)} ${styles[width]} ${red?styles.missing_input:''}`} aria-label={`제조원 ${label}`} aria-invalid={red?true:undefined} placeholder={label} value={e.value} onChange={ev=>onChange({...p,[key]:{value:ev.target.value,confirmed:ev.target.value.trim()!==''}})}/>;};
 return <div className={styles.local_parties}>
  <label className={styles.opt_check}><input type="checkbox" checked={on} onChange={e=>onChange(e.target.checked?p:null)}/>제조원 (선택)</label>
  {on&&<div className={styles.local_row}>{input('name','사업자명','w_name')}{input('address','주소','w_addr')}
   <input className={`${cx(ui.input)} ${styles.w_addr}`} aria-label="제조원 연락처 (선택)" value={p.contact??''} maxLength={60} placeholder="연락처 (선택) · 전화·이메일 등" onChange={e=>onChange({...p,contact:e.target.value})}/></div>}
 </div>;
}
// 12/7: 제목 옆 [직접 입력] 체크 + 입력칸(제조일·기한·로트 번호 공통)이었다.
// 2026-12-11(최유진, 담당자 요청): 체크·잠금(회색)을 없앴다. 칸은 항상 입력할 수 있고,
//  값이 있으면 라벨에 표시, 비워 두면 표시하지 않는다(workspace_state.with_entry_flags). 필수인데 비어 있으면 CI/PL 탭과 같은 빨간 칸(missing).
//  설명은 제목 옆 ⓘ(info)에 둔다.
function DateLotField({title,type='text',missing=false,info,entry,onChange}:{title:string;type?:'text'|'date';missing?:boolean;info?:string;entry:Entry;onChange:(v:Entry)=>void}) {
 return <div className={`${styles.field} ${styles.checked_field}`}>
  <span className={styles.date_title}>{title}{info&&<Info text={info}/>}</span>
  <input className={`${cx(ui.input)} ${missing?styles.missing_input:''}`} aria-label={title} aria-invalid={missing?true:undefined} type={type} value={entry.value} onChange={e=>onChange({value:e.target.value,confirmed:e.target.value.trim()!==''})}/>
 </div>;
}
// S2-B: 수입자와 현지 책임사업자를 한 목록으로 입력한다. 사업자마다 역할을 고르며 여러 명을 추가할 수 있다.
// 2026-12-10(최유진, 담당자 결정): 현지 사업자는 라벨마다 직접 입력한다. 저장된 사업자 목록(재사용)은 두지 않는다 — 수입자 정보는 따로 저장하지 않는다.
// 2026-12-11(최유진, 담당자 결정): 역할 선택을 없애고(라벨에는 사업자 이름·주소만 필요 — label_output 참고), 상자(fieldset) 대신 제조일 칸처럼 제목 + 입력칸으로 둔다.
// 제목은 두 나라 공통 "현지 사업자 (수입자·유통업자·대리인)". 2026-12-11(담당자 요청): 제목은 빨갛게 하지 않고,
//  CI/PL 탭처럼 빈 칸 테두리만 빨갛게 표시한다.
// 2026-12-11(최유진, 담당자 결정): 법정 표시는 현지 책임 사업자 한 곳의 이름·주소다
//  (EU 1169/2011 제8조 제1항·제9조 제1항 (h), 싱가포르 식품규정 5(4)(e)). 사업자명·주소 한 줄로 고정하고 [현지 사업자 추가]·[빼기]를 없앴다.
//  저장 형식(local_parties 배열)은 그대로 두고 첫 한 곳만 쓴다 — 예전에 여러 명이 저장됐어도 화면·라벨(label_output)·필수 검사(workspace_state) 모두 첫 한 곳.
function LocalPartiesInput({country,parties,onChange}:{country:ProductionInput['country'];parties:LocalParty[];onChange:(list:LocalParty[])=>void}) {
 const p=parties[0]??empty_local_party(country);
 const problem=(p.name.value.trim()&&party_field_problem('name',p.name.value))||(p.address.value.trim()&&party_field_problem('address',p.address.value,country));
 const input=(key:'name'|'address',label:string,width:Width)=>{const e=p[key],empty=Boolean(party_field_problem(key,e.value,country));return <input className={`${cx(ui.input)} ${styles[width]} ${empty?styles.missing_input:''}`} aria-label={`현지 사업자 ${label}`} aria-invalid={empty?true:undefined} placeholder={label} value={e.value} onChange={ev=>onChange([{...p,[key]:{value:ev.target.value,confirmed:ev.target.value.trim()!==''}}])}/>;};
 // 2026-12-13(담당자 결정): 주소 칸 오른쪽 끝을 주의 문구 칸 오른쪽 선에 맞춘다(party_box — CSS 참고).
 return <div className={`${styles.local_parties} ${styles.party_box}`}>
  <span className={styles.local_title}>현지 사업자 (수입자·유통업자·대리인)</span>
  <div className={styles.local_row}>{input('name','사업자명','w_name')}{input('address','주소','w_addr')}</div>
  {problem&&<span role="alert" className={styles.warn}>{problem}</span>}
 </div>;
}
// 12/3 화면 정리(PM): 안내 문단·기한 유형 줄·"다른 생산분으로 전환"·접힘을 없앴다. 기한 칸 이름은 제품 관리의 기한 종류를 따른다.
// 기한은 제품 관리 기한(기간)을 읽을 수 있으면 자동 계산값을 보여 주고(workspace의 with_auto_expiry), 못 읽으면 직접 입력받는다.
// 완제품 제조원은 PM 결정으로 입력받지 않는다(항상 혜윰). 라벨의 제조원 줄은 필수 문구에서 직접 수정한다.
// extra: 첫 줄(제조일·기한·로트) 끝에 붙일 칸. 라벨 탭 부착 면적 입력에 쓴다.
// 2026-12-11(최유진): 출력 전 확인 설명·근거는 ⓘ에 마우스를 올리거나 초점을 주면 보인다(항목은 짧은 제목 한 줄).
// 2026-12-11(담당자 요청): 안내 상자를 넓게 펴고, 화면 오른쪽 밖으로 넘치면 넘친 만큼 왼쪽으로 당긴다.
// 넘침 보정(fit_tip)은 라벨 미리보기 툴팁과 함께 쓰려고 components/fit_tip.ts로 옮겼다.
const Info=({text}:{text:string})=><span className={`${styles.hint} ${styles.info_mark}`} tabIndex={0} aria-label={text} onMouseEnter={e=>fit_tip(e.currentTarget)} onFocus={e=>fit_tip(e.currentTarget)}>ⓘ<span role="tooltip" lang="ko" className={styles.tip}>{text}</span></span>;
// lot_problem: LOT 생략 조건 미충족 사유(label_output.lot_omission_problem). 2026-12-11(담당자 요청): 칸 아래 문장은 빼고, 생략 조건·근거는 로트 번호 ⓘ에만 두며
//  미충족이면 로트 칸 빨간 테두리로만 보인다(최종 저장·출력 차단은 그대로).
export function ProductionForm({value,source,lot_problem,date_period,extra,onChange}:{value:ProductionInput;source:string;lot_problem?:string|null;date_period?:unknown;extra?:ReactNode;onChange:(v:ProductionInput)=>void}) {
 const set=(v:Partial<ProductionInput>)=>onChange({...value,...v});
 const date_on=value.manufactured_at.value.trim()!=='';
 const auto=Boolean(parse_period(date_period))&&date_on;
 const expiry_missing=!value.expiry_at.value.trim();
 const difference=expiry_discrepancy(value,date_period);
 const lot_empty=!value.lot.value.trim();
 const lot_info=value.country==='fr'
  ?'생략 조건(프랑스): 일·월이 명확히 표시된 기한(DDM·DLC 선택)이 라벨에 있을 때만 가능 · 근거: Directive 2011/91/EU 제5조 · 소비자법 R412-4'
  :'생략 조건(싱가포르): 제조 공장·생산 로트를 식별하는 표시(배치 번호·생산 코드·추적 가능한 날짜 표시 등)가 포장에 이미 인쇄되어 있을 때만 가능(라벨 LOT 줄 [확인]에서 체크) · 근거: 식품규정 5(4)(da)';
 return <div className={styles.production_form}>
 <div className={styles.row_fields}>
 {/* 2026-12-11(최유진, 담당자 요청): [직접 입력] 체크 삭제. 제조일·로트 번호는 비워 두면 라벨에서 빠지고(값 유무로 판단), 기한은 제조일 + 제품 관리 기간으로 자동 계산한다.
     기한을 직접 고치면 그 날짜를 쓰고(expiry_manual), 지우면 다시 자동 계산한다. 계산할 수 없으면(제조일 없음·기간 해석 불가) 직접 입력 필수(빨간 칸).
     로트 번호 생략 조건은 제목 옆 ⓘ. 조건을 채우지 못한 채 비워 두면 빨간 칸 + 사유. */}
 <DateLotField title="제조일" type="date" info="선택 입력 · 기한 자동 계산용(라벨에는 표시 안 함) · 비우면 기한 직접 입력" entry={value.manufactured_at} onChange={manufactured_at=>set({manufactured_at,manufactured_enabled:manufactured_at.value.trim()!==''})}/>
 <DateLotField title="기한" type="date" missing={expiry_missing||Boolean(difference&&!difference.confirmed)} info={auto?'제조일을 첫날로 계산합니다. 다른 기한을 쓰려면 정정 사유를 입력하고 원자료와 대조하세요.':date_on?`${period_note(date_period)}`:'제조일이 없어 자동 계산 불가 · 기한 직접 입력'} entry={value.expiry_at} onChange={expiry_at=>set({expiry_at,expiry_manual:auto&&expiry_at.value.trim()!==''})}/>
 <DateLotField title="로트 번호" missing={lot_empty&&Boolean(lot_problem)} info={lot_info} entry={value.lot} onChange={lot=>set({lot,lot_enabled:lot.value.trim()!==''})}/>{extra}</div>
 {!auto&&value.expiry_at.value&&<p className={styles.expiry_hint}>{date_on?'제품 관리 기간을 해석할 수 없어':'제조일이 없어'} 기한을 자동으로 대조할 수 없습니다. 생산 기록과 대조하세요.</p>}
 {difference&&<div className={`${styles.field} ${styles.party_box}`}>
  <div role="status" className={difference.confirmed?styles.muted:styles.warn}>
   기한 계산값 {difference.expected} · 입력값 {difference.actual} {difference.confirmed?'· 재확인 완료':'· 정정 확인 필요'}
  </div>
  <div><button type="button" className={styles.btn_small} onClick={()=>set({expiry_at:{value:difference.expected,confirmed:true},expiry_manual:false,expiry_override:undefined,expiry_override_source:undefined})}>계산값 적용</button></div>
  <label className={styles.field}>기한 정정 사유 및 근거
   <input className={cx(ui.input)} maxLength={240} placeholder="예시 · 해당 생산분의 품질관리 기록에 따라 단축" value={difference.reason}
    aria-invalid={!difference.confirmation} onChange={e=>set({expiry_override:{reason:e.target.value},expiry_override_source:source})}/>
   {difference.reason&&!difference.confirmation&&<span className={styles.warn}>날짜나 임시 문구 대신 생산 기록에서 확인한 사유를 적으세요.</span>}
  </label>
  <label className={styles.opt_check}><input type="checkbox" disabled={!difference.confirmation} checked={difference.confirmed}
   onChange={e=>set({expiry_override:{reason:difference.reason,confirmation:e.target.checked?difference.confirmation??undefined:undefined},expiry_override_source:source})}/>
   생산 기록과 대조해 입력한 기한 {difference.actual}을 재확인했습니다.
  </label>
 </div>}
 {/* 12/9(발견 사항 59): LOT를 비워 둘 때 국가별 생략 조건. 조건 미충족은 빨간 칸·사유·최종 저장에서 알린다.
     2026-12-13(담당자 결정): 싱가포르 "포장에 LOT 식별 표시가 이미 인쇄되어 있음" 체크박스를 여기서 없애고, 라벨에 LOT 줄을 미리 두어 그 줄 [확인]에서 체크한다(output_checks.sg_lot_printed). */}
 {/* 2026-12-11: 기한 자동 계산 불가 사유는 기한 제목 옆 ⓘ로 옮겼다. 기한 종류(소비기한·품질유지기한)가 비어 있으면 제품 관리에서 확인 필요. */}
 {!value.date_type&&<p className={styles.expiry_hint}>기한 종류는 제품 관리에서 확인 필요</p>}
 <LocalPartiesInput country={value.country} parties={value.local_parties??[]} onChange={local_parties=>set({local_parties,importer:null,operator:null})}/>
 {/* 2026-12-10(2단계)~2026-12-11: 여기 있던 "출력 전 확인" 상자는 담당자 요청으로 없앴다(라벨 미리보기의 [확인]과 중복).
     모든 확인은 미리보기 줄 옆 [확인](output_checks.split_output_checks)에서 하고, 체크 값·최종 저장 차단 사유는 그대로다. */}
 <ExporterInput party={value.exporter} onChange={exporter=>set({exporter})}/></div>;
}
