"use client";
// 원재료 원산지 확인서 만들기 화면 (Claude, 12/09). 제품 정보의 원재료를 채워 두고, 줄 추가·수정·삭제 후 인쇄(PDF 저장).
// 도장은 출력 후 손으로 찍는다. 편집 내용·발급자 정보는 이 브라우저에만 저장한다 (서버 저장 없음).
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { STORE_KEY } from "../storage";
import {
  ISSUER_FIELDS, ISSUER_KEY, SAVED_KEY, blank_issuer, korean_date, pending_rows, rows_signature, stale_pending, statement_missing, today_iso,
  type OriginIssuer, type OriginRow, type OriginSaved,
} from "../origin_statement";
import s from "../origin_statement.module.css";

type Base = { title: string; food_type: string; rows: OriginRow[] };
type Doc = Omit<OriginSaved, "base">;

const new_id = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `r${Date.now()}${Math.random()}`);

function read_json<T>(key: string): T | null {
  try { return JSON.parse(window.localStorage.getItem(key) ?? "null") as T | null; } catch { return null; }
}
function write_json(key: string, v: unknown) {
  try { window.localStorage.setItem(key, JSON.stringify(v)); } catch { /* 저장 못 해도 화면은 그대로 */ }
}

/** 화면에서 고친 적이 있으면 이 브라우저에 저장한 값. 없으면 CI/PL 수출자 정보의 사업자등록번호·연락처·이메일
 *  (CI/PL 영문 상호·영문 주소는 국문 확인서에 맞지 않아 쓰지 않음) */
function load_issuer(): OriginIssuer {
  const saved = read_json<Partial<OriginIssuer>>(ISSUER_KEY);
  if (saved) return { ...blank_issuer(), ...saved };
  const shipper = read_json<{ doc?: { shipper?: { reg?: string; tel?: string; email?: string } } }>(STORE_KEY)?.doc?.shipper;
  return { ...blank_issuer(), reg: shipper?.reg?.trim() ?? "", tel: shipper?.tel?.trim() ?? "", email: shipper?.email?.trim() ?? "" };
}

export function OriginStatementScreen({ code, base }: { code: string; base: Base }) {
  const base_sig = rows_signature(base.rows);
  const [issuer, set_issuer] = useState<OriginIssuer | null>(null);
  const [doc, set_doc] = useState<Doc | null>(null);
  const [doc_base, set_doc_base] = useState(base_sig);   // 이 편집본을 처음 채울 때의 제품 정보
  const [date, set_date] = useState("");
  const [tried, set_tried] = useState(false);

  useEffect(() => {
    queueMicrotask(() => {
      set_issuer(load_issuer());
      const saved = read_json<Record<string, OriginSaved>>(SAVED_KEY)?.[code];
      if (saved && Array.isArray(saved.rows)) {
        set_doc({ title: saved.title ?? base.title, food_type: saved.food_type ?? base.food_type, rows: saved.rows });
        set_doc_base(saved.base ?? "");
      } else {
        set_doc({ title: base.title, food_type: base.food_type, rows: base.rows.map((r) => ({ ...r })) });
      }
      set_date(today_iso());   // 발급일은 열 때마다 오늘
    });
    // 처음 한 번만: 같은 제품이면 base는 서버가 준 그대로
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  useEffect(() => {
    if (!doc) return;
    const all = read_json<Record<string, OriginSaved>>(SAVED_KEY) ?? {};
    all[code] = { ...doc, base: doc_base };
    write_json(SAVED_KEY, all);
  }, [doc, doc_base, code]);

  // 12/14 채채: 미리보기 배율이 폭 구간마다 단계로 바뀌어 글자 크기·위치가 갑자기 튐 → 칸 폭에 맞춰 이어서 바뀌게(넓은 화면 배치에서만 CSS가 씀)
  const [wrap_el, set_wrap_el] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!wrap_el) return;
    const fit = () => {
      const box = getComputedStyle(wrap_el);
      const inner = wrap_el.clientWidth - parseFloat(box.paddingLeft) - parseFloat(box.paddingRight);
      wrap_el.style.setProperty("--sheet_zoom", String(Math.min(1, Math.max(0.3, (inner - 2) / 794))));
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(wrap_el);
    return () => watch.disconnect();
  }, [wrap_el]);

  useEffect(() => {
    const done = () => { delete document.body.dataset.printing; };
    window.addEventListener("afterprint", done);
    return () => { window.removeEventListener("afterprint", done); done(); };
  }, []);

  if (!issuer || !doc) return <section className={s.card} role="status">불러오는 중…</section>;

  const missing = statement_missing(issuer, doc.title, doc.food_type, doc.rows, date);
  const waiting = pending_rows(doc.rows);
  const waiting_text = waiting.map((r) => `${r.name.trim() || "(이름 없음)"}(${r.pending})`).join(", ");
  const product_changed = doc_base !== base_sig;
  // 저장 뒤 제품 관리에서 확인 전으로 바뀐 원재료: 편집본은 그대로 두고 안내·인쇄 확인에만 넣는다 (#39 7차 재확인 4)
  const stale = product_changed ? stale_pending(doc.rows, base.rows) : [];
  const stale_text = stale.map((r) => `${r.name.trim()}(${r.pending})`).join(", ");
  const ask_text = [waiting_text, stale_text].filter(Boolean).join(", ");
  const set_row = (i: number, patch: Partial<OriginRow>) => set_doc((d) => (d ? { ...d, rows: d.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) } : d));
  const move = (i: number, by: number) => set_doc((d) => {
    if (!d) return d;
    const j = i + by;
    if (j < 0 || j >= d.rows.length) return d;
    const rows = [...d.rows];
    [rows[i], rows[j]] = [rows[j], rows[i]];
    return { ...d, rows };
  });
  const remove = (i: number) => set_doc((d) => (d ? { ...d, rows: d.rows.filter((_, j) => j !== i) } : d));
  const add = () => set_doc((d) => (d ? { ...d, rows: [...d.rows, { id: new_id(), name: "", origin: "" }] } : d));
  const refill = () => {
    if (!window.confirm("상품명·제품유형·원재료를 지금 제품 정보로 다시 채웁니다. 추가·수정한 줄은 없어집니다.")) return;
    set_doc({ title: base.title, food_type: base.food_type, rows: base.rows.map((r) => ({ ...r })) });
    set_doc_base(base_sig);
  };
  const print = () => {
    set_tried(true);
    if (missing.length) return;
    // 확인 전 원산지는 막지 않고 한 번 더 묻는다 (#39 6차 리뷰 D)
    // 저장한 확인서를 다시 열었을 때 제품 관리에서 확인 전으로 바뀐 원재료도 묻는다 (#39 7차 재확인 4)
    if ((waiting.length || stale.length) && !window.confirm(`제품 관리에서 원산지를 아직 확인하지 않은 원재료가 있습니다: ${ask_text}\n\n원산지가 맞는지 확인했으면 [확인]을 눌러 인쇄하세요.`)) return;
    document.body.dataset.printing = "origin";
    window.print();
  };

  const sheet = <Sheet issuer={issuer} doc={doc} date={date} />;

  return (
    <div className={s.stack}>
      {product_changed && (
        <div className={s.warn} role="status">
          제품 정보의 원재료·원산지가 이 확인서를 처음 채운 뒤 바뀌었습니다.
          {stale.length > 0 && <> 지금 제품 관리에서 원산지 확인 전: {stale_text} (인쇄 전에 한 번 더 묻습니다).</>}
          <button type="button" className={s.btn} onClick={refill}>제품 정보로 다시 채우기</button>
        </div>
      )}

      <section className={s.card}>
        <h2>확인서 발급자 <span className={s.muted}>(CI/PL 수출자 정보에서 가져옴 · 대표자·국문 주소는 처음 한 번 입력 · 고치면 이 브라우저에 기억)</span></h2>
        <div className={s.grid}>
          {ISSUER_FIELDS.map(([k, label]) => (
            <label key={k} className={k === "addr" ? s.wide : undefined}>
              <span>{label}</span>
              <input className={`${s.input} ${tried && !issuer[k].trim() ? s.bad : ""}`} value={issuer[k]}
                placeholder={k === "addr" ? "국문 주소" : undefined}
                onChange={(e) => { const v = { ...issuer, [k]: e.target.value }; set_issuer(v); write_json(ISSUER_KEY, v); }} />
            </label>
          ))}
        </div>
      </section>

      <section className={s.card}>
        <h2>제출 대상 상품</h2>
        <div className={s.grid}>
          <label className={s.wide}>
            <span>상품명</span>
            <input className={`${s.input} ${tried && !doc.title.trim() ? s.bad : ""}`} value={doc.title} onChange={(e) => set_doc({ ...doc, title: e.target.value })} />
          </label>
          <label>
            <span>제품유형</span>
            <input className={`${s.input} ${tried && !doc.food_type.trim() ? s.bad : ""}`} value={doc.food_type} onChange={(e) => set_doc({ ...doc, food_type: e.target.value })} />
          </label>
          <label>
            <span>발급일 <span className={s.muted}>(열 때마다 오늘)</span></span>
            <input type="date" className={`${s.input} ${tried && !korean_date(date) ? s.bad : ""}`} value={date} onChange={(e) => set_date(e.target.value)} />
          </label>
        </div>
      </section>

      <section className={s.card}>
        <div className={s.row}>
          <h2>원재료 원산지 확인 내역 <span className={s.muted}>(제품 정보 › 구성품 › 원재료 표시 순서 · 하위 원료는 &quot;원료 ○○ 원산지: ○○&quot;로)</span></h2>
          <div className={s.spacer} />
          <button type="button" className={s.btn} onClick={refill}>제품 정보로 다시 채우기</button>
        </div>
        <table className={s.rows}>
          <thead><tr><th className={s.no}>#</th><th>원재료</th><th>원산지</th><th className={s.acts}></th></tr></thead>
          <tbody>
            {doc.rows.map((r, i) => (
              <tr key={r.id}>
                <td className={s.no}>{i + 1}</td>
                <td>
                  <input className={`${s.input} ${tried && !r.name.trim() && r.origin.trim() ? s.bad : ""}`} value={r.name} aria-label={`${i + 1}번 원재료`} onChange={(e) => set_row(i, { name: e.target.value })} />
                  {r.pending && (
                    <span className={s.pending}>
                      제품 관리 {r.pending}
                      <button type="button" className={s.pending_ok} onClick={() => set_row(i, { pending: undefined })} title="원산지를 직접 확인했으면 표시를 지웁니다">확인함</button>
                    </span>
                  )}
                </td>
                <td><input className={`${s.input} ${r.name.trim() && !r.origin.trim() ? s.bad : ""}`} value={r.origin} placeholder="예: 국산 / 미국산" aria-label={`${i + 1}번 원산지`} onChange={(e) => set_row(i, { origin: e.target.value })} /></td>
                <td className={s.acts}>
                  <button type="button" className={s.icon} onClick={() => move(i, -1)} disabled={i === 0} aria-label="위로">↑</button>
                  <button type="button" className={s.icon} onClick={() => move(i, 1)} disabled={i === doc.rows.length - 1} aria-label="아래로">↓</button>
                  <button type="button" className={s.icon} onClick={() => remove(i)} aria-label="삭제">삭제</button>
                </td>
              </tr>
            ))}
            {!doc.rows.length && <tr><td colSpan={4} className={s.empty}>원재료 없음 — [+ 원재료 추가]</td></tr>}
          </tbody>
        </table>
        <button type="button" className={`${s.btn} ${s.add}`} onClick={add}>+ 원재료 추가</button>
      </section>

      <section className={s.card}>
        <div className={s.row}>
          <h2>미리보기 <span className={s.muted}>(도장은 출력 후 손으로)</span></h2>
          <div className={s.spacer} />
          <button type="button" className={s.primary} onClick={print}>인쇄 · PDF 저장</button>
        </div>
        {waiting.length > 0 && (
          <div className={s.warn} role="status">
            제품 관리에서 원산지를 아직 확인하지 않은 원재료 {waiting.length}개: {waiting_text} — 원산지가 맞는지 확인한 뒤 줄의 [확인함]을 누르세요. 그대로 인쇄하면 한 번 더 묻습니다.
          </div>
        )}
        {tried && missing.length > 0 && (
          <div className={s.alert} role="alert">
            <b>채워야 인쇄할 수 있어요 ({missing.length})</b>
            <ul>{missing.map((m) => <li key={m}>{m}</li>)}</ul>
          </div>
        )}
        <div ref={set_wrap_el} className={s.paper_wrap}>{sheet}</div>
      </section>

      {createPortal(<div className={s.print_target}>{sheet}</div>, document.body)}
    </div>
  );
}

/** 확인서 본문 — 기업 양식과 같은 항목·순서 */
function Sheet({ issuer, doc, date }: { issuer: OriginIssuer; doc: Doc; date: string }) {
  const rows = doc.rows.filter((r) => r.name.trim() || r.origin.trim());
  return (
    <article className={s.sheet}>
      <h1>원재료 원산지 확인서</h1>
      <h3>● 확인서 발급자</h3>
      <ul>{ISSUER_FIELDS.map(([k, label]) => <li key={k}>- {label}: {issuer[k].trim()}</li>)}</ul>
      <h3>● 제출 대상 상품</h3>
      <ul>
        <li>- 상품명: {doc.title.trim()}</li>
        <li>- 제품유형: {doc.food_type.trim()}</li>
      </ul>
      <h3>● 원재료 원산지 확인 내역</h3>
      <ul>{rows.map((r) => <li key={r.id}>- {r.name.trim()}: {r.origin.trim()}</li>)}</ul>
      <p className={s.oath}>상기 제품에 대한 원산지 확인내용이 사실과 틀림없음을 증명합니다.</p>
      <p className={s.date}>{korean_date(date)}</p>
      <p className={s.sign}>
        <span>{issuer.company.trim()} 대표</span>
        <span>{issuer.ceo.trim()}</span>
        <span className={s.seal}>(인)</span>
      </p>
    </article>
  );
}
