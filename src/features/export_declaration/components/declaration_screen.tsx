"use client";
// 수출신고서 작성 안내 화면 (Claude, 12/01). UNI-PASS 수출신고서 칸 순서대로 무엇을 넣을지 보여 준다.
// CI/PL 탭의 저장값(브라우저)과 제품 관리 통로를 읽기만 하고, CI/PL 값을 바꾸지 않는다.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { accessory_lines, cipl_blockers, product_lines } from "@/features/export_documents/calc";
import { country_name } from "@/features/export_documents/defaults";
import { load_source, type SourceData } from "@/features/export_documents/source";
import { STORE_KEY, load_store, store_owner_of } from "@/features/export_documents/storage";
import { useAccount } from "@/features/login_management/account_session";
import type { CiplStore, CountryCode } from "@/features/export_documents/types";
import { build_declaration, cipl_written, lane_fields, price_text, type Cell, type Field, type Section } from "../rules";
import s from "../declaration.module.css";

type Tab = "c1" | "c2" | "lan" | "att";
type LaneSub = "model" | "req" | "vin" | "appr";
type Ui = { tab: Tab; lane: number; lane_sub: LaneSub };
const UI_KEY = "eyum_export_declaration_ui_v1";
const TABS: [Tab, string][] = [["c1", "공통사항1"], ["c2", "공통사항2"], ["lan", "란사항"], ["att", "첨부파일"]];
const LANE_SUBS: [LaneSub, string][] = [["model", "모델및규격등록"], ["req", "수출요건확인등록"], ["vin", "차대번호등록"], ["appr", "수출승인번호"]];

const cipl_href_for = (country: CountryCode, view?: "CI" | "PL") => `/export_documents?country=${country}${view ? `&view=${view}#preview` : ""}`;

function load_ui(): Ui {
  const base: Ui = { tab: "c1", lane: 0, lane_sub: "model" };
  try {
    const v = JSON.parse(window.localStorage.getItem(UI_KEY) ?? "null") as Partial<Ui> | null;
    return {
      tab: TABS.some(([k]) => k === v?.tab) ? (v!.tab as Tab) : base.tab,
      lane: Number.isInteger(v?.lane) && (v!.lane as number) >= 0 ? (v!.lane as number) : 0,
      lane_sub: LANE_SUBS.some(([k]) => k === v?.lane_sub) ? (v!.lane_sub as LaneSub) : base.lane_sub,
    };
  } catch {
    return base;
  }
}

/** 클릭하면 창 없이 바로 복사. 클립보드 기능이 막힌 환경(내장 브라우저 등)은 숨은 입력칸으로 복사 */
async function write_clipboard(text: string) {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* 아래 방식으로 다시 시도 */ }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.cssText = "position:fixed;top:0;left:0;opacity:0";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { ok = false; }
  ta.remove();
  return ok;
}

export function DeclarationScreen({ country }: { country: CountryCode | null }) {
  // CI/PL 작업 값은 계정별로 읽는다 (2026-12-10 저장 권한 공지: 다른 계정이 이 브라우저에서 작업하던 바이어·품목은 보이지 않게)
  const { status: account_status, user_id } = useAccount();
  const owner = store_owner_of(account_status, user_id);
  const owner_ref = useRef<string | null>(owner);
  const [store, set_store] = useState<CiplStore | null>(null);
  const [source, set_source] = useState<SourceData | null>(null);
  const [source_error, set_source_error] = useState("");
  const [ui, set_ui] = useState<Ui | null>(null);
  const [copied, set_copied] = useState("");
  const [toast, set_toast] = useState<{ text: string; fail: boolean } | null>(null);
  const toast_timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // 마지막으로 보낸 제품 정보 요청만 반영한다 (빠르게 여러 번 다시 읽을 때 늦게 온 예전 응답이 덮어쓰지 않게)
  const source_req = useRef(0);
  const fetch_source = (quiet: boolean) => {
    const id = ++source_req.current;
    if (!quiet) { set_source(null); set_source_error(""); }
    load_source()
      .then((v) => { if (id === source_req.current) { set_source(v); set_source_error(""); } })
      .catch((e: unknown) => { if (id === source_req.current) set_source_error(e instanceof Error ? e.message : "제품 정보 불러오기 실패"); });
  };
  const reload_source = () => fetch_source(false);
  useEffect(() => {
    queueMicrotask(() => { set_ui(load_ui()); fetch_source(true); });
    // CI/PL 탭에서 고치면 CI/PL 값과 제품 정보(입수·중량·HS)를 함께 다시 읽는다.
    // 수량 = 박스 수 × 제품 관리 입수라서, CI/PL만 다시 읽으면 입수가 바뀐 것이 수량·금액에 반영되지 않는다 (이 탭은 읽기만 하므로 덮어쓸 걱정이 없음)
    const on_storage = (e: StorageEvent) => {
      if (e.key !== STORE_KEY) return;
      if (owner_ref.current) set_store(load_store(owner_ref.current));
      fetch_source(true);
    };
    // 제품 관리는 서버에 저장돼 저장소 알림이 오지 않으므로, 이 탭으로 돌아올 때마다 다시 읽는다
    const on_visible = () => {
      if (document.visibilityState !== "visible") return;
      if (owner_ref.current) set_store(load_store(owner_ref.current));
      fetch_source(true);
    };
    window.addEventListener("storage", on_storage);
    document.addEventListener("visibilitychange", on_visible);
    window.addEventListener("focus", on_visible);
    return () => {
      window.removeEventListener("storage", on_storage);
      document.removeEventListener("visibilitychange", on_visible);
      window.removeEventListener("focus", on_visible);
    };
  }, []);
  // 로그인 계정이 정해지면(바뀌면) 그 계정의 CI/PL 작업 값을 읽는다
  useEffect(() => {
    owner_ref.current = owner;
    queueMicrotask(() => set_store(owner ? load_store(owner) : null));
  }, [owner]);
  useEffect(() => {
    if (!ui) return;
    try { window.localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch { /* 저장 못 해도 화면은 그대로 */ }
  }, [ui]);

  // 12/14 26차(채채: 수출신고서 국가 드롭다운 삭제): 수출국은 CI/PL 송장의 수출국을 따라간다. 주소의 나라와 다르면 그 나라로 바꿔 연다
  const router = useRouter();
  const cipl_country = store?.doc.dest_country ?? null;
  useEffect(() => {
    if (cipl_country && cipl_country !== country) router.replace(`/export_declaration?country=${cipl_country}`, { scroll: false });
  }, [cipl_country, country, router]);

  const products = useMemo(() => source?.products ?? [], [source]);
  const accessories = useMemo(() => source?.accessories ?? [], [source]);
  const lines = useMemo(() => (store ? product_lines(products, store.doc) : []), [products, store]);
  const acc = useMemo(() => (store ? accessory_lines(accessories, store.doc) : []), [accessories, store]);

  if (!country) return <section className={`${s.card} ${s.notice}`}>수출국 미선택 — CI/PL 탭에서 수출국 선택</section>;
  if (source_error) {
    return (
      <section className={`${s.card} ${s.notice}`} role="alert">
        {source_error}
        <div style={{ marginTop: 10 }}><button type="button" className={s.btn} onClick={reload_source}>다시 불러오기</button></div>
      </section>
    );
  }
  if (!store || !source || !ui) return <section className={`${s.card} ${s.notice}`} role="status">CI/PL 내용을 불러오는 중…</section>;
  if (!products.length && !source.failed_products.length) {
    return <section className={`${s.card} ${s.notice}`}>선택된 제품 없음 — 제품 관리 탭에서 선택</section>;
  }

  const doc = store.doc;
  // CI/PL이 다른 수출국 기준으로 작성돼 있으면 바이어·도착지·금액이 이 나라 신고서와 맞지 않으므로 아무 값도 보여 주지 않는다
  if (doc.dest_country && doc.dest_country !== country) {
    // 위 useEffect가 CI/PL 수출국으로 바꿔 여는 동안만 보인다
    return (
      <section className={`${s.card} ${s.notice}`} role="status">
        CI/PL 수출국({country_name(doc.dest_country)}) 기준으로 여는 중…
        <div style={{ marginTop: 8 }}><Link className={s.btn} href={`/export_declaration?country=${doc.dest_country}`}>{country_name(doc.dest_country)} 수출신고서 보기</Link></div>
      </section>
    );
  }
  // CI/PL을 아직 작성하지 않았으면 기본값(오늘 날짜 송장번호 등)이 들어 있을 뿐이므로 어떤 값도 복사값으로 주지 않는다
  if (!cipl_written(doc)) {
    return (
      <section className={s.card}>
        <div className={s.alert} role="alert">
          <b>CI/PL 미작성</b> — 제품·부속물품 수량 없음 (송장번호·금액·수량·중량은 CI/PL 기준)
          <div className={s.row} style={{ marginTop: 8 }}>
            <Link className={s.btn} href={cipl_href_for(country)}>CI/PL 작성하기</Link>
          </div>
        </div>
      </section>
    );
  }
  // CI/PL 탭에서 엑셀·PDF 저장을 막는 문제 = 신고서 금액·수량·중량도 정할 수 없음 (CI/PL과 같은 함수로 판단)
  const blockers = cipl_blockers(doc, lines, acc, { ...source, country });
  const cipl_blocked = blockers.length > 0;
  const decl = build_declaration({ doc, country, lines, acc, cipl_blocked });
  const tab = ui.tab;
  const lane_no = decl.lanes.length ? Math.min(ui.lane, decl.lanes.length - 1) : 0;   // 란 수가 줄었으면 마지막 란 (명세 4장)
  const set = (patch: Partial<Ui>) => set_ui((u) => (u ? { ...u, ...patch } : u));
  const cipl_href = (view?: "CI" | "PL") => cipl_href_for(country, view);

  const show = (text: string, fail = false) => {
    set_toast({ text, fail });
    clearTimeout(toast_timer.current);
    toast_timer.current = setTimeout(() => set_toast(null), 1800);
  };
  const do_copy = async (value: string, key: string) => {
    if (await write_clipboard(value)) {
      set_copied(key);
      setTimeout(() => set_copied((k) => (k === key ? "" : k)), 800);
      show(`복사됨: ${value}`);
    } else show("복사 실패", true);
  };

  const copy_value = (value: string, id: string, unit?: string) => (
    <>
      <button type="button" className={`${s.copy} ${copied === id ? s.copied : ""}`} title="클릭 시 복사" onClick={() => void do_copy(value, id)}>{value}</button>
      {unit && <span className={s.unit}>{unit}</span>}
    </>
  );
  const render_cell = (c: Cell, id: string) => {
    switch (c.kind) {
      case "copy": return <>{copy_value(c.value, id, c.unit)}{c.why && <span className={s.why}>{c.why}</span>}</>;
      case "code": return <><span className={s.pick}>[{c.code}]{c.name ? ` ${c.name}` : ""}</span>{c.why && <span className={s.why}>{c.why}</span>}</>;
      // 칸마다 "유니패스에서 처리"를 되풀이하지 않는다 (12/13 요청: 파란 글씨 = 유니패스에서 처리는 맨 위 범례로 알림)
      case "unipass": return <><span className={s.act}>{c.text}</span>{c.why && <span className={s.why}>{c.why}</span>}</>;
      case "blank": return <span className={s.skip}>비워둠{c.text ? ` — ${c.text}` : ""}</span>;
      case "check": return <span className={s.act}>{c.text}</span>;
      case "fix": return <><span className={s.gap}>CI/PL 보완 필요: {c.text}</span>{c.value && <span className={s.why}>CI/PL 입력값: {c.value}</span>}</>;
    }
  };
  // 유니패스처럼 한 줄에 [칸 이름 | 값] 두 쌍. full 칸은 새 줄에서 시작해 한 줄을 다 쓴다 (좁은 화면에서는 한 쌍씩)
  const field_table = (fields: Field[], key: string, row_sizes?: number[]) => {
    if (!row_sizes?.length) return field_grid(fields, key, 0);
    // 줄마다 칸 수가 다른 구역 (예: 제조자 3칸 + 2칸)
    let at = 0;
    return (
      <div className={s.rows}>
        {row_sizes.map((n, r) => {
          const start = at; at += n;
          return field_grid(fields.slice(start, start + n), `${key}-r${r}`, n, start);
        })}
      </div>
    );
  };
  const field_grid = (fields: Field[], key: string, cols: number, offset = 0) => (
    <dl key={key} className={cols ? `${s.grid} ${s.grid_n}` : s.grid} style={cols ? ({ "--cols": cols } as CSSProperties) : undefined}>
      {fields.map((f, n) => { const i = n + offset; return (
        <div key={i} className={`${s.field} ${f.full ? s.full : ""}`}>
          <dt>
            {f.req && <i aria-label="필수">*</i>}
            {f.help ? <span className={s.hint} title={f.help}>{f.label}</span> : f.label}
          </dt>
          <dd>
            {f.more?.length ? (
              <div className={s.multi}>
                {[f.cell, ...f.more].map((c, j) => <div key={j}>{render_cell(c, `${key}-${i}-${j}`)}</div>)}
              </div>
            ) : render_cell(f.cell, `${key}-${i}`)}
          </dd>
        </div>
      ); })}
    </dl>
  );
  const sections = (list: Section[], key: string) => list.map((sec, i) => (
    <div key={i}>
      {sec.title && <h3 className={s.ufh}>{sec.title}</h3>}
      {field_table(sec.fields, `${key}-${i}`, sec.row_sizes)}
    </div>
  ));

  const gaps: Record<Tab, string[]> = { c1: decl.gaps.c1, c2: decl.gaps.c2, lan: decl.gaps.lan, att: [] };
  const lane = decl.lanes[lane_no];

  return (
    <div className={s.stack}>
      <section className={s.card}>
        <div className={s.row}>
          <div>
            <h2>UNI-PASS 수출신고서 작성 안내</h2>
            <p className={s.desc}>유니패스 칸 순서 · CI/PL 값 기준 · 조회 전용</p>
          </div>
          <div className={s.spacer} />
          <Link className={s.btn} href={cipl_href()}>CI/PL 수정</Link>
        </div>

        {cipl_blocked && (
          <div className={s.alert} role="alert">
            <b>CI/PL 보완 필요 {blockers.length}건</b> — 해결 전 금액·수량·중량 칸 미표시
            {/* 12/14 26차: 위 [CI/PL 수정]과 같은 단추라 여기 [CI/PL 탭으로]는 뺌 */}
            <ul>{blockers.map((x, i) => <li key={i}>{x}</li>)}</ul>
          </div>
        )}

        <div className={s.legend}>
          <span><span className={s.copy} aria-hidden="true">값</span> 클릭 시 복사</span>
          <span><span className={s.pick}>[코드]</span> 목록에서 선택</span>
          <span className={s.act}>유니패스에서 처리</span>
          <span className={s.skip}>비워둠</span>
          <span className={s.gap}>CI/PL 보완 필요</span>
        </div>

        <div className={s.tabs} role="tablist">
          {TABS.map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={`${s.tab} ${tab === k ? s.tab_on : ""}`} onClick={() => set({ tab: k })}>
              {label}
              {gaps[k].length > 0 && (
                <span className={s.count} title={`CI/PL 보완: ${gaps[k].join(", ")}`} aria-label={`CI/PL 보완 ${gaps[k].length}건: ${gaps[k].join(", ")}`}>{gaps[k].length}</span>
              )}
            </button>
          ))}
        </div>

        <div className={s.wrap}>
          {tab === "c1" && sections(decl.common1, "c1")}
          {tab === "c2" && sections(decl.common2, "c2")}

          {tab === "lan" && (!lane ? <p className={s.desc}>란 대상 품목 없음</p> : (
            <>
              {sections(lane_fields(lane, lane_no + 1, decl.lanes.length, doc, cipl_blocked), `lan-${lane_no}`)}
              <div className={s.subtabs} role="tablist">
                {LANE_SUBS.map(([k, label]) => (
                  <button key={k} type="button" role="tab" aria-selected={ui.lane_sub === k} className={ui.lane_sub === k ? s.subtab_on : ""} onClick={() => set({ lane_sub: k })}>{label}</button>
                ))}
              </div>
              {ui.lane_sub !== "model" ? <p className={s.note}>해당 시에만 유니패스에서 등록</p> : cipl_blocked ? (
                <p className={s.note}><span className={s.gap}>CI/PL 보완 필요: 저장 막힘 해결 후 표시 (상단 목록)</span></p>
              ) : (
                <>
                  <table className={`${s.uf} ${s.spec}`}>
                    <thead><tr><th>NO</th><th><i>*</i>모델규격내용</th><th>성분</th><th>수량</th><th>수량단위</th><th><i>*</i>단가</th><th><i>*</i>금액</th><th>제품번호</th></tr></thead>
                    <tbody>
                      {lane.rows.map((r, j) => (
                        <tr key={j}>
                          <td className={s.c}>{j + 1}</td>
                          <td>{r.en ? copy_value(r.desc, `m-${lane_no}-${j}-d`) : <span className={s.gap}>영문 품명 필요: {r.desc}</span>}</td>
                          <td className={s.c}><span className={s.skip}>비워둠</span></td>
                          <td className={s.r}>{copy_value(String(r.qty), `m-${lane_no}-${j}-q`)}</td>
                          <td className={s.c}>{copy_value(r.unit, `m-${lane_no}-${j}-u`)}</td>
                          <td className={s.r}>{copy_value(price_text(r.price), `m-${lane_no}-${j}-p`)}</td>
                          <td className={s.r}>{copy_value(r.amt.toFixed(2), `m-${lane_no}-${j}-a`)}</td>
                          <td className={s.c}><span className={s.skip}>비워둠</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <ul className={s.note}>
                    <li>[행추가] 후 표 순서대로 붙여넣기</li>
                    <li>모델규격 = CI Description · 수량·단가·금액 = CI 값</li>
                    <li>란당 최대 99행</li>
                    {lane.rows.some((r) => price_text(r.price).split(".")[1]?.length > 2) && <li>단가 소수 4자리 행: 금액은 CI 값 그대로 입력 (재계산 시 센트 오차)</li>}
                  </ul>
                </>
              )}

              <h3 className={s.ufh}>란 목록 <span className={s.why}>· 세번부호별 란 구분 · 란 변경 후 유니패스 [수정] 클릭 시 저장</span></h3>
              <table className={`${s.uf} ${s.spec} ${s.lanes}`}>
                <thead><tr><th>NO</th><th>세번부호</th><th>품명</th><th>모델규격</th></tr></thead>
                <tbody>
                  {decl.lanes.map((l, i) => {
                    const bad = !l.hs || l.hs.length !== 10 || l.rows.some((r) => !r.en);
                    return (
                      <tr key={i} className={i === lane_no ? s.lane_on : ""} aria-selected={i === lane_no} tabIndex={0}
                        onClick={() => set({ lane: i })} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); set({ lane: i }); } }}>
                        <td className={s.c}>{String(i + 1).padStart(3, "0")}{bad && <span className={s.bang} title="CI/PL 보완 필요">!</span>}</td>
                        <td className={s.c}>{l.hs || "-"}</td>
                        <td>{l.food ? "FOOD" : l.rows[0]?.desc ?? "-"}</td>
                        <td>{l.rows.map((r) => r.desc).join(", ")}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </>
          ))}

          {tab === "att" && (
            <>
              <ul className={s.note}>
                <li>CI 있으면 첨부, 없으면 첨부 없이 전송 가능</li>
                <li>CI·PL 파일: CI/PL 탭에서 다운로드 → 유니패스 첨부파일 칸에 업로드</li>
              </ul>
              <table className={s.uf}>
                <tbody>
                  <tr><th scope="row">상업송장 (CI)</th><td><Link className={s.btn} href={cipl_href("CI")}>CI/PL 탭에서 받기</Link></td></tr>
                  <tr><th scope="row">포장명세서 (PL)</th><td><Link className={s.btn} href={cipl_href("PL")}>CI/PL 탭에서 받기</Link></td></tr>
                </tbody>
              </table>
              <h3 className={s.ufh}>전송 후 순서</h3>
              <ol className={s.steps}>
                <li>유니패스에서 신고서 <b>[전송]</b></li>
                <li>전자신고 &gt; <b>처리현황</b>에서 결과 확인 (오류통보 시 수정 후 재전송)</li>
                <li>수리 후 통관서식출력 &gt; <b>수출신고필증</b> 출력</li>
              </ol>
              <p className={s.why}>신고번호·수리일·필증 미저장 (저장 여부 미정)</p>
            </>
          )}
        </div>
      </section>

      {toast && <div className={`${s.toast} ${toast.fail ? s.toast_fail : ""}`} role="status">{toast.text}</div>}
    </div>
  );
}
