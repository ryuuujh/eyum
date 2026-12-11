import type { FrCnRow } from "./fr_cn_candidates";
import type { SgHsListIds } from "./sg_hs_candidates";
import { format_sg_code } from "./sg_hs_view";
import styles from "./regulations.module.css";

export async function request_fr_cn(hs6: string, signal: AbortSignal): Promise<FrCnRow[]> {
  const response = await fetch(`/api/regulations/fr_cn_candidates?hs6=${hs6}`, { signal, cache: "no-store" });
  if (!response.ok) throw new Error("cn_request_failed");
  return response.json();
}

export function FrCnSummary({ rows, hs6, failed, retry, ids, open, toggle }: {
  rows?: FrCnRow[]; hs6: string | null; failed: boolean; retry: () => void;
  ids: SgHsListIds; open: boolean; toggle: () => void;
}) {
  return <div className={styles.sg_hs} aria-live="polite">
    <h4>EU CN 8자리 후보 · 2026년</h4>
    {!hs6 ? <p>제품에 HS 6자리를 등록하면 후보를 조회할 수 있어요.</p>
      : failed ? <p>후보 자료를 불러오지 못했어요. <button type="button" onClick={retry}>다시 시도</button></p>
      : !rows ? <p>EU CN 후보를 불러오는 중이에요.</p>
      : <><p className={styles.sg_hs_title}>후보 {rows.length}개</p>
        <p>{rows.length ? `HS ${hs6}로 시작하는 코드입니다. 제품 특성과 공식 품명을 대조하세요.`
          : `2026년 자료에서 HS ${hs6}로 시작하는 CN 코드를 찾지 못했어요.`}</p>
        {rows.length > 0 && <button type="button" id={ids.toggle} className={styles.evidence_toggle} aria-expanded={open} aria-controls={ids.panel}
          onClick={toggle}>{open ? "후보 목록 접기 ▲" : "후보 목록 펼치기 ▼"}</button>}</>}
  </div>;
}

export function FrCnPanel({ rows, ids, open, close }: {rows: FrCnRow[]; ids: SgHsListIds; open: boolean; close: () => void}) {
  const has_ko = rows.some(row => row.ko);
  return <section id={ids.panel} className={`${styles.evidence_panel} ${styles.sg_hs_panel}`} hidden={!open} aria-labelledby={ids.title}>
    <div className={styles.evidence_head}><h4 id={ids.title} tabIndex={-1}>2026년 EU CN 8자리 후보 {rows.length}개</h4>
      <button type="button" onClick={close}>닫기</button></div>
    {open && <>
      {has_ko && <p className={styles.sg_hs_ko_note}><strong>한국어 참고 번역</strong> · 품목을 확인할 때는 영문 원문을 기준으로 보세요.</p>}
      <div className={styles.sg_hs_table_wrap}><table className={styles.sg_hs_table} data-fr-cn-bilingual={has_ko}><thead><tr>
      <th scope="col">CN 코드</th>{has_ko && <th scope="col">한국어 번역</th>}<th scope="col">공식 영문 품명</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.code}><th scope="row" className={styles.sg_hs_code}>{format_sg_code(row.code)}</th>
        {has_ko && <td className={styles.sg_hs_ko_cell}>{row.ko && <div lang="ko" className={styles.sg_hs_ko}>
          <span>{row.ko}</span>
          {row.detail !== row.description && row.detail_ko && <div className={styles.note}>세부 설명 · {row.detail_ko}</div>}
        </div>}</td>}
        <td className={styles.sg_hs_desc}><span lang="en">{row.description}</span>
        {row.detail !== row.description && <div className={styles.note}>세부 설명 · <span lang="en">{row.detail}</span></div>}</td>
      </tr>)}</tbody></table></div>
      <p className={styles.sg_hs_source}>출처 · 덴마크 통계청 <a href="https://www.dst.dk/ext/udroko/CNofftextE_2026--xlsx" target="_blank" rel="noreferrer">2026 CN 공식 품명표 ↗</a>
        {" · "}<a href="https://www.dst.dk/ext/udroko/CNsetE_2026--xlsx" target="_blank" rel="noreferrer">코드별 세부 설명 ↗</a></p></>}
  </section>;
}
