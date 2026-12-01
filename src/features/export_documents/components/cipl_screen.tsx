"use client";
// CI/PL 탭 화면 (Claude, 11/30). 데모 cipl_decl.html의 CI/PL 화면을 옮겼다.
// 제품·부속물품은 제품 관리 탭 통로에서 읽고, 입력값은 이 브라우저(localStorage)에 자동 저장한다.
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { useAccount } from "@/features/login_management/account_session";
import { ADDRESS_FORMATS, DEST_OPTIONS, POL_OPTIONS } from "../defaults";
import {
  accessory_lines, buyer_check, chosen_dest, cipl_blockers, cipl_issues, saved_accessory_count, dest_city, dest_default, dest_full, form_data, phone_info, pod_default, product_lines,
} from "../calc";
import { split_address } from "../address";
import { download_cipl_xlsx } from "../excel_export";
import { load_source, type SourceData } from "../source";
import { DRAFTS_KEY, STORE_KEY, load_drafts, load_store, normalize_doc, remove_draft, save_store, upsert_draft } from "../storage";
import type { Buyer, CiplDoc, CiplStore, CountryCode, Draft } from "../types";
import { CiPreview, PlPreview } from "./doc_preview";
import { TextArea, TextField } from "./fields";
import { AccessoryCard, ProductTable } from "./item_tables";
import { PiImportPanel, set_path, type PiApply } from "./pi_import_panel";
import s from "../cipl.module.css";

type Ask = { title: string; text?: string; input?: string; ok: string; cancel: boolean; resolve: (v: string | boolean | null) => void };
const COUNTRY_KO: Record<CountryCode, string> = { sg: "싱가포르", fr: "프랑스" };

export function CiplScreen({ country, initial_view }: { country: CountryCode | null; initial_view?: "CI" | "PL" }) {
  const router = useRouter();
  const { profile } = useAccount();
  const who = profile?.name || "담당자";
  const owner = profile?.email || "이 브라우저";

  const [store, set_store] = useState<CiplStore | null>(null);
  const [drafts, set_drafts] = useState<Draft[]>([]);
  const [seen_country, set_seen_country] = useState<CountryCode | null>(null);
  const [source, set_source] = useState<SourceData | null>(null);
  const [source_error, set_source_error] = useState("");
  const [toast, set_toast] = useState("");
  const [ask, set_ask] = useState<Ask | null>(null);
  const [works_open, set_works_open] = useState(false);
  const [print_mode, set_print_mode] = useState<"CI" | "PL" | "BOTH" | null>(null);
  const toast_timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // 다른 탭이 같은 CI/PL을 고치면 이 탭은 "예전 내용"이 된다. 자동으로 받아오지 않고(다른 국가 값이 섞이지 않게)
  // 자동 저장·서류 저장을 멈춘 뒤 어느 쪽을 남길지 담당자가 고른다 (PR #11 리뷰)
  const [stale, set_stale] = useState(false);
  const doc_json = useRef("");
  // 화면을 연 것만으로 생긴 정리(국가 맞춤)는 저장하지 않는다 → 다른 탭을 "예전 내용"으로 만들지 않게.
  // 담당자가 고치면 doc가 새 객체가 되므로 그때부터 저장된다
  const [unsaved_doc, set_unsaved_doc] = useState<CiplDoc | null>(null);
  const [view_applied, set_view_applied] = useState(false);   // 수출신고서 탭에서 ?view=CI|PL 로 왔을 때 한 번만 적용
  useEffect(() => { doc_json.current = store ? JSON.stringify(store.doc) : ""; }, [store]);

  const reload_source = () => {
    set_source(null);
    set_source_error("");
    load_source().then(set_source).catch((e: unknown) => set_source_error(e instanceof Error ? e.message : "제품 정보를 불러오지 못했어요."));
  };
  // 저장값은 브라우저에만 있으므로 화면이 뜬 뒤 읽는다
  useEffect(() => {
    queueMicrotask(() => { set_store(load_store()); set_drafts(load_drafts()); });
    load_source().then(set_source).catch((e: unknown) => set_source_error(e instanceof Error ? e.message : "제품 정보를 불러오지 못했어요."));
    // 다른 탭에서 고친 값·초안을 받아 온다 (먼저 열어 둔 탭이 예전 값으로 덮어쓰지 않게)
    const on_storage = (e: StorageEvent) => {
      if (e.key === DRAFTS_KEY) set_drafts(load_drafts());
      if (e.key === STORE_KEY && e.newValue) {
        try {
          const other = JSON.stringify(normalize_doc((JSON.parse(e.newValue) as { doc?: CiplDoc }).doc));
          if (other !== JSON.stringify(normalize_doc(JSON.parse(doc_json.current || "null") as CiplDoc | null))) set_stale(true);
        } catch { set_stale(true); }
      }
    };
    window.addEventListener("storage", on_storage);
    return () => window.removeEventListener("storage", on_storage);
  }, []);
  useEffect(() => {
    if (!store || stale || store.doc === unsaved_doc) return;
    save_store(store);
  }, [store, stale, unsaved_doc]);
  useEffect(() => {
    if (!print_mode) return;
    const done = () => { delete document.body.dataset.printing; set_print_mode(null); };
    window.addEventListener("afterprint", done, { once: true });
    document.body.dataset.printing = "cipl";
    const title = document.title;
    document.title = `${store?.doc.inv_no || "HYEYUM"}_${print_mode === "BOTH" ? "CI_PL" : print_mode}`;
    window.print();
    document.title = title;
    return () => window.removeEventListener("afterprint", done);
  }, [print_mode, store?.doc.inv_no]);

  // 수출신고서 탭에서 ?view=CI|PL 로 왔으면 그 미리보기를 연다. 아래 국가 맞춤과 같은 렌더에 겹치면 한 번에 반영한다
  const view_patch = store && initial_view && !view_applied && store.view !== initial_view ? { view: initial_view } : {};
  if (store && initial_view && !view_applied) set_view_applied(true);
  // 미리보기 카드로 스크롤 (제품 정보까지 불러와 카드가 생긴 뒤)
  useEffect(() => {
    if (view_applied && source) document.getElementById("preview")?.scrollIntoView({ block: "start" });
  }, [view_applied, source]);

  // 국가가 바뀌면 Final Destination·Port of Discharge를 비우고 새 국가 기본값을 쓴다 (명세 4장)
  // 헤더 국가(country)가 실제로 바뀌었을 때만 본다. 다른 국가 초안을 불러온 직후에는 초안 국가로 이동하는 중이라 지우지 않는다
  if (store && country && seen_country !== country) {
    set_seen_country(country);
  }
  if (store && country && seen_country !== country && store.doc.dest_country !== country) {
    const changed = store.doc.dest_country !== null;
    const doc = { ...store.doc, dest_country: country, dest: changed ? "" : store.doc.dest, pod: changed ? "" : store.doc.pod };
    set_unsaved_doc(doc);
    set_store({
      ...store,
      ...view_patch,
      doc,
      log: changed ? [{ at: new Date().toLocaleString("ko-KR"), who, msg: `수출국 변경 → ${COUNTRY_KO[country]}` }, ...store.log].slice(0, 60) : store.log,
    });
  } else if (store && "view" in view_patch) {
    set_store({ ...store, ...view_patch });
  }

  const show = (msg: string) => {
    set_toast(msg);
    clearTimeout(toast_timer.current);
    toast_timer.current = setTimeout(() => set_toast(""), 2200);
  };
  const dialog = (a: Omit<Ask, "resolve">) => new Promise<string | boolean | null>((resolve) => set_ask({ ...a, resolve }));
  const close_ask = (v: string | boolean | null) => { ask?.resolve(v); set_ask(null); };
  const log_entry = (msg: string) => ({ at: new Date().toLocaleString("ko-KR"), who, msg });

  const update = (fn: (d: CiplDoc) => void, msg?: string) => set_store((prev) => {
    if (!prev) return prev;
    const doc = structuredClone(prev.doc);
    fn(doc);
    return { ...prev, doc, log: msg ? [log_entry(msg), ...prev.log].slice(0, 60) : prev.log };
  });
  const set_field = (path: string, label: string) => (v: string) => update((d) => set_path(d, path, v), `CI/PL 수정: ${label}`);

  const products = useMemo(() => source?.products ?? [], [source]);
  const accessories = useMemo(() => source?.accessories ?? [], [source]);
  const lines = useMemo(() => (store ? product_lines(products, store.doc) : []), [products, store]);
  const acc = useMemo(() => (store ? accessory_lines(accessories, store.doc) : []), [accessories, store]);

  if (!country) return <section className={`${s.card} ${s.notice}`}>상단에서 수출국을 선택하세요. CI/PL은 수출국 기준으로 주소·전화 형식과 도착지를 정해요.</section>;
  if (source_error) {
    return (
      <section className={`${s.card} ${s.notice}`} role="alert">
        {source_error}
        <div style={{ marginTop: 10 }}><button type="button" className={`${s.btn} ${s.btn_small}`} onClick={reload_source}>다시 불러오기</button></div>
      </section>
    );
  }
  if (!store || !source) return <section className={`${s.card} ${s.notice}`} role="status">제품 정보를 불러오는 중…</section>;
  const failed = source.failed_products;
  const failed_box = failed.length > 0 && (
    <section className={s.alert_fail} role="alert">
      <b>제품 {failed.length}개의 정보를 불러오지 못했어요: {failed.join(", ")}</b>
      <div className={s.row} style={{ marginTop: 6 }}>
        <span>이 제품은 아래 표와 서류에 들어가지 않아요. 엑셀·PDF 저장은 다시 불러올 때까지 막아 둘게요.</span>
        <button type="button" className={`${s.btn} ${s.btn_small}`} onClick={reload_source}>다시 불러오기</button>
      </div>
    </section>
  );
  if (!products.length) {
    return failed.length
      ? <div className={s.stack}>{failed_box}</div>
      : <section className={`${s.card} ${s.notice}`}>선택된 제품이 없습니다. 제품 관리 탭에서 수출할 제품을 선택하세요.</section>;
  }

  const doc = store.doc;
  const f = ADDRESS_FORMATS[country];
  const bc = buyer_check(doc.buyer, country);
  const issues = [...failed.map((n) => `${n}: 제품 정보를 불러오지 못함 (다시 불러오기 필요)`), ...cipl_issues(doc, country, lines, acc)];
  // 서류(엑셀·PDF)에 틀린 값이 나가지 않게, 아래 중 하나라도 있으면 저장을 막고 이유를 보여 준다
  const saved_acc = saved_accessory_count(doc);
  const blockers = [
    ...(stale ? ["다른 탭에서 이 CI/PL을 고쳤어요. 위 안내에서 어느 내용을 남길지 고르세요"] : []),
    ...cipl_blockers(doc, lines, acc, source),
  ];
  const blocked = blockers.length > 0;
  const D = form_data(doc, country, lines, acc);

  // ---------- 바이어 ----------
  const buyer_input = (k: keyof Buyer, label: string, placeholder: string) => {
    const err = (bc as Partial<Record<keyof Buyer, string>>)[k] ?? "";
    return <TextField label={label} value={doc.buyer[k]} placeholder={placeholder} error={err} showErrorBadge={!!doc.buyer[k].trim()}
      type={k === "email" ? "email" : k === "phone" ? "tel" : "text"} onCommit={set_field(`buyer.${k}`, `바이어 ${label}`)} />;
  };
  async function do_split() {
    const raw = doc.addr_raw.trim();
    if (!raw) return;
    show("주소 나누는 중…");
    const { result, via } = await split_address(raw, country!);
    update((d) => {
      Object.assign(d.buyer, { line1: result.line1, line2: result.line2, state: result.state, postal: result.postal,
        city: result.city || (country === "sg" ? "Singapore" : d.buyer.city) });
    }, `바이어 주소 분리 (${via})`);
    show(`주소를 나눴어요 (${via === "AI" ? "AI" : "규칙"})`);
  }

  // ---------- 선적 선택 칸 ----------
  const pick = (path: "pol" | "dest" | "pod", label: string, options: string[], fallback: string, custom: boolean) => {
    const city = path !== "pol";
    const saved = path === "pol" ? doc.pol : chosen_dest(doc, country)[path];
    const current = (city ? dest_city(saved, country) : saved) || fallback;
    if (options.length === 1) return <TextField label={label} value={options[0]} onCommit={() => undefined} disabled />;
    const list = options.includes(current) || !current ? options : [...options, current];
    const short = (o: string) => (path === "pol" ? o.replace(/,\s*R\.O\.KOREA$/, "") : o);
    return (
      <div className={s.field}>
        <label htmlFor={`cipl_${path}`}>{label}</label>
        <div className={s.pick}>
        <select id={`cipl_${path}`} className={`${s.select} ${s.pick_select}`} value={current} onChange={async (e) => {
          let v = e.target.value;
          if (v === "__custom") {
            const typed = await dialog({ title: "직접 입력 (영문 대문자 권장)", input: current, ok: "확인", cancel: true });
            if (typeof typed !== "string" || !typed.trim()) return;
            v = typed.trim().toUpperCase();
          }
          update((d) => { d[path] = city ? dest_city(v, country) : v; if (city) d.dest_country = country; }, `CI/PL 수정: ${label}`);
        }}>
          {list.map((o) => <option key={o} value={o}>{short(o)}</option>)}
          {custom && <option value="__custom">직접 입력…</option>}
        </select>
        {/* 목록에는 도시·항구 이름만, 닫힌 칸에는 서류에 들어갈 값(", 국가명" 포함)을 겹쳐 보여 준다 */}
        <span className={s.pick_value} aria-hidden="true">{city ? dest_full(current, country) : current}</span>
        </div>
      </div>
    );
  };

  // ---------- 초안 ----------
  const my_drafts = drafts.filter((w) => w.owner === owner);
  async function save_draft() {
    const fallback = `${doc.inv_no || "초안"} · ${COUNTRY_KO[country!]}`;
    const typed = await dialog({ title: "초안 이름", input: fallback, ok: "저장", cancel: true });
    if (typed === null || typed === false) return;
    const title = String(typed).trim() || fallback;
    const existing = load_drafts().find((w) => w.title === title && w.owner === owner);
    if (existing && !(await dialog({ title: `"${title}" 초안이 이미 있어요.`, text: "덮어쓸까요?", ok: "덮어쓰기", cancel: true }))) return;
    const draft: Draft = {
      id: existing?.id ?? crypto.randomUUID(), title, country: country!, owner, saved_at: new Date().toLocaleString("ko-KR"),
      doc: structuredClone(doc), product_codes: products.map((p) => p.code), option_ids: accessories.map((a) => a.option_id),
    };
    const saved = upsert_draft(draft);
    set_drafts(saved.drafts);
    if (!saved.ok) { show("초안을 저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요."); return; }
    set_store((prev) => prev && { ...prev, log: [log_entry(`초안 저장: ${title}`), ...prev.log].slice(0, 60) });
    show(`"${title}" 초안을 저장했어요.`);
  }
  async function load_draft(w: Draft) {
    if (!(await dialog({ title: `"${w.title}" 초안을 불러올까요?`, text: "지금 화면의 CI/PL 내용은 이 초안으로 바뀝니다.", ok: "불러오기", cancel: true }))) return;
    set_store((prev) => prev && { ...prev, doc: { ...normalize_doc(structuredClone(w.doc)), dest_country: w.country }, log: [log_entry(`초안 불러오기: ${w.title}`), ...prev.log].slice(0, 60) });
    set_works_open(false);
    const missing = w.product_codes.filter((c) => !products.some((p) => p.code === c));
    if (missing.length) show(`초안의 제품 ${missing.length}개가 지금 선택돼 있지 않아요. 제품 관리 탭에서 선택하세요.`);
    if (w.country !== country) router.push(`?country=${w.country}`, { scroll: false });
  }
  async function delete_draft(w: Draft) {
    if (!(await dialog({ title: `"${w.title}" 초안을 삭제할까요?`, ok: "삭제", cancel: true }))) return;
    set_drafts(remove_draft(w.id).drafts);
    set_store((prev) => prev && { ...prev, log: [log_entry(`초안 삭제: ${w.title}`), ...prev.log].slice(0, 60) });
  }

  function apply_pi(a: PiApply) {
    update((d) => {
      a.fields.forEach(([path, v]) => {
        const city = path === "dest" || path === "pod";
        set_path(d, path, city ? dest_city(v, country!) : v);
        if (city) d.dest_country = country;
      });
      a.items.forEach((it) => {
        const cur = d.items[it.code] ?? { ctn: 0, price: null };
        // PI 단가를 반영하지 못했으면 예전·기본 단가로 금액이 나가지 않게 담당자 확인 표시
        d.items[it.code] = { ctn: it.ctn ?? cur.ctn, price: it.price ?? cur.price, pi_price_check: it.price == null && it.price_unresolved };
      });
    }, `PI·PO 불러오기: ${a.file} · ${a.fields.length + a.items.length}개 항목`);
    show(`PI 내용으로 ${a.fields.length + a.items.length}개 항목을 채웠어요.`);
  }

  async function export_xlsx() {
    try {
      const name = await download_cipl_xlsx(D);
      set_store((prev) => prev && { ...prev, log: [log_entry(`엑셀 내보내기: ${name}`), ...prev.log].slice(0, 60) });
    } catch {
      void dialog({ title: "엑셀 파일을 만들지 못했어요.", text: "인터넷 연결을 확인하고 다시 눌러 주세요. 입력한 내용은 그대로 남아 있어요.", ok: "확인", cancel: false });
    }
  }

  const view = store.view;
  const consignee = D.consignee.map(([l, v]) => l + (v || "")).join("\n");

  return (
    <div className={s.stack}>
      {stale && (
        <section className={s.alert_fail} role="alert">
          <b>다른 탭에서 이 CI/PL을 고쳤어요.</b>
          <div className={s.row} style={{ marginTop: 6 }}>
            <span>이 탭의 내용은 예전 것이라 자동 저장과 엑셀·PDF 저장을 멈췄어요. 어느 내용을 남길지 고르세요.</span>
            <button type="button" className={`${s.btn} ${s.btn_small} ${s.btn_primary}`} onClick={() => { set_store(load_store()); set_seen_country(null); set_stale(false); show("최신 내용을 불러왔어요."); }}>최신 내용 불러오기</button>
            <button type="button" className={`${s.btn} ${s.btn_small}`} onClick={async () => {
              if (!(await dialog({ title: "이 탭 내용으로 저장할까요?", text: "다른 탭에서 고친 내용은 이 탭 내용으로 바뀌어요.", ok: "이 탭 내용으로 저장", cancel: true }))) return;
              save_store(store); set_stale(false);
            }}>이 탭 내용으로 저장</button>
          </div>
        </section>
      )}
      {failed_box}
      <PiImportPanel country={country} products={products} doc={doc} onApply={apply_pi}
        onMessage={(title, text) => void dialog({ title, text, ok: "확인", cancel: false })} />

      <section className={s.card}>
        <h2>해외 바이어 정보 (Consignee)</h2>
        <div className={s.grid3}>
          {buyer_input("company", "회사명 (Company)", "예: ABC Trading Pte. Ltd.")}
          {buyer_input("tax_code", "Tax code (사업자·세금 번호)", "바이어에게 받은 번호")}
          {buyer_input("contact", "담당자 (Attn.)", "직접 입력")}
          {buyer_input("email", "이메일", "직접 입력")}
          <TextField label="국가 · 전화 국가번호" value={`${f.country} · ${f.calling_code}`} onCommit={() => undefined} disabled />
          {buyer_input("phone", "전화 · 번호", `예: ${f.phone_example}`)}
          <div className={`${s.field} ${s.full} ${s.addr_split}`}>
            <label htmlFor="cipl_addr_raw">주소 한 줄 붙여 넣기 <span className={s.muted}>· 주소만 AI로 보내 나눠요 (연결 안 되면 규칙으로)</span></label>
            <div className={s.row}>
              <input id="cipl_addr_raw" className={s.input} style={{ flex: 1, minWidth: 220 }} defaultValue={doc.addr_raw} key={doc.addr_raw}
                placeholder={`예: ${f.address_sample}`} onBlur={(e) => { if (e.target.value !== doc.addr_raw) update((d) => { d.addr_raw = e.target.value; }); }} />
              <button type="button" className={`${s.btn} ${s.btn_primary} ${s.btn_small}`} onClick={() => void do_split()}>주소 분리</button>
            </div>
          </div>
          {buyer_input("line1", "주소 1 · 도로명·번지", f.line1_hint)}
          {buyer_input("line2", "주소 2 · 건물·층·호수 (선택)", f.line2_hint)}
          {buyer_input("city", "도시 (City)", f.city_hint)}
          {buyer_input("postal", "우편번호", `예: ${f.postal_example}`)}
        </div>
        <div className={s.field}>
          <span className={s.field_label}>CI/PL CONSIGNEE 표기 (자동 조립)</span>
          <div className={s.addr_preview}>{doc.buyer.company || doc.buyer.line1 ? consignee : <span className={s.muted}>입력하면 여기에 조립됩니다</span>}</div>
          {doc.buyer.phone && phone_info(doc.buyer.phone, country).ok && <span className={s.muted}>서류 전화 표기: {phone_info(doc.buyer.phone, country).intl}</span>}
        </div>
      </section>

      <section className={s.card}>
        <h2>선적 정보 (Shipment)</h2>
        <div className={s.grid3}>
          <TextField label="Invoice No." value={doc.inv_no} placeholder="예: 2026-Nov-001" onCommit={set_field("inv_no", "Invoice No.")} />
          <TextField label="Invoice Date" type="date" value={doc.inv_date} onCommit={set_field("inv_date", "Invoice Date")} />
          <TextField label="Terms of delivery" value={doc.incoterms} placeholder="FOB" onCommit={set_field("incoterms", "Terms of delivery")} />
          <TextField label="Packing List No." value={doc.pl_no} placeholder="예: 2026-01-001" onCommit={set_field("pl_no", "Packing List No.")} />
          <TextField label="Packing List Date" type="date" value={doc.pl_date} onCommit={set_field("pl_date", "Packing List Date")} />
          <TextField label="Notify Party" value={doc.notify} placeholder="same as consignee" onCommit={set_field("notify", "Notify Party")} />
          {pick("pol", "Port of Loading", POL_OPTIONS.map((o) => o.value), POL_OPTIONS[0].value, false)}
          {pick("dest", "Final Destination", DEST_OPTIONS[country].dest, dest_default(doc, country), true)}
          {pick("pod", "Port of Discharge", DEST_OPTIONS[country].pod, pod_default(country), true)}
          <TextField label="Vessel / Flight" value={doc.vessel} placeholder="선적 확정 후 입력" onCommit={set_field("vessel", "Vessel / Flight")} />
          <TextField label="Sailing on or about" type="date" value={doc.sailing} onCommit={set_field("sailing", "Sailing on or about")} />
          <TextField label="Country of Origin" value={doc.origin} placeholder="KOREA" onCommit={set_field("origin", "Country of Origin")} />
        </div>
        <TextArea label="Method and term of payment" value={doc.payment} onCommit={set_field("payment", "결제조건")} />
        <div className={s.grid3}>
          <TextArea label="Manufacturer (한 줄에 하나씩)" value={doc.manufacturer} placeholder="HYEYUM" onCommit={set_field("manufacturer", "Manufacturer")} />
          <TextArea label="Marks & Numbers" value={doc.marks} placeholder="FRONT AND BACK SIDES" onCommit={set_field("marks", "Marks & Numbers")} />
        </div>
      </section>

      <details className={`${s.card} ${s.fold}`} open={store.fold.bank}
        onToggle={(e) => { const open = e.currentTarget.open; if (open !== store.fold.bank) set_store((p) => p && { ...p, fold: { ...p.fold, bank: open } }); }}>
        <summary>은행 정보 (Bank Account Info)</summary>
        <p className={s.desc} style={{ marginTop: 8 }}>등록 계좌 목록·우선순위 방식은 아직 정하지 않았어요 (명세 7장). 지금은 직접 입력해요.</p>
        <div className={s.grid3}>
          {(["bank", "branch", "addr", "name", "no", "swift"] as const).map((k) => (
            <TextField key={k} label={{ bank: "Bank", branch: "Branch", addr: "Bank Address", name: "Account Name", no: "Account No", swift: "SWIFT CODE" }[k]}
              value={doc.bank[k]} onCommit={set_field(`bank.${k}`, `은행 ${k}`)} />
          ))}
        </div>
      </details>

      <details className={`${s.card} ${s.fold}`} open={store.fold.shipper}
        onToggle={(e) => { const open = e.currentTarget.open; if (open !== store.fold.shipper) set_store((p) => p && { ...p, fold: { ...p.fold, shipper: open } }); }}>
        <summary>수출자 정보 (Shipper)</summary>
        <p className={s.desc} style={{ marginTop: 8 }}>[ ] 표시는 자리표시예요. 실제 값으로 바꾸면 이 브라우저에 저장돼요.</p>
        <div className={s.grid3}>
          <TextField label="회사명" value={doc.shipper.name} onCommit={set_field("shipper.name", "수출자 회사명")} />
          <TextField label="Registration No" value={doc.shipper.reg} onCommit={set_field("shipper.reg", "수출자 Registration No")} />
          <TextField label="Attn" value={doc.shipper.attn} onCommit={set_field("shipper.attn", "수출자 Attn")} />
          <TextField label="Tel (CI · 하단 서명란)" value={doc.shipper.tel} onCommit={set_field("shipper.tel", "수출자 Tel (CI)")} />
          <TextField label="Tel (PL SHIPPER)" value={doc.shipper.pl_tel} onCommit={set_field("shipper.pl_tel", "수출자 Tel (PL)")} />
          <TextField label="E-mail" value={doc.shipper.email} onCommit={set_field("shipper.email", "수출자 E-mail")} />
        </div>
        <TextArea label="Address" value={doc.shipper.addr} onCommit={set_field("shipper.addr", "수출자 Address")} />
      </details>

      <ProductTable lines={lines} update={update} />
      <AccessoryCard lines={acc} doc={doc} available={source.accessories_available} update={update}
        ack={doc.no_accessories_ok} saved_count={saved_acc} onRetry={reload_source}
        onAck={(v) => update((d) => { d.no_accessories_ok = v; }, v ? "이 송장은 부속물품 없이 작성 확인" : "부속물품 없이 작성 확인 취소")} />

      <section className={s.card} aria-live="polite">
        {issues.length
          ? <div className={s.alert_fail}><b>누락·불일치 {issues.length}건</b><ul>{issues.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
          : <div className={s.alert_good}>누락 항목 없음</div>}
      </section>

      <section className={s.card} id="preview">
        <div className={s.row}>
          <div className={s.tabs} role="tablist">
            {(["CI", "PL"] as const).map((v) => (
              <button key={v} type="button" role="tab" aria-selected={view === v} className={`${s.tab} ${view === v ? s.tab_on : ""}`}
                onClick={() => set_store((p) => p && { ...p, view: v })}>{v === "CI" ? "Commercial Invoice" : "Packing List"}</button>
            ))}
          </div>
          <div className={s.spacer} />
          <button type="button" className={`${s.btn} ${s.btn_small}`} disabled={blocked} onClick={() => void export_xlsx()}>엑셀 내보내기 (CI·PL 시트)</button>
          <button type="button" className={`${s.btn} ${s.btn_small}`} disabled={blocked} onClick={() => set_print_mode(view)}>PDF 저장 · {view}만</button>
          <button type="button" className={`${s.btn} ${s.btn_primary} ${s.btn_small}`} disabled={blocked} onClick={() => set_print_mode("BOTH")}>PDF 저장 · CI·PL 한 파일</button>
        </div>
        {blocked && (
          <div className={s.alert_fail} style={{ marginTop: 8 }} role="status">
            <b>엑셀·PDF 저장 전에 해결할 것</b>
            <ul>{blockers.map((x, i) => <li key={i}>{x}</li>)}</ul>
          </div>
        )}
        <p className={s.muted} style={{ margin: "6px 0 0" }}>PDF는 인쇄 창에서 &quot;PDF로 저장&quot;을 고르세요. 서류별로 따로 받으려면 CI·PL을 바꿔 가며 한 번씩 저장하면 돼요.</p>
        <div className={s.doc_wrap}>{view === "CI" ? <CiPreview d={D} /> : <PlPreview d={D} />}</div>
      </section>

      {/* 인쇄할 서류만 body 바로 아래에 붙이고, 인쇄할 때 나머지는 display:none (빈 쪽이 생기지 않게) */}
      {print_mode && createPortal(
        <div className={s.print_target} aria-hidden="true">
          {print_mode !== "PL" && <CiPreview d={D} />}
          {print_mode === "BOTH" && <div className={s.page_break} />}
          {print_mode !== "CI" && <PlPreview d={D} />}
        </div>,
        document.body,
      )}

      <div className={s.row}>
        <button type="button" className={s.btn} onClick={() => set_works_open(true)}>이전 작업 ({my_drafts.length})</button>
        <div className={s.spacer} />
        <button type="button" className={`${s.btn} ${s.btn_primary}`} onClick={() => void save_draft()}>초안 저장</button>
      </div>

      <details className={`${s.card} ${s.fold}`}>
        <summary>수정·확인 이력 <span className={s.muted}>(최근 60건)</span></summary>
        <div className={s.log} style={{ marginTop: 10 }}>
          {store.log.length ? store.log.map((l, i) => <div key={i}>{l.at} · [{l.who}] {l.msg}</div>) : "아직 이력이 없습니다."}
        </div>
      </details>

      {works_open && (
        <Modal title="이전 작업" wide onClose={() => set_works_open(false)}>
          {my_drafts.length ? my_drafts.map((w) => (
            <div key={w.id} className={s.work}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <b>{w.title}</b>
                <div className={s.muted}>저장 {w.saved_at}</div>
                <dl>
                  <dt>나라</dt><dd>{COUNTRY_KO[w.country]}{w.doc.dest ? ` · ${w.doc.dest}` : ""}</dd>
                  <dt>바이어</dt><dd>{w.doc.buyer.company || "-"}</dd>
                  <dt>Invoice</dt><dd>{w.doc.inv_no || "-"}</dd>
                </dl>
              </div>
              <div style={{ display: "grid", gap: 6 }}>
                <button type="button" className={`${s.btn} ${s.btn_primary}`} onClick={() => void load_draft(w)}>불러오기</button>
                <button type="button" className={`${s.btn} ${s.btn_small}`} onClick={() => void delete_draft(w)}>삭제</button>
              </div>
            </div>
          )) : <p className={s.muted}>저장한 초안이 없습니다.</p>}
        </Modal>
      )}

      {ask && (
        <Modal title={ask.title} onClose={() => close_ask(ask.input !== undefined ? null : false)}>
          {ask.text && <p className={s.muted}>{ask.text}</p>}
          {ask.input !== undefined && (
            <input className={s.input} autoFocus defaultValue={ask.input} aria-label={ask.title}
              onKeyDown={(e) => { if (e.key === "Enter") close_ask(e.currentTarget.value); }} id="cipl_ask_input" />
          )}
          <div className={s.dialog_foot}>
            <span className={s.dialog_note} />
            {ask.cancel && <button type="button" className={s.btn} onClick={() => close_ask(ask.input !== undefined ? null : false)}>취소</button>}
            <button type="button" className={`${s.btn} ${s.btn_primary}`} onClick={() => {
              const el = document.getElementById("cipl_ask_input") as HTMLInputElement | null;
              close_ask(ask.input !== undefined ? el?.value ?? "" : true);
            }}>{ask.ok}</button>
          </div>
        </Modal>
      )}

      {toast && <div className={s.toast} role="status">{toast}</div>}
    </div>
  );
}
