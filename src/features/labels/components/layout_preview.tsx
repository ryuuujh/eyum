import { useEffect, useState } from 'react';
import type { AreaInput } from '../services/draft_storage';
import type { LabelCountry } from '../services/label_generator';
import type { PrintMark } from '../services/print_mark';
import { layout_targets, measure_layout, type LayoutResult, type LayoutTarget } from '../services/label_exact_pdf';
import { min_x_height_mm } from '../services/output_checks';
import styles from '../../../app/labels/labels.module.css';

type Props = {
  area: AreaInput; country: LabelCountry; mark: PrintMark|null; content_key: string;
  disabled: boolean; has_panel: boolean; on_compact: (compact:boolean)=>void;
};
const titles = {all:'한 장 전체',info:'제품 정보',nutrition:'영양 정보'};

export function LayoutPreview({area,country,content_key,mark,disabled,has_panel,on_compact}:Props) {
  const {targets,missing}=layout_targets(area,has_panel,mark);
  const signature=JSON.stringify(targets);
  const [measured,set_measured]=useState<{key:string; signature:string; results:LayoutResult[]}|null>(null);
  useEffect(()=>{
    const requested:LayoutTarget[]=JSON.parse(signature);
    if(!requested.length)return;
    const controller=new AbortController();
    const timer=setTimeout(async()=>{
      const source=document.querySelector('#label_print_source [data-label-sheet]');
      let results:LayoutResult[]=[];
      try {
        if(source)results=await measure_layout(source,requested,min_x_height_mm(country),controller.signal);
      } catch {
        // 측정하지 못한 경우 과거 결과를 재사용하지 않는다.
      }
      if(!controller.signal.aborted)set_measured({key:content_key,signature,results});
    },220);
    return ()=>{controller.abort();clearTimeout(timer);};
  },[signature,country,content_key]);
  const results=measured?.key===content_key&&measured.signature===signature?measured.results:null;
  const current=results?.filter(r=>!r.alternative);
  const alternative=results?.find(r=>r.alternative);
  const hints=[...new Set(current?.flatMap(r=>r.reasons)??[])];
  const extra=current?.find(r=>r.part==='all')?.excess;
  return <section className={styles.layout_preview} aria-label="인쇄 전 면적 확인">
    <div className={styles.country_review_head}>
      <strong>인쇄 전 면적 확인</strong>
      <label><input type="checkbox" checked={area.compact===true} disabled={disabled}
        onChange={e=>on_compact(e.target.checked)}/> 글자 크기 유지 · 간격 좁히기</label>
    </div>
    <div aria-live="polite" className={styles.layout_results}>
      {missing.map(part=><div key={part}>{titles[part]}의 가로·세로를 확인하세요.</div>)}
      {!!targets.length&&(!results?<span>인쇄 서식으로 측정 중…</span>:!results.length&&<span className={styles.warn}>측정 실패 · 글꼴과 미리보기를 확인하세요.</span>)}
      {current?.map(r=><div className={styles.layout_line} key={r.part}>
        <span>{titles[r.part]}{r.estimate?' (예상)':''} · 폭 {r.area.width_mm} mm</span>
        <strong className={r.excess||r.reasons.length?styles.warn:''}>
          {r.height===null?'측정 불가':r.height.toFixed(1)+' / '+r.area.height_mm+' mm'+(r.excess?' · '+r.excess.toFixed(1)+' mm 초과':'')}
        </strong>
      </div>)}
      {alternative?.height!=null&&<div>{area.compact?'기본 간격':'좁은 간격'}으로 한 장에 배치하면 높이 {alternative.height.toFixed(1)} mm가 필요합니다.</div>}
      {hints.map(h=><div className={styles.warn} key={h}>{h}</div>)}
    </div>
    {extra&&has_panel?<p>한 장에 들어가지 않습니다. 분리할 때는 제품 정보와 영양 정보를 붙일 곳을 각각 실측해 입력하세요.</p>:null}
    <p>필요 높이 / 부착 높이 · 하단 여유 0.3 mm 포함. 분리 면적이 없으면 전체 면적으로 예상합니다. 미확정 문구에 따라 높이가 달라지며 출력 전에 다시 검사합니다.</p>
  </section>;
}
