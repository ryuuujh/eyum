'use client';
import { cx, ui } from '../../../components/ui';
import type { Entry, LocalParty, Party, ProductionInput } from '../services/label_output';
import { operator_roles } from '../services/label_output';
import { change_entry, empty_party } from '../services/workspace_state';
import styles from '../../../app/labels/labels.module.css';
const role_names:Record<string,string>={importer:'수입자',food_business_operator:'식품사업자',distributor:'유통업자',agent:'대리인'};
const date_type_names:Record<string,string>={best_before:'품질유지기한',use_by:'소비기한'};
function EntryInput({title,entry,onChange,date=false}:{title:string;entry:Entry;onChange:(v:Entry)=>void;date?:boolean}) {
 return <div className={styles.field}><label>{title}<input className={cx(ui.input)} type={date?'date':'text'} value={entry.value} onChange={e=>onChange(change_entry(entry,e.target.value))}/></label><label className={styles.confirm_line}><input type="checkbox" checked={entry.confirmed} disabled={!entry.value.trim()} onChange={e=>onChange({...entry,confirmed:e.target.checked})}/> 자료 확인</label></div>;
}
function CountryInput({party,onChange}:{party:Party;onChange:(p:Party)=>void}) {
 return <label className={styles.field}>소재국 코드 (예: FR, SG, KR)<input className={cx(ui.input)} value={party.country} maxLength={2} onChange={e=>onChange({...party,country:e.target.value.toUpperCase(),address:{...party.address,confirmed:false}})}/></label>;
}
function PartyInput({title,party,onChange}:{title:string;party:Party|null;onChange:(p:Party)=>void}) {
 const p=party??empty_party();
 return <fieldset className={styles.party}><legend>{title}</legend><EntryInput title="사업자명" entry={p.name} onChange={name=>onChange({...p,name})}/><EntryInput title="주소" entry={p.address} onChange={address=>onChange({...p,address})}/><CountryInput party={p} onChange={onChange}/></fieldset>;
}
// S2-B: 완제품 제조원 이름은 제품 관리 확인값을 읽기 전용으로 보여 주고, 주소와 소재국만 입력받는다.
function ManufacturerInput({party,master_name,onChange}:{party:Party|null;master_name:string|null;onChange:(p:Party)=>void}) {
 const p=party??empty_party();
 return <fieldset className={styles.party}><legend>완제품 제조원</legend>
  <p>사업자명: {master_name??'제품 관리에서 확인 필요'} <span className={styles.muted}>(제품 관리 값 · 라벨에서 수정하지 않음)</span></p>
  {master_name?<><EntryInput title="주소" entry={p.address} onChange={address=>onChange({...p,address})}/><CountryInput party={p} onChange={onChange}/></>:<p className={styles.warn}>제품 관리의 완제품 제조원이 확인되기 전까지 제조원 표시는 보류됩니다.</p>}
 </fieldset>;
}
// S2-B: 수입자와 현지 책임사업자를 한 목록으로 입력한다. 사업자마다 역할을 고르며 여러 명을 추가할 수 있다.
function LocalPartiesInput({country,parties,onChange}:{country:ProductionInput['country'];parties:LocalParty[];onChange:(list:LocalParty[])=>void}) {
 const roles=operator_roles[country];
 const update=(index:number,next:LocalParty)=>onChange(parties.map((p,i)=>i===index?next:p));
 return <fieldset className={styles.party}><legend>현지 사업자 (수입자·책임사업자)</legend>
  <p className={styles.muted}>{country==='fr'?'EU 소재 사업자만 표시 후보가 됩니다.':'싱가포르 소재 사업자만 표시 후보가 됩니다.'} 역할이 수입자인 사업자는 수입자 행에도 표시됩니다.</p>
  {parties.length===0&&<p className={styles.muted}>등록된 현지 사업자 없음 · 수입자·책임사업자 행은 보류됩니다.</p>}
  {parties.map((p,i)=><div key={i} className={styles.detail}>
   <label className={styles.field}>역할<select className={cx(ui.input)} value={p.role} onChange={e=>update(i,{...p,role:e.target.value})}><option value="">미확인</option>{roles.map(role=><option key={role} value={role}>{role_names[role]}</option>)}</select></label>
   <EntryInput title="사업자명" entry={p.name} onChange={name=>update(i,{...p,name})}/><EntryInput title="주소" entry={p.address} onChange={address=>update(i,{...p,address})}/><CountryInput party={p} onChange={next=>update(i,{...next,role:p.role})}/>
   <button type="button" className={cx(ui.btnSecondary)} onClick={()=>{if(window.confirm('이 현지 사업자 입력을 목록에서 뺄까요?'))onChange(parties.filter((_,j)=>j!==i));}}>목록에서 빼기</button>
  </div>)}
  <button type="button" className={cx(ui.btnSecondary)} onClick={()=>onChange([...parties,{...empty_party(),role:''}])}>현지 사업자 추가</button>
 </fieldset>;
}
export function ProductionForm({value,master_name,onChange,onSwitchBatch}:{value:ProductionInput;master_name:string|null;onChange:(v:ProductionInput)=>void;onSwitchBatch:()=>void}) {
 const set=(v:Partial<ProductionInput>)=>onChange({...value,...v});
 return <div className={styles.production_form}><p className={styles.muted}>제품 원자료와 별도 관리합니다. 입력값을 확인한 뒤 초안을 생성하세요. 미확인 값은 표시하지 않습니다. 생산분·수출 건 구분값은 자동으로 관리됩니다.</p><div className={styles.production_grid}>
 <EntryInput title="제조일" date entry={value.manufactured_at} onChange={manufactured_at=>set({manufactured_at})}/><EntryInput title="실제 기한" date entry={value.expiry_at} onChange={expiry_at=>set({expiry_at})}/>
 <p className={styles.field}>기한 유형: {value.date_type?date_type_names[value.date_type]:'제품 관리에서 확인 필요'} <span className={styles.muted}>(제품 관리의 기한 종류 사용)</span></p>
 <EntryInput title="로트 번호" entry={value.lot} onChange={lot=>set({lot})}/></div>
 <button type="button" className={cx(ui.btnSecondary)} onClick={onSwitchBatch}>다른 생산분으로 전환</button>
 <details><summary>제조원·현지 사업자 입력</summary><div className={styles.production_grid}>
 <ManufacturerInput party={value.manufacturer} master_name={master_name} onChange={manufacturer=>set({manufacturer})}/>
 <LocalPartiesInput country={value.country} parties={value.local_parties??[]} onChange={local_parties=>set({local_parties,importer:null,operator:null})}/>
 </div></details>
 <details><summary>선택 항목: 수출자 (표시 의무·관리 주체 협의 중)</summary><PartyInput title="수출자" party={value.exporter} onChange={exporter=>set({exporter})}/></details></div>;
}
