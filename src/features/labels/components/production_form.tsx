'use client';
import type { ReactNode } from 'react';
import { cx, ui } from '../../../components/ui';
import type { Entry, LocalParty, Party, ProductionInput } from '../services/label_output';
import { operator_roles } from '../services/label_output';
import { empty_party, exporter_missing, parse_period, period_note } from '../services/workspace_state';
import styles from '../../../app/labels/labels.module.css';
const role_names:Record<string,string>={importer:'수입자',food_business_operator:'식품사업자',distributor:'유통업자',agent:'대리인'};
const date_type_names:Record<string,string>={best_before:'품질유지기한',use_by:'소비기한'};
// 칸 폭은 내용 길이에 맞춘 고정 폭 클래스(w_*)로 정한다. 12/3 PM 요청: 가로폭이 과하게 길지 않게.
type Width = 'w_date'|'w_short'|'w_mid'|'w_name'|'w_addr';
// 12/3 화면 정리(PM): "자료 확인" 체크를 모두 없앴다. 모든 칸은 값을 입력하면 확인한 값으로 본다(빈 칸은 미확인). 날짜·사업자 검증은 review_production이 그대로 한다.
// required: 비어 있으면 입력칸 외곽을 빨간색으로 표시한다(12/3 PM).
function EntryInput({title,entry,onChange,width,date=false,required=false}:{title:string;entry:Entry;onChange:(v:Entry)=>void;width:Width;date?:boolean;required?:boolean}) {
 const empty=!entry.value.trim();
 return <div className={`${styles.field} ${styles[width]}`}><label>{title}<input className={`${cx(ui.input)} ${required&&empty?styles.missing_input:''}`} aria-invalid={required&&empty?true:undefined} type={date?'date':'text'} value={entry.value} onChange={e=>onChange({value:e.target.value,confirmed:e.target.value.trim()!==''})}/></label></div>;
}
function CountryInput({party,onChange,required=false}:{party:Party;onChange:(p:Party)=>void;required?:boolean}) {
 return <label className={`${styles.field} ${styles.w_short}`}>소재국<input className={`${cx(ui.input)} ${required&&!party.country.trim()?styles.missing_input:''}`} value={party.country} maxLength={2} placeholder="코드" onChange={e=>onChange({...party,country:e.target.value.toUpperCase()})}/></label>;
}
// required: 선택 항목이라도 한 칸을 입력하기 시작하면 나머지 칸을 빨간 테두리로 요구한다(수출자).
function PartyInput({title,party,required=false,onChange}:{title:string;party:Party|null;required?:boolean;onChange:(p:Party)=>void}) {
 const p=party??empty_party();
 return <fieldset className={styles.party}><legend>{title}</legend><div className={styles.row_fields}><EntryInput title="사업자명" width="w_name" required={required} entry={p.name} onChange={name=>onChange({...p,name})}/><EntryInput title="주소" width="w_addr" required={required} entry={p.address} onChange={address=>onChange({...p,address})}/><CountryInput party={p} required={required} onChange={onChange}/></div></fieldset>;
}
// S2-B: 수입자와 현지 책임사업자를 한 목록으로 입력한다. 사업자마다 역할을 고르며 여러 명을 추가할 수 있다.
function LocalPartiesInput({country,parties,onChange}:{country:ProductionInput['country'];parties:LocalParty[];onChange:(list:LocalParty[])=>void}) {
 const roles=operator_roles[country];
 const update=(index:number,next:LocalParty)=>onChange(parties.map((p,i)=>i===index?next:p));
 return <fieldset className={`${styles.party} ${parties.length?'':styles.missing_group}`}><legend>현지 사업자 (수입자·책임사업자)</legend>
  {parties.map((p,i)=><div key={i} className={styles.row_fields}>
   <label className={`${styles.field} ${styles.w_mid}`}>역할<select className={`${cx(ui.input)} ${p.role?'':styles.missing_input}`} value={p.role} onChange={e=>update(i,{...p,role:e.target.value})}><option value="">미확인</option>{roles.map(role=><option key={role} value={role}>{role_names[role]}</option>)}</select></label>
   <EntryInput title="사업자명" width="w_name" required entry={p.name} onChange={name=>update(i,{...p,name})}/><EntryInput title="주소" width="w_addr" required entry={p.address} onChange={address=>update(i,{...p,address})}/><CountryInput party={p} required onChange={next=>update(i,{...next,role:p.role})}/>
   <button type="button" className={styles.btn_small} onClick={()=>{if(window.confirm('이 현지 사업자 입력을 목록에서 뺄까요?'))onChange(parties.filter((_,j)=>j!==i));}}>빼기</button>
  </div>)}
  <button type="button" className={styles.btn_small} onClick={()=>onChange([...parties,{...empty_party(),role:''}])}>현지 사업자 추가</button>
 </fieldset>;
}
// 12/3 화면 정리(PM): 안내 문단·기한 유형 줄·"다른 생산분으로 전환"·접힘을 없앴다. 기한 칸 이름은 제품 관리의 기한 종류를 따른다.
// 기한은 제품 관리 기한(기간)을 읽을 수 있으면 자동 계산값을 보여 주고(workspace의 with_auto_expiry), 못 읽으면 직접 입력받는다.
// 완제품 제조원은 PM 결정으로 입력받지 않는다(항상 혜윰). 라벨의 제조원 줄은 필수 문구에서 직접 수정한다.
// extra: 첫 줄(제조일·기한·로트) 끝에 붙일 칸. 라벨 탭 부착 면적 입력에 쓴다.
export function ProductionForm({value,date_period,extra,onChange}:{value:ProductionInput;date_period?:unknown;extra?:ReactNode;onChange:(v:ProductionInput)=>void}) {
 const set=(v:Partial<ProductionInput>)=>onChange({...value,...v});
 const exporter_gap=exporter_missing(value.exporter);
 const auto=Boolean(parse_period(date_period));
 const expiry_title=value.date_type?date_type_names[value.date_type]??'기한':'기한 (제품 관리에서 기한 종류 확인 필요)';
 return <div className={styles.production_form}><div className={styles.row_fields}>
 {/* 12/3 PM: 기한은 제품 관리 기한(기간)으로 자동 계산하고 따로 표시하지 않는다(계산 결과는 라벨 미리보기에 나온다). 기간을 못 읽을 때만 직접 입력 칸을 보인다. */}
 <EntryInput title="제조일" width="w_date" date required entry={value.manufactured_at} onChange={manufactured_at=>set({manufactured_at})}/>
 {!auto&&<EntryInput title={value.date_type?`${expiry_title} (직접 입력)`:'기한 (직접 입력)'} width="w_date" date required entry={value.expiry_at} onChange={expiry_at=>set({expiry_at})}/>}
 <EntryInput title="로트 번호" width="w_mid" required entry={value.lot} onChange={lot=>set({lot})}/>{extra}</div>
 {/* 12/4(PR #26 의견): 직접 입력 사유는 칸 제목에 길게 넣지 않고(칸 정렬 깨짐) 한 줄 안내로 따로 둔다. 기한 종류가 비어 있으면 제품 관리에서 확인 필요. */}
 {!auto&&<p className={styles.expiry_hint}>{period_note(date_period)}{value.date_type?'':' 기한 종류도 제품 관리에서 확인이 필요해요.'}</p>}
 <LocalPartiesInput country={value.country} parties={value.local_parties??[]} onChange={local_parties=>set({local_parties,importer:null,operator:null})}/>
 {/* 12/3 PM: 수출자는 선택 항목이라 접어 둔다. */}
 <details><summary>수출자 (선택){value.exporter&&(value.exporter.name.value||value.exporter.address.value)?` · ${value.exporter.name.value||'입력됨'}`:''}{exporter_gap.length>0&&<span className={styles.warn}> · {exporter_gap.map(g=>g.replace('수출자 ','')).join('·')} 필요</span>}</summary><PartyInput title="수출자" party={value.exporter} required={exporter_gap.length>0} onChange={exporter=>set({exporter})}/></details></div>;
}
