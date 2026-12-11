'use client';
import type { ReactNode } from 'react';
import { fit_tip } from './fit_tip';
import { cx, ui } from '../../../components/ui';
import type { Entry, LocalParty, Party, ProductionInput } from '../services/label_output';
import { empty_party, empty_local_party, exporter_default_country, exporter_missing, expiry_is_manual, parse_period, period_note } from '../services/workspace_state';
import styles from '../../../app/labels/labels.module.css';
// 칸 폭은 내용 길이에 맞춘 고정 폭 클래스(w_*)로 정한다. 12/3 PM 요청: 가로폭이 과하게 길지 않게.
type Width = 'w_date'|'w_short'|'w_mid'|'w_name'|'w_addr';
// 12/3 화면 정리(PM): "자료 확인" 체크를 모두 없앴다. 모든 칸은 값을 입력하면 확인한 값으로 본다(빈 칸은 미확인). 날짜·사업자 검증은 review_production이 그대로 한다.
// required: 비어 있으면 입력칸 외곽을 빨간색으로 표시한다(12/3 PM).
function EntryInput({title,entry,onChange,width,date=false,required=false}:{title:string;entry:Entry;onChange:(v:Entry)=>void;width:Width;date?:boolean;required?:boolean}) {
 const empty=!entry.value.trim();
 return <div className={`${styles.field} ${styles[width]}`}><label>{title}<input className={`${cx(ui.input)} ${required&&empty?styles.missing_input:''}`} aria-invalid={required&&empty?true:undefined} type={date?'date':'text'} value={entry.value} onChange={e=>onChange({value:e.target.value,confirmed:e.target.value.trim()!==''})}/></label></div>;
}
// 12/6(E14): 소재국은 ISO 3166-1 두 글자 코드. 입력하면 목록(datalist)에서 고를 수 있고, 맞는 코드면 국가 이름을 작게 보여 준다. 목록에 없는 코드는 빨간 칸 + "목록에 없는 코드"로 알린다.
// required: 선택 항목이라도 한 칸을 입력하기 시작하면 나머지 칸을 빨간 테두리로 요구한다(수출자).
// default_country: 아직 입력이 없는(party=null) 새 입력칸에만 보여 주는 소재국 기본값(수출자 KR). 이미 있는 값은 바꾸지 않는다.
// with_contact: 연락처(선택) 칸을 함께 보인다(수출자만, 12/7). 연락처는 필수가 아니며 비워 두면 라벨에 넣지 않는다.
function PartyInput({title,party,required=false,default_country='',with_contact=false,onChange}:{title:string;party:Party|null;required?:boolean;default_country?:string;with_contact?:boolean;onChange:(p:Party)=>void}) {
 const p=party??{...empty_party(),country:default_country};
 return <fieldset className={styles.party}><legend>{title}</legend><div className={styles.row_fields}><EntryInput title="사업자명" width="w_name" required={required} entry={p.name} onChange={name=>onChange({...p,name})}/><EntryInput title="주소" width="w_addr" required={required} entry={p.address} onChange={address=>onChange({...p,address})}/>
  {with_contact&&<label className={`${styles.field} ${styles.w_addr}`}>연락처 (선택)<input className={cx(ui.input)} value={p.contact??''} maxLength={60} placeholder="전화·이메일 등" onChange={e=>onChange({...p,contact:e.target.value})}/></label>}</div></fieldset>;
}
// 12/7: 제목 옆 [직접 입력] 체크 + 입력칸(제조일·기한·로트 번호 공통)이었다.
// 2026-12-11(최유진, 담당자 요청 "직접 입력 버튼 다 빼고 회색으로 채우지도 말고"): 체크·잠금(회색)을 없앴다. 칸은 항상 입력할 수 있고,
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
// 제목은 두 나라 공통 "현지 사업자 (수입자·유통업자·대리인)". 2026-12-11(담당자 요청 "현지사업자 저거 왜 빨간색으로"): 제목은 빨갛게 하지 않고,
//  CI/PL 탭처럼 빈 칸 테두리만 빨갛게 표시한다.
// 2026-12-11(최유진, 담당자 결정 "한줄로 고정하고 추가 빼기 버튼 다 빼"): 법정 표시는 현지 책임 사업자 한 곳의 이름·주소다
//  (EU 1169/2011 제8조 제1항·제9조 제1항 (h), 싱가포르 식품규정 5(4)(e)). 사업자명·주소 한 줄로 고정하고 [현지 사업자 추가]·[빼기]를 없앴다.
//  저장 형식(local_parties 배열)은 그대로 두고 첫 한 곳만 쓴다 — 예전에 여러 명이 저장됐어도 화면·라벨(label_output)·필수 검사(workspace_state) 모두 첫 한 곳.
function LocalPartiesInput({country,parties,onChange}:{country:ProductionInput['country'];parties:LocalParty[];onChange:(list:LocalParty[])=>void}) {
 const p=parties[0]??empty_local_party(country);
 const input=(key:'name'|'address',label:string,width:Width)=>{const e=p[key],empty=!e.value.trim();return <input className={`${cx(ui.input)} ${styles[width]} ${empty?styles.missing_input:''}`} aria-label={`현지 사업자 ${label}`} aria-invalid={empty?true:undefined} placeholder={label} value={e.value} onChange={ev=>onChange([{...p,[key]:{value:ev.target.value,confirmed:ev.target.value.trim()!==''}}])}/>;};
 return <div className={styles.local_parties}>
  <span className={styles.local_title}>현지 사업자 (수입자·유통업자·대리인)</span>
  <div className={styles.local_row}>{input('name','사업자명','w_name')}{input('address','주소','w_addr')}</div>
 </div>;
}
// 12/3 화면 정리(PM): 안내 문단·기한 유형 줄·"다른 생산분으로 전환"·접힘을 없앴다. 기한 칸 이름은 제품 관리의 기한 종류를 따른다.
// 기한은 제품 관리 기한(기간)을 읽을 수 있으면 자동 계산값을 보여 주고(workspace의 with_auto_expiry), 못 읽으면 직접 입력받는다.
// 완제품 제조원은 PM 결정으로 입력받지 않는다(항상 혜윰). 라벨의 제조원 줄은 필수 문구에서 직접 수정한다.
// extra: 첫 줄(제조일·기한·로트) 끝에 붙일 칸. 라벨 탭 부착 면적 입력에 쓴다.
// 2026-12-11(최유진): 출력 전 확인 설명·근거는 ⓘ에 마우스를 올리거나 초점을 주면 보인다(항목은 짧은 제목 한 줄).
// 2026-12-11(담당자 요청 "가독성 좋게 가로로 길게"): 안내 상자를 넓게 펴고, 화면 오른쪽 밖으로 넘치면 넘친 만큼 왼쪽으로 당긴다.
// 넘침 보정(fit_tip)은 라벨 미리보기 툴팁과 함께 쓰려고 components/fit_tip.ts로 옮겼다.
const Info=({text}:{text:string})=><span className={`${styles.hint} ${styles.info_mark}`} tabIndex={0} aria-label={text} onMouseEnter={e=>fit_tip(e.currentTarget)} onFocus={e=>fit_tip(e.currentTarget)}>ⓘ<span role="tooltip" lang="ko" className={styles.tip}>{text}</span></span>;
// lot_problem: LOT 생략 조건 미충족 사유(label_output.lot_omission_problem). 2026-12-11(담당자 요청): 칸 아래 문장은 빼고, 생략 조건·근거는 로트 번호 ⓘ에만 두며
//  미충족이면 로트 칸 빨간 테두리로만 보인다(최종 저장·출력 차단은 그대로).
export function ProductionForm({value,lot_problem,date_period,extra,onChange}:{value:ProductionInput;lot_problem?:string|null;date_period?:unknown;extra?:ReactNode;onChange:(v:ProductionInput)=>void}) {
 const set=(v:Partial<ProductionInput>)=>onChange({...value,...v});
 const exporter_gap=exporter_missing(value.exporter);
 const date_on=value.manufactured_at.value.trim()!=='';
 const auto=Boolean(parse_period(date_period))&&date_on;
 const expiry_missing=expiry_is_manual(value,date_period)&&!value.expiry_at.value.trim();
 const lot_empty=!value.lot.value.trim();
 const lot_info=value.country==='fr'
  ?'생략 조건(프랑스): 일·월이 명확히 표시된 기한(DDM·DLC 선택)이 라벨에 있을 때만 가능 · 근거: Directive 2011/91/EU 제5조 · 소비자법 R412-4'
  :'생략 조건(싱가포르): 제조 공장·생산 로트를 식별하는 표시(배치 번호·생산 코드·추적 가능한 날짜 표시 등)가 포장에 이미 인쇄되어 있을 때만 가능(칸 아래 확인 체크) · 근거: 식품규정 5(4)(da), 2026-01-30부터 의무';
 return <div className={styles.production_form}>
 <div className={styles.row_fields}>
 {/* 2026-12-11(최유진, 담당자 요청): [직접 입력] 체크 삭제. 제조일·로트 번호는 비워 두면 라벨에서 빠지고(값 유무로 판단), 기한은 제조일 + 제품 관리 기간으로 자동 계산한다.
     기한을 직접 고치면 그 날짜를 쓰고(expiry_manual), 지우면 다시 자동 계산한다. 계산할 수 없으면(제조일 없음·기간 해석 불가) 직접 입력 필수(빨간 칸).
     로트 번호 생략 조건은 제목 옆 ⓘ. 조건을 채우지 못한 채 비워 두면 빨간 칸 + 사유. */}
 <DateLotField title="제조일" type="date" info="선택 표시 · 비워 두면 라벨에서 뺌(이때 기한은 직접 입력)" entry={value.manufactured_at} onChange={manufactured_at=>set({manufactured_at,manufactured_enabled:manufactured_at.value.trim()!==''})}/>
 <DateLotField title="기한" type="date" missing={expiry_missing} info={auto?'제조일 + 제품 관리 기간으로 자동 계산 · 직접 고치면 그 날짜 사용 · 지우면 다시 자동 계산':date_on?`${period_note(date_period)}`:'제조일이 없어 자동 계산 불가 · 기한 직접 입력'} entry={value.expiry_at} onChange={expiry_at=>set({expiry_at,expiry_manual:auto&&expiry_at.value.trim()!==''})}/>
 <DateLotField title="로트 번호" missing={lot_empty&&Boolean(lot_problem)} info={lot_info} entry={value.lot} onChange={lot=>set({lot,lot_enabled:lot.value.trim()!==''})}/>{extra}</div>
 {/* 12/9(발견 사항 59): LOT를 비워 둘 때 국가별 생략 조건. 싱가포르는 제조 공장·생산 로트 식별 대체 표시가 포장에 있을 때만 생략 가능(확인 체크). 조건 미충족은 빨간 칸·사유·최종 저장에서 알린다. */}
 {lot_empty&&value.country==='sg'&&<label className={styles.expiry_hint}><input type="checkbox" checked={value.lot_alternative===true} onChange={e=>set({lot_alternative:e.target.checked})}/> 제품 포장에 LOT 식별 표시가 이미 인쇄되어 있음 · 예) 배치 번호, 생산 코드, 제조 공장과 생산 로트를 추적할 수 있는 날짜 표시</label>}
 {/* 2026-12-11: 기한 자동 계산 불가 사유는 기한 제목 옆 ⓘ로 옮겼다. 기한 종류(소비기한·품질유지기한)가 비어 있으면 제품 관리에서 확인 필요. */}
 {!value.date_type&&<p className={styles.expiry_hint}>기한 종류는 제품 관리에서 확인 필요</p>}
 <LocalPartiesInput country={value.country} parties={value.local_parties??[]} onChange={local_parties=>set({local_parties,importer:null,operator:null})}/>
 {/* 2026-12-10(2단계)~2026-12-11: 여기 있던 "출력 전 확인" 상자는 담당자 요청("출력 전 확인 저거 그냥 빼 어차피 확인이라고 라벨 미리보기에 있잖아")으로 없앴다.
     모든 확인은 미리보기 줄 옆 [확인](output_checks.split_output_checks)에서 하고, 체크 값·최종 저장 차단 사유는 그대로다. */}
 {/* 12/3 PM: 수출자는 선택 항목이라 접어 둔다. */}
 <details><summary>수출자 (선택){value.exporter&&(value.exporter.name.value||value.exporter.address.value)?` · ${value.exporter.name.value||'입력됨'}`:''}{exporter_gap.length>0&&<span className={styles.warn}> · {exporter_gap.map(g=>g.replace('수출자 ','')).join('·')} 필요</span>}</summary><PartyInput title="수출자" party={value.exporter} default_country={exporter_default_country} with_contact required={exporter_gap.length>0} onChange={exporter=>set({exporter})}/></details></div>;
}
