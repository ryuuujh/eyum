'use client';
import { cx, ui } from '../../../components/ui';
import type { Entry, Party, ProductionInput } from '../services/label_output';
import { operator_roles } from '../services/label_output';
import { change_entry, empty_party, change_batch } from '../services/workspace_state';
import styles from '../../../app/labels/labels.module.css';
const role_names:Record<string,string>={importer:'수입자',food_business_operator:'식품사업자',distributor:'유통업자',agent:'대리인'};
function EntryInput({title,entry,onChange,date=false}:{title:string;entry:Entry;onChange:(v:Entry)=>void;date?:boolean}) {
 return <div className={styles.field}><label>{title}<input className={cx(ui.input)} type={date?'date':'text'} value={entry.value} onChange={e=>onChange(change_entry(entry,e.target.value))}/></label><label className={styles.confirm_line}><input type="checkbox" checked={entry.confirmed} disabled={!entry.value.trim()} onChange={e=>onChange({...entry,confirmed:e.target.checked})}/> 자료 확인</label></div>;
}
function PartyInput({title,party,onChange}:{title:string;party:Party|null;onChange:(p:Party)=>void}) {
 const p=party??empty_party();
 return <fieldset className={styles.party}><legend>{title}</legend><EntryInput title="사업자명" entry={p.name} onChange={name=>onChange({...p,name})}/><EntryInput title="주소" entry={p.address} onChange={address=>onChange({...p,address})}/><label className={styles.field}>소재국 코드 (예: FR, SG, KR)<input className={cx(ui.input)} value={p.country} maxLength={2} onChange={e=>onChange({...p,country:e.target.value.toUpperCase(),address:{...p.address,confirmed:false}})}/></label></fieldset>;
}
export function ProductionForm({value,onChange}:{value:ProductionInput;onChange:(v:ProductionInput)=>void}) {
 const set=(v:Partial<ProductionInput>)=>onChange({...value,...v});
 return <div className={styles.production_form}><p className={styles.muted}>제품 원자료와 별도 관리합니다. 입력값을 확인한 뒤 초안을 생성하세요. 미확인 값은 표시하지 않습니다.</p><div className={styles.production_grid}>
 <label className={styles.field}>생산분 식별자<input className={cx(ui.input)} value={value.batch_id} onChange={e=>onChange(change_batch(value,e.target.value))}/></label><label className={styles.field}>수출 건 식별자<input className={cx(ui.input)} value={value.export_id} onChange={e=>set({export_id:e.target.value})}/></label>
 <EntryInput title="제조일" date entry={value.manufactured_at} onChange={manufactured_at=>set({manufactured_at})}/><EntryInput title="실제 기한" date entry={value.expiry_at} onChange={expiry_at=>set({expiry_at})}/>
 <label className={styles.field}>기한 유형<select className={cx(ui.input)} value={value.date_type??''} onChange={e=>set({date_type:e.target.value==='best_before'?'best_before':e.target.value==='use_by'?'use_by':null,expiry_at:{...value.expiry_at,confirmed:false}})}><option value="">미확인</option><option value="best_before">품질유지기한</option><option value="use_by">소비기한</option></select></label>
 <EntryInput title="로트 번호" entry={value.lot} onChange={lot=>set({lot})}/></div>
 <details><summary>제조원·수출자·수입자·현지 책임사업자 입력</summary><div className={styles.production_grid}>
 <PartyInput title="완제품 제조원" party={value.manufacturer} onChange={manufacturer=>set({manufacturer})}/><PartyInput title="수출자" party={value.exporter} onChange={exporter=>set({exporter})}/><PartyInput title="수입자" party={value.importer} onChange={importer=>set({importer})}/><div><label className={styles.field}>현지 책임사업자 역할<select className={cx(ui.input)} value={value.operator?.role??''} onChange={e=>set({operator:e.target.value?{...(value.operator??empty_party()),role:e.target.value}:null})}><option value="">미확인</option>{operator_roles[value.country].map(role=><option key={role} value={role}>{role_names[role]}</option>)}</select></label><PartyInput title="현지 책임사업자" party={value.operator} onChange={p=>set({operator:{...p,role:value.operator?.role??''}})}/></div></div></details></div>;
}
