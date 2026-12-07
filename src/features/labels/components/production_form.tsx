'use client';
import type { ChangeEvent, ReactNode } from 'react';
import { cx, ui } from '../../../components/ui';
import type { Entry, LocalParty, Party, ProductionInput } from '../services/label_output';
import { operator_roles } from '../services/label_output';
import { empty_party, empty_local_party, exporter_default_country, exporter_missing, expiry_is_manual, parse_period, period_note } from '../services/workspace_state';
import { iso_country_codes, is_iso_country, country_label } from '../services/country_codes';
import { party_from_saved, party_origin, party_option_value, party_pick, type SavedParty } from '../services/local_party_store';
import styles from '../../../app/labels/labels.module.css';
const role_names:Record<string,string>={importer:'수입자',food_business_operator:'식품사업자',distributor:'유통업자',agent:'대리인'};
// 칸 폭은 내용 길이에 맞춘 고정 폭 클래스(w_*)로 정한다. 12/3 PM 요청: 가로폭이 과하게 길지 않게.
type Width = 'w_date'|'w_short'|'w_mid'|'w_name'|'w_addr';
// 12/3 화면 정리(PM): "자료 확인" 체크를 모두 없앴다. 모든 칸은 값을 입력하면 확인한 값으로 본다(빈 칸은 미확인). 날짜·사업자 검증은 review_production이 그대로 한다.
// required: 비어 있으면 입력칸 외곽을 빨간색으로 표시한다(12/3 PM).
function EntryInput({title,entry,onChange,width,date=false,required=false,list,on_input}:{title:string;entry:Entry;onChange:(v:Entry)=>void;width:Width;date?:boolean;required?:boolean;list?:string;on_input?:(event:ChangeEvent<HTMLInputElement>)=>void}) {
 const empty=!entry.value.trim();
 return <div className={`${styles.field} ${styles[width]}`}><label>{title}<input className={`${cx(ui.input)} ${required&&empty?styles.missing_input:''}`} aria-invalid={required&&empty?true:undefined} type={date?'date':'text'} list={list} value={entry.value} onChange={e=>{onChange({value:e.target.value,confirmed:e.target.value.trim()!==''});on_input?.(e);}}/></label></div>;
}
// 12/6(E14): 소재국은 ISO 3166-1 두 글자 코드. 입력하면 목록(datalist)에서 고를 수 있고, 맞는 코드면 국가 이름을 작게 보여 준다. 목록에 없는 코드는 빨간 칸 + "목록에 없는 코드"로 알린다.
function CountryInput({party,onChange,required=false}:{party:Party;onChange:(p:Party)=>void;required?:boolean}) {
 const code=party.country.trim();
 const invalid=code!==''&&!is_iso_country(code);
 return <label className={`${styles.field} ${styles.w_short}`} title="ISO 3166-1 두 글자 국가 코드예요. 예: FR 프랑스, SG 싱가포르, KR 대한민국. 목록에서 고르거나 직접 입력하세요.">소재국<input list="label_country_codes" className={`${cx(ui.input)} ${(required&&!code)||invalid?styles.missing_input:''}`} aria-invalid={invalid||(required&&!code)?true:undefined} value={party.country} maxLength={2} placeholder="코드" onChange={e=>onChange({...party,country:e.target.value.toUpperCase()})}/>
  {code&&<span className={`${styles.country_hint} ${invalid?styles.warn:''}`}>{invalid?'목록에 없는 코드':country_label(code)}</span>}</label>;
}
// required: 선택 항목이라도 한 칸을 입력하기 시작하면 나머지 칸을 빨간 테두리로 요구한다(수출자).
// default_country: 아직 입력이 없는(party=null) 새 입력칸에만 보여 주는 소재국 기본값(수출자 KR). 이미 있는 값은 바꾸지 않는다.
// with_contact: 연락처(선택) 칸을 함께 보인다(수출자만, 12/7). 연락처는 필수가 아니며 비워 두면 라벨에 넣지 않는다.
function PartyInput({title,party,required=false,default_country='',with_contact=false,onChange}:{title:string;party:Party|null;required?:boolean;default_country?:string;with_contact?:boolean;onChange:(p:Party)=>void}) {
 const p=party??{...empty_party(),country:default_country};
 return <fieldset className={styles.party}><legend>{title}</legend><div className={styles.row_fields}><EntryInput title="사업자명" width="w_name" required={required} entry={p.name} onChange={name=>onChange({...p,name})}/><EntryInput title="주소" width="w_addr" required={required} entry={p.address} onChange={address=>onChange({...p,address})}/><CountryInput party={p} required={required} onChange={onChange}/>
  {with_contact&&<label className={`${styles.field} ${styles.w_addr}`}>연락처 (선택)<input className={cx(ui.input)} value={p.contact??''} maxLength={60} placeholder="전화·이메일 등" onChange={e=>onChange({...p,contact:e.target.value})}/></label>}</div></fieldset>;
}
// 12/7: 제목 옆 [직접 입력] 체크 + 입력칸(제조일·기한·로트 번호 공통). 체크를 끄면 칸이 잠기고(입력해 둔 값은 남김), locked면 체크를 바꿀 수 없다(제품 관리 기간을 읽을 수 없어 기한을 꼭 직접 입력해야 하는 경우 등).
function CheckedField({title,type='text',checked,locked=false,lock_note,entry,onCheck,onChange}:{title:string;type?:'text'|'date';checked:boolean;locked?:boolean;lock_note?:string;entry:Entry;onCheck:(on:boolean)=>void;onChange:(v:Entry)=>void}) {
 const missing=checked&&!entry.value.trim();
 return <div className={`${styles.field} ${styles.checked_field}`}>
  <span className={styles.date_title}>{title} <label className={styles.date_toggle} title={locked?lock_note:undefined}><input type="checkbox" checked={checked} disabled={locked} onChange={e=>onCheck(e.target.checked)}/>직접 입력</label></span>
  <input className={`${cx(ui.input)} ${missing?styles.missing_input:''}`} aria-label={title} aria-invalid={missing?true:undefined} type={type} disabled={!checked} value={entry.value} onChange={e=>onChange({value:e.target.value,confirmed:e.target.value.trim()!==''})}/>
 </div>;
}
// S2-B: 수입자와 현지 책임사업자를 한 목록으로 입력한다. 사업자마다 역할을 고르며 여러 명을 추가할 수 있다.
// 12/7: saved = 저장된 사업자(이 수출국). 사업자명 칸에서 목록(datalist)으로 고르면 주소·소재국 코드·역할을 채운다(주소가 비어 있는 새 줄에만, 직접 입력한 값은 덮지 않음).
// 고른 뒤에도 이 라벨에서 따로 수정할 수 있고 저장된 사업자는 바뀌지 않는다. 불러온 사업자는 줄 아래 작은 글씨로 구분한다.
function LocalPartiesInput({country,parties,saved,saved_mode,onChange}:{country:ProductionInput['country'];parties:LocalParty[];saved:SavedParty[];saved_mode:'mock'|'db';onChange:(list:LocalParty[])=>void}) {
 const roles=operator_roles[country];
 const update=(index:number,next:LocalParty)=>onChange(parties.map((p,i)=>i===index?next:p));
 return <fieldset className={`${styles.party} ${parties.length?'':styles.missing_group}`}><legend>현지 사업자 (수입자·책임사업자)</legend>
  {parties.map((p,i)=><div key={i} className={`${styles.row_fields} ${i>0?styles.party_sep:''}`}>
   <label className={`${styles.field} ${styles.w_mid}`}>역할<select className={`${cx(ui.input)} ${p.role?'':styles.missing_input}`} value={p.role} onChange={e=>update(i,{...p,role:e.target.value})}><option value="">미확인</option>{roles.map(role=><option key={role} value={role}>{role_names[role]}</option>)}</select></label>
   <EntryInput title="사업자명" width="w_name" required list={saved.length?'label_saved_parties':undefined} entry={p.name} onChange={name=>update(i,{...p,name})}
    on_input={e=>{
     // 목록에서 고른 경우(브라우저가 insertReplacementText로 알림)에만 채운다. 타이핑 중 이름이 우연히 같아져도 주소를 덮지 않는다.
     const picked=(e.nativeEvent as InputEvent).inputType==='insertReplacementText'&&!p.address.value.trim()&&!p.saved_id?party_pick(saved,e.target.value):undefined;
     if(picked)update(i,{...party_from_saved(picked),role:p.role||picked.role});
    }}/><EntryInput title="주소" width="w_addr" required entry={p.address} onChange={address=>update(i,{...p,address})}/><CountryInput party={p} required onChange={next=>update(i,{...next,role:p.role})}/>
   <button type="button" className={styles.btn_small} onClick={()=>{if(window.confirm('이 현지 사업자 입력을 목록에서 뺄까요?'))onChange(parties.filter((_,j)=>j!==i));}}>빼기</button>
   {party_origin(country,p)!=='none'&&<p className={styles.party_origin}>{{saved:'저장된 사업자를 불러왔어요 · 이 라벨에서 고쳐도 저장된 사업자는 그대로예요',modified:'저장된 사업자를 이 라벨에서 고쳤어요 · 저장하면 새 사업자로 저장되고 원래 저장된 사업자는 그대로예요',role_changed:saved_mode==='db'?'저장된 사업자의 역할만 바꿨어요 · 이 라벨에만 적용되고 기업 공용 사업자의 역할은 바뀌지 않아요':'저장된 사업자의 역할만 바꿨어요 · 저장하면 저장된 사업자의 역할을 새 역할로 기억해요(이름·주소는 그대로)'}[party_origin(country,p) as 'saved'|'modified'|'role_changed']}</p>}
  </div>)}
  {saved.length>0&&<datalist id="label_saved_parties">{saved.map(s=><option key={s.id} value={party_option_value(saved,s)}>{`${s.address} (${s.country_code})`}</option>)}</datalist>}
  <button type="button" className={styles.btn_small} onClick={()=>onChange([...parties,empty_local_party(country)])}>현지 사업자 추가</button>
 </fieldset>;
}
// 12/3 화면 정리(PM): 안내 문단·기한 유형 줄·"다른 생산분으로 전환"·접힘을 없앴다. 기한 칸 이름은 제품 관리의 기한 종류를 따른다.
// 기한은 제품 관리 기한(기간)을 읽을 수 있으면 자동 계산값을 보여 주고(workspace의 with_auto_expiry), 못 읽으면 직접 입력받는다.
// 완제품 제조원은 PM 결정으로 입력받지 않는다(항상 혜윰). 라벨의 제조원 줄은 필수 문구에서 직접 수정한다.
// extra: 첫 줄(제조일·기한·로트) 끝에 붙일 칸. 라벨 탭 부착 면적 입력에 쓴다.
export function ProductionForm({value,date_period,extra,saved_parties=[],saved_mode='mock',onChange}:{value:ProductionInput;date_period?:unknown;extra?:ReactNode;saved_parties?:SavedParty[];saved_mode?:'mock'|'db';onChange:(v:ProductionInput)=>void}) {
 const set=(v:Partial<ProductionInput>)=>onChange({...value,...v});
 const exporter_gap=exporter_missing(value.exporter);
 const date_on=value.manufactured_enabled!==false;
 const auto=Boolean(parse_period(date_period))&&date_on;
 const expiry_manual=expiry_is_manual(value,date_period); // 기한 칸이 직접 입력 상태인지
 const expiry_forced=!auto; // 체크와 상관없이 직접 입력이어야 하는 경우(잠김)
 return <div className={styles.production_form}>
 <datalist id="label_country_codes">{iso_country_codes.map(code=><option key={code} value={code}>{country_label(code)}</option>)}</datalist><div className={styles.row_fields}>
 {/* 12/7: 제조일·기한·로트 번호 모두 제목 옆 [직접 입력] 체크(기본: 제조일·로트는 체크, 기한은 제품 관리 기간으로 자동 계산).
     - 제조일 체크를 끄면 제조일을 입력하지 않고 라벨에서도 뺀다(기한은 직접 입력).
     - 기한 체크를 켜면 자동 계산 대신 직접 정정한 기한을 쓴다. 기간을 못 읽거나 제조일을 입력하지 않으면 켜진 채 잠긴다.
     - 로트 번호 체크를 끄면 로트를 입력하지 않고 라벨에서도 뺀다. */}
 <CheckedField title="제조일" type="date" checked={date_on} entry={value.manufactured_at} onCheck={on=>set({manufactured_enabled:on})} onChange={manufactured_at=>set({manufactured_at})}/>
 <CheckedField title="기한" type="date" checked={expiry_manual} locked={expiry_forced} lock_note={expiry_forced?(date_on?'제품 관리 기간을 읽을 수 없어 기한을 직접 입력해야 해요.':'제조일을 입력하지 않아 기한을 직접 입력해야 해요.'):undefined} entry={value.expiry_at} onCheck={on=>set({expiry_manual:on})} onChange={expiry_at=>set({expiry_at})}/>
 <CheckedField title="로트 번호" checked={value.lot_enabled!==false} entry={value.lot} onCheck={on=>set({lot_enabled:on})} onChange={lot=>set({lot})}/>{extra}</div>
 {/* 12/4(PR #26 의견): 직접 입력 사유는 칸 제목에 길게 넣지 않고(칸 정렬 깨짐) 한 줄 안내로 따로 둔다. 기한 종류가 비어 있으면 제품 관리에서 확인 필요. */}
 {/* 12/7: 칸 제목은 항상 "기한"이다. 기한 종류(소비기한·품질유지기한) 확인이 필요하면 이 안내와 라벨 검토 결과가 알린다. */}
 {(!auto||!value.date_type)&&<p className={styles.expiry_hint}>{!auto?(date_on?period_note(date_period):'제조일을 입력하지 않아 기한을 자동 계산할 수 없어요. 기한을 직접 입력하세요.'):''}{value.date_type?'':`${auto?'':' '}기한 종류도 제품 관리에서 확인이 필요해요.`}</p>}
 <LocalPartiesInput country={value.country} parties={value.local_parties??[]} saved={saved_parties} saved_mode={saved_mode} onChange={local_parties=>set({local_parties,importer:null,operator:null})}/>
 {/* 12/3 PM: 수출자는 선택 항목이라 접어 둔다. */}
 <details><summary>수출자 (선택){value.exporter&&(value.exporter.name.value||value.exporter.address.value)?` · ${value.exporter.name.value||'입력됨'}`:''}{exporter_gap.length>0&&<span className={styles.warn}> · {exporter_gap.map(g=>g.replace('수출자 ','')).join('·')} 필요</span>}</summary><PartyInput title="수출자" party={value.exporter} default_country={exporter_default_country} with_contact required={exporter_gap.length>0} onChange={exporter=>set({exporter})}/></details></div>;
}
