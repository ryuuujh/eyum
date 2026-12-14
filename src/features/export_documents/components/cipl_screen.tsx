"use client";
// CI/PL 탭 화면 (Claude, 11/30). 데모 cipl_decl.html의 CI/PL 화면을 옮겼다.
// 제품·부속물품은 제품 관리 탭 통로에서 읽고, 입력값은 이 브라우저(localStorage)에 계정별로 자동 저장한다.
// 2026-12-10 저장 권한 공지: [임시 저장]은 작성한 계정 본인만, [저장]한 결과는 혜윰 팀원 모두가 조회·불러오기·수정·삭제 (document_saves.ts)
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { account_client, useAccount } from "@/features/login_management/account_session";
import { AccountChangedError, DraftChangedError, ResultConflictError, TITLE_MAX, account_saves, fit_title, local_saves, type DocSaves, type SharedResult } from "../document_saves";
import { INCOTERM_CODES, address_format, country_name, dest_options, is_known, ORIGIN, POL_OPTIONS, blank_buyer, incoterm_code } from "../defaults";
import {
  accessory_label, accessory_lines, doc_title, buyer_check, free_origin_items, is_notice, fta_on_for, fta_scope, fta_scope_changed, origin_all_foreign, origin_unknown, chosen_dest, cipl_blockers, cipl_issues, restore_gap, saved_accessory_count, dest_city, dest_default, dest_full, currency_info, doc_currency, form_data, pod_default, product_lines, round_money, terms_field, terms_place_check, type DocData,
} from "../calc";
import { addr_country, split_address } from "../address";
import { match_places, usePlaces } from "../places";
import { download_cipl_xlsx, file_base, safe_name } from "../excel_export";
import { load_source, type SourceData } from "../source";
import { fta_decision, load_krw_rates, needs_rates, type RatesState } from "../fta_origin";
import { BANKS_KEY, DRAFTS_KEY, STORE_KEY, bank_of, draft_owner, load_banks, load_store, normalize_doc, save_banks, save_store, store_owner_of } from "../storage";
import type { BankAccount, Buyer, CiplDoc, CiplStore, CountryCode, Draft, RestoreMissing } from "../types";
import { BankFields } from "./bank_section";
import { TemplatePreview, TemplateUploadButton, type Template, type TemplateApi } from "./template_fill_panel";
import { CiPreview, PlPreview } from "./doc_preview";
import { fit_pl_page } from "../print_fit";
import { DateField, MarkMissing, TextArea, TextField } from "./fields";
import { AccessoryCard, ProductTable } from "./item_tables";
import { PiImportPanel, set_path, type PiApply } from "./pi_import_panel";
import { pi_price_check_after } from "../pi_import";
import s from "../cipl.module.css";

type Ask = { title: string; text?: string; input?: string; ok: string; cancel: boolean; resolve: (v: string | boolean | null) => void };

// 나라 이름 뒤 조사 (2026-12-10 CI/PL 실행 점검: "일본라"·"미국라"). 받침 있으면 이라·으로, 없거나 ㄹ 받침이면 라·로
const final_consonant = (w: string) => { const c = w.trim().charCodeAt(w.trim().length - 1); return c >= 0xac00 && c <= 0xd7a3 ? (c - 0xac00) % 28 : 0; };
const with_ira = (w: string) => w + (final_consonant(w) ? "이라" : "라");
const with_ro = (w: string) => w + (final_consonant(w) && final_consonant(w) !== 8 ? "으로" : "로");

/** 저장소 오류 → 안내 문구 */
function save_error_text(e: unknown): string {
  if (e instanceof AccountChangedError) return "로그인 계정이 바뀌어 저장하지 않았습니다. 지금 계정으로 다시 시도하세요.";
  const x = (typeof e === "object" && e !== null ? e : {}) as { code?: unknown; message?: unknown };
  const msg = String(x.message ?? "");
  if (msg === "local_storage_failed") return "저장에 실패했습니다. 브라우저 저장 공간을 확인하세요.";
  if (x.code === "42501" || /row-level security|permission denied/i.test(msg)) return "권한이 없어 처리하지 못했습니다. 혜윰 팀원 계정으로 로그인했는지 확인하세요.";
  if (x.code === "23514" && /title/i.test(msg)) return `문서 이름이 너무 깁니다. ${TITLE_MAX}자 이하로 줄여 주세요.`;
  if (x.code === "42P01" || x.code === "PGRST205") return "CI/PL 저장 표가 아직 DB에 없습니다. DB 담당자에게 마이그레이션 적용을 요청하세요.";
  return "처리하지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.";
}
const DELETE_SHARED = "삭제하면 모든 팀원의 목록에서 사라집니다. 삭제할까요?";   // 저장 권한 공지(2026-12-10)의 확인 문구 그대로


type WorksFilter = { q: string; kind: "" | "temp" | "saved"; country: string; sort: "new" | "old" | "name" };
const EMPTY_WORKS_FILTER: WorksFilter = { q: "", kind: "", country: "", sort: "new" };
export function CiplScreen({ country, initial_view, initial_draft }: { country: CountryCode | null; initial_view?: "CI" | "PL"; initial_draft?: string }) {
  const router = useRouter();
  const { profile, status: account_status, user_id } = useAccount();
  const who = profile?.name || "담당자";
  const owner = draft_owner(profile?.email);
  // 작업 중 값(자동 저장)의 주인: 로그인 확인 중이면 null. store_for = 지금 화면 값을 읽어 온 주인 (계정이 바뀌면 다시 읽기 전까지 화면을 감춤)
  const store_owner = store_owner_of(account_status, user_id);
  const [store_for, set_store_for] = useState<string | null>(null);
  const store_for_ref = useRef<string | null>(null);
  // 문서 저장소: 연결 설정이 없으면 이 브라우저, 로그인하면 계정 DB, 로그아웃·확인 중이면 없음(저장 버튼 막힘)
  const saves = useMemo<DocSaves | null>(() => {
    if (account_status === "unconfigured") return local_saves(owner);
    const client = account_status === "ready" && user_id ? account_client() : null;
    return client && user_id ? account_saves(client, user_id, owner) : null;
  }, [account_status, user_id, owner]);

  const [store, set_store] = useState<CiplStore | null>(null);
  const [drafts, set_drafts] = useState<Draft[]>([]);   // 내 임시 저장
  const [results, set_results] = useState<SharedResult[]>([]);   // 팀이 저장한 결과
  const [saves_error, set_saves_error] = useState("");
  // 지금 화면에 불러온 저장 결과 (그 결과를 고쳐 저장할 때 다른 팀원이 먼저 고쳤는지 순번으로 확인)
  const [editing, set_editing] = useState<{ id: string; revision: number; title: string } | null>(null);
  // 이 화면이 마지막으로 불러오거나 저장한 내 임시 저장(그때의 save_token). 결과로 저장할 때 같은 이름 임시 저장을 지울지 판단한다
  // (#48 415ee43 검토 4: 다른 창이 더 새로 임시 저장했으면 지우지 않는다)
  const autosave_failed = useRef(false);
  const [draft_seen, set_draft_seen] = useState<{ id: string; token: string | null } | null>(null);
  const saves_seq = useRef(0);
  const [banks, set_banks] = useState<BankAccount[]>([]);
  const [bank_manage, set_bank_manage] = useState(false);
  const [seen_country, set_seen_country] = useState<CountryCode | null>(null);
  const [source, set_source] = useState<SourceData | null>(null);
  const [source_error, set_source_error] = useState("");
  const [toast, set_toast] = useState("");
  const [ask, set_ask] = useState<Ask | null>(null);
  const [works_open, set_works_open] = useState(false);
  // 12/14 26차(채채): [이전 작업] 창을 다른 탭 보관함처럼 검색·구분·국가·정렬 + 표로
  const [works_filter, set_works_filter] = useState(EMPTY_WORKS_FILTER);
  // 12/13 채채(UI 통일): [이전 작업]은 제목 줄(공통 위 줄의 #top_bar_tools, 수출국 단추 옆)에 띄운다. 자리를 찾기 전에는 원래 자리에 둔다
  const [tool_slot, set_tool_slot] = useState<HTMLElement | null>(null);
  useEffect(() => { queueMicrotask(() => set_tool_slot(document.getElementById("top_bar_tools"))); }, []);
  const [print_mode, set_print_mode] = useState<"CI" | "PL" | "BOTH" | "TPL" | null>(null);   // TPL = 업로드 양식
  // 업로드한 다른 양식 (이 화면에만 들고 있음 · 새로고침하면 사라짐). tpl_on = 미리보기에서 그 양식 탭을 보는 중
  const [tpl, set_tpl] = useState<Template | null>(null);
  const [tpl_on, set_tpl_on] = useState(false);
  const [tpl_api, set_tpl_api] = useState<TemplateApi | null>(null);   // 업로드 양식 탭에서 [엑셀 내보내기]·[PDF 저장]이 쓰는 값
  const [print_data, set_print_data] = useState<DocData | null>(null);   // 저장본(스냅숏) 인쇄 시 그 값, 아니면 지금 화면 값
  const [print_name, set_print_name] = useState<string | null>(null);   // 저장본 PDF 파일 이름 = 저장한 이름
  const [pdf_menu, set_pdf_menu] = useState(false);
  const toast_timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // 다른 탭이 같은 CI/PL을 고치면 이 탭은 "예전 내용"이 된다. 자동으로 받아오지 않고(다른 국가 값이 섞이지 않게)
  // 자동 저장·서류 저장을 멈춘 뒤 어느 쪽을 남길지 담당자가 고른다 (PR #11 리뷰)
  const [stale, set_stale] = useState(false);
  const doc_json = useRef("");
  // [주소 분리] 응답을 기다리는 동안 주소가 바뀌면 그 결과를 버리기 위한 번호와 지금 주소 (#36 리뷰)
  const split_seq = useRef(0);
  const addr_now = useRef("");
  // 화면을 연 것만으로 생긴 정리(국가 맞춤)는 저장하지 않는다 → 다른 탭을 "예전 내용"으로 만들지 않게.
  // 담당자가 고치면 doc가 새 객체가 되므로 그때부터 저장된다
  const [unsaved_doc, set_unsaved_doc] = useState<CiplDoc | null>(null);
  const [view_applied, set_view_applied] = useState(false);   // 수출신고서 탭에서 ?view=CI|PL 로 왔을 때 한 번만 적용
  const draft_opened = useRef(false);   // HOME에서 ?draft=<id> 로 왔을 때 한 번만 불러오기
  // 싱가포르·프랑스 외 나라의 Final Destination·Port of Discharge 후보 (UN/LOCODE, 12/08). 목록 파일이 없으면 빈 배열 → 직접 입력만
  const free_country = country && !is_known(country) ? country : null;
  const dest_places = usePlaces(free_country, "dest");
  const pod_places = usePlaces(free_country, "pod");
  useEffect(() => { doc_json.current = store ? JSON.stringify(store.doc) : ""; addr_now.current = store?.doc.addr_raw.trim() ?? ""; }, [store]);

  const reload_source = () => {
    set_source(null);
    set_source_error("");
    load_source().then(set_source).catch((e: unknown) => set_source_error(e instanceof Error ? e.message : "제품 정보를 불러오지 못했습니다."));
  };
  // 내 임시 저장·팀 저장 결과 목록을 다시 받는다 (마지막 요청만 반영)
  async function refresh_saves(from: DocSaves | null = saves) {
    const id = ++saves_seq.current;
    if (!from) { set_drafts([]); set_results([]); set_saves_error(""); return; }
    try {
      const [d, r] = await Promise.all([from.list_drafts(), from.list_results()]);
      if (id === saves_seq.current) { set_drafts(d); set_results(r); set_saves_error(""); }
    } catch (e) {
      if (id === saves_seq.current) set_saves_error(save_error_text(e));
    }
  }
  // 저장값은 브라우저에만 있으므로 화면이 뜬 뒤 읽는다
  useEffect(() => {
    queueMicrotask(() => set_banks(load_banks()));
    load_source().then(set_source).catch((e: unknown) => set_source_error(e instanceof Error ? e.message : "제품 정보를 불러오지 못했습니다."));
    // 다른 탭에서 고친 값·초안을 받아 온다 (먼저 열어 둔 탭이 예전 값으로 덮어쓰지 않게)
    const on_storage = (e: StorageEvent) => {
      if (e.key === BANKS_KEY) set_banks(load_banks());
      if (e.key === STORE_KEY && e.newValue) {
        try {
          const raw = JSON.parse(e.newValue) as { doc?: CiplDoc; owner?: string };
          if ((raw.owner || "local") !== store_for_ref.current) return;   // 다른 계정의 작업 값은 이 화면과 무관 (계정이 바뀌면 아래에서 다시 읽는다)
          const other = JSON.stringify(normalize_doc(raw.doc));
          if (other !== JSON.stringify(normalize_doc(JSON.parse(doc_json.current || "null") as CiplDoc | null))) set_stale(true);
        } catch { set_stale(true); }
      }
    };
    window.addEventListener("storage", on_storage);
    return () => window.removeEventListener("storage", on_storage);
  }, []);
  // 로그인 계정이 정해지면(바뀌면) 그 계정의 작업 값을 읽는다. 다른 계정 값이면 수출자·은행 정보만 이어 쓴다 (storage.ts load_store)
  useEffect(() => {
    if (store_owner === null) return;
    // 연 것만으로는 저장하지 않는다 (1순위 계좌 기본값 등이 다른 탭을 "예전 내용"으로 만들지 않게). 담당자가 고치면 저장
    queueMicrotask(() => {
      const st = load_store(store_owner);
      store_for_ref.current = store_owner;
      set_unsaved_doc(st.doc); set_store(st); set_store_for(store_owner); set_stale(false); set_editing(null); set_draft_seen(null); set_seen_country(null);
    });
  }, [store_owner]);
  // 문서 목록: 저장소가 정해지면(계정이 바뀌면) 다시 받는다. 이 브라우저 저장소면 다른 탭의 변경도 받는다
  useEffect(() => {
    queueMicrotask(() => void refresh_saves(saves));
    if (saves?.kind !== "local") return;
    const on_drafts = (e: StorageEvent) => { if (e.key === DRAFTS_KEY) void refresh_saves(saves); };
    window.addEventListener("storage", on_drafts);
    return () => window.removeEventListener("storage", on_drafts);
  }, [saves]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // 읽어 온 주인과 지금 로그인 계정이 같을 때만 저장한다 (계정을 바꾸는 사이 A의 값이 B 이름으로 저장되지 않게)
    if (!store || stale || store.doc === unsaved_doc || !store_for || store_for !== store_owner) return;
    // 자동 저장이 실패하면(브라우저 저장 공간 부족 등) 한 번 알린다. 다시 성공하면 다음 실패 때 또 알린다 (#48 75a6202 재검토 6)
    const ok = save_store(store, store_for);
    if (!ok && !autosave_failed.current) show("이 브라우저에 작업 중 값을 자동 저장하지 못했습니다(저장 공간 부족 등). 계정을 바꾸거나 창을 닫기 전에 [임시 저장]하세요.", 8000);
    autosave_failed.current = !ok;
  }, [store, stale, unsaved_doc, store_for, store_owner]);
  useEffect(() => {
    if (!print_mode) return;
    // PDF 파일 이름 = 문서 제목. 인쇄 창이 바로 돌아오지 않는 브라우저(파이어폭스 등)도 있어 제목은 인쇄가 끝난 뒤(afterprint) 되돌린다
    const title = document.title;
    const done = () => { document.title = title; delete document.body.dataset.printing; set_print_mode(null); set_print_data(null); set_print_name(null); };
    window.addEventListener("afterprint", done, { once: true });
    document.body.dataset.printing = "cipl";
    // 12/11 요청: 저장 이름과 같은 "날짜 - 국가 - 바이어 - 제품". 통합은 그대로, 개별은 " - CI" · " - PL", 다른 양식은 " - 양식 파일 이름"
    const base = file_base(print_name ?? (store && country ? doc_title(store.doc, country, lines) : ""));
    const part = print_mode === "BOTH" ? "" : print_mode === "TPL" ? file_base((tpl_api?.file || "양식").replace(/\.xlsx$/i, "")) : print_mode;
    document.title = base
      ? (part ? `${base} - ${part}` : base)
      : `${safe_name(print_data?.inv_no || store?.doc.inv_no || "") || "HYEYUM"}_${print_mode === "BOTH" ? "CI_PL" : print_mode === "TPL" ? tpl_api?.file || "양식" : print_mode}`;
    // PR #48 검토(12/11): 가로 A4에서 PL이 조금 넘쳐 2쪽(꼬리말만)이 되던 것 — 인쇄 직전에 높이를 재 한 쪽에 맞춘다
    if (print_mode === "PL" || print_mode === "BOTH") fit_pl_page(document.querySelector<HTMLElement>(`.${s.print_target} .${s.pl_land}`));
    window.print();
    return () => { window.removeEventListener("afterprint", done); document.title = title; };
  }, [print_mode, print_data, store?.doc.inv_no]); // eslint-disable-line react-hooks/exhaustive-deps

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
    // 이전 국가 기준 바이어 정보가 남아 있으면 확인 전까지 저장을 막는다. 원래 국가로 돌아오면 해제
    const has_buyer = Object.values(store.doc.buyer).some((v) => String(v).trim()) || !!store.doc.addr_raw.trim();
    const from = changed && has_buyer ? store.doc.buyer_from ?? store.doc.dest_country : store.doc.buyer_from;
    const doc = { ...store.doc, dest_country: country, dest: changed ? "" : store.doc.dest, pod: changed ? "" : store.doc.pod, buyer_from: from === country ? null : from };
    set_unsaved_doc(doc);
    set_store({
      ...store,
      ...view_patch,
      doc,
      log: changed ? [{ at: new Date().toLocaleString("ko-KR"), who, msg: `수출국 변경 → ${country_name(country)}` }, ...store.log].slice(0, 60) : store.log,
    });
  } else if (store && "view" in view_patch) {
    set_store({ ...store, ...view_patch });
  }

  const show = (msg: string, ms = 2200) => {
    set_toast(msg);
    clearTimeout(toast_timer.current);
    toast_timer.current = setTimeout(() => set_toast(""), ms);
  };
  const money_total = (v: number, cur?: string) => {
    const c = currency_info(cur);
    return `${c.code} ${round_money(v, c.code).toLocaleString("en-US", { minimumFractionDigits: c.dp, maximumFractionDigits: c.dp })}`;
  };
  const dialog = (a: Omit<Ask, "resolve">) => new Promise<string | boolean | null>((resolve) => set_ask({ ...a, resolve }));
  const close_ask = (v: string | boolean | null) => { ask?.resolve(v); set_ask(null); };
  const log_entry = (msg: string) => ({ at: new Date().toLocaleString("ko-KR"), who, msg });

  /** CI 통화 바꾸기: 직접 넣은 단가(0 = 무상 제외)는 이전 통화 기준이라 비운다. 기본 단가가 새 통화인 품목은 그 단가로 채워진다 */
  async function change_currency(cur: string) {
    if (!store) return;
    const old = doc_currency(store.doc);
    if (cur === old) return;
    const priced = [...Object.values(store.doc.items), ...Object.values(store.doc.accessories)].filter((e) => e.price != null && e.price !== 0).length;
    if (priced) {
      const ok = await dialog({
        title: `CI 통화를 ${old}에서 ${cur}로 바꿀까요?`,
        // 2026-12-10 CI/PL 실행 점검: 제목만 있어 [바꾸기]를 누르면 단가가 말없이 비워짐
        text: `지금 ${old}로 넣은 단가 ${priced}개가 비워집니다 (무상 0은 유지). 환율로 바꾸지 않으니 ${cur} 단가를 다시 입력하세요.`,
        ok: "바꾸기", cancel: true,
      });
      if (ok !== true) return;
    }
    update((d) => {
      d.currency = cur;
      for (const e of [...Object.values(d.items), ...Object.values(d.accessories)]) if (e.price != null && e.price !== 0) e.price = null;
    }, `CI 통화 ${old} → ${cur}${priced ? ` (직접 입력 단가 ${priced}개 비움)` : ""}`);
  }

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

  // HOME '이어서 할 작업'에서 ?draft=<id> 로 왔으면 그 초안을 불러온다 (home_work_items.ts). 빠진 품목 확인에 제품 정보가 필요해 불러온 뒤에 연다.
  // 불러오기 확인 창은 그대로 띄운다(지금 작성 중인 내용이 바뀌므로). 끝나면 주소에서 draft를 지워 새로 고침해도 다시 묻지 않게 한다
  useEffect(() => {
    // 로그인 정보를 받기 전이면 기다린다. 이 계정의 작업 값을 읽은 뒤에 연다 (읽기 전에 열면 계정 값 읽기가 불러온 문서를 덮음)
    if (!initial_draft || draft_opened.current || !store || !source || !country || account_status === "loading" || store_for !== store_owner) return;
    draft_opened.current = true;
    // 본인 임시 저장만 연다 (#39 4차 리뷰, 2026-12-10 저장 권한 공지). 계정 DB는 본인 행만 돌려주고, 이 브라우저 저장소는 local_saves가 소유자로 거른다
    void (async () => {
      let w: Draft | undefined;
      let failed = false;
      try { w = saves ? (await saves.list_drafts()).find((d) => d.id === initial_draft) : undefined; } catch { failed = true; }
      const ok = w ? await load_draft(w) : false;
      if (!saves) show("로그인한 뒤 본인이 임시 저장한 문서를 이어서 열 수 있습니다.", 5000);
      else if (failed) show("임시 저장 목록을 받지 못했습니다. [이전 작업]에서 다시 열어 주세요.", 5000);
      else if (!w) show("이어서 열 문서를 찾지 못했습니다. 삭제됐거나 다른 계정이 임시 저장한 문서일 수 있습니다 (임시 저장은 본인만 열 수 있음).", 5000);
      router.replace(`/export_documents?country=${ok && w ? w.country : country}`, { scroll: false });
    })();
  }, [initial_draft, store, source, country, account_status, store_for, store_owner, saves]); // eslint-disable-line react-hooks/exhaustive-deps

  // FTA 원산지신고 문안 (12/08): EU·영국·튀르키예 건은 6,000유로 이하인지 봐야 해서, CI 통화가 EUR가 아니면 환율(HOME과 같은 수출입은행 매매기준율)을 받는다
  const [rates, set_rates] = useState<RatesState | null>(null);
  const ci_cur = store ? doc_currency(store.doc) : "USD";
  const want_rates = needs_rates(country, ci_cur);
  useEffect(() => {
    if (!want_rates) return;
    let live = true;   // 받기 전(null)은 fta_decision이 "받는 중"으로 본다
    void load_krw_rates().then((r) => { if (live) set_rates(r ?? "failed"); });
    return () => { live = false; };
  }, [want_rates]);

  if (!country) return <section className={`${s.card} ${s.notice}`}>상단 [국가 선택]을 눌러 수출국을 고르세요.</section>;
  if (source_error) {
    return (
      <section className={`${s.card} ${s.notice}`} role="alert">
        {source_error}
        <div style={{ marginTop: 10 }}><button type="button" className={`${s.btn} ${s.btn_small}`} onClick={reload_source}>다시 불러오기</button></div>
      </section>
    );
  }
  if (!store || !source || store_for !== store_owner) return <section className={`${s.card} ${s.notice}`} role="status">{source ? "작업 내용을 불러오는 중…" : "제품 정보를 불러오는 중…"}</section>;
  const failed = source.failed_products;
  const failed_box = failed.length > 0 && (
    <section className={s.alert_fail} role="alert">
      <b>제품 정보 조회 실패 ({failed.length}건): {failed.join(", ")}</b>
      <div className={s.row} style={{ marginTop: 6 }}>
        <span>해당 제품은 표와 서류에서 제외되며, 다시 불러오기 전까지 엑셀·PDF 저장이 제한됩니다.</span>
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
  const f = address_format(country);
  const bc = buyer_check(doc, country);
  const ac = addr_country(doc.addr_raw);
  const addr_mismatch = ac && ac !== country ? ac : null;   // 주소에 적힌 국가가 수출국과 다름
  const issues = [...failed.map((n) => `${n}: 제품 정보 조회 실패 (다시 불러오기 필요)`), ...cipl_issues(doc, country, lines, acc)];
  const save_issues = issues.filter((x) => !is_notice(x)).length;   // 고칠 수 없는 안내는 [저장]을 막지 않음
  // 서류(엑셀·PDF)에 틀린 값이 나가지 않게, 아래 중 하나라도 있으면 저장을 막고 이유를 보여 준다
  const saved_acc = saved_accessory_count(doc);
  const gap = restore_gap(doc, source);   // 불러온 문서에서 빠진 품목 (누락 안내·제외 버튼에 쓴다)
  // 판단은 수출신고서 탭과 같은 cipl_blockers를 쓰고, 다른 탭 변경(stale)만 이 화면에서 덧붙인다
  const blockers = [
    ...(stale ? ["다른 탭에서 수정된 내용 있음 (상단에서 적용할 내용 선택)"] : []),
    ...cipl_blockers(doc, lines, acc, { ...source, country }),
  ];
  const blocked = blockers.length > 0;
  const terms_check = terms_place_check(doc, country);
  // 누락·불일치와 저장 불가 사유를 한 목록으로: 저장을 막는 줄을 먼저, 같은 품목·같은 내용의 안내는 한 번만 (12/04 요청: 두 상자가 겹쳐 번잡)
  const topic = (x: string) => {
    const i = x.indexOf(": "), who = i >= 0 ? x.slice(0, i) : "", what = i >= 0 ? x.slice(i + 2) : x;
    const t = /입수/.test(what) ? "upc" : /개당 순중량 미등록/.test(what) ? "unit_nw" : /박스 (순중량·총중량|중량) 미등록/.test(what) ? "ctn_kg" : /박스 수 0/.test(what) ? "ctn0" : /단가/.test(what) ? "price"
      : /^수량 0/.test(what) ? "qty0" : /^순중량 미입력/.test(what) ? "nw" : /^총중량 미입력/.test(what) ? "gw" : /제품 정보/.test(what) ? "fail" : what;
    return `${who}|${t}`;
  };
  const block_topics = new Set(blockers.map(topic));
  const notes = [...blockers.map((text) => ({ text, block: true })), ...issues.filter((x) => !block_topics.has(topic(x))).map((text) => ({ text, block: false }))];
  const block_count = blockers.length;
  const ci_total = [...lines, ...acc].reduce((a, x) => a + x.amt, 0);
  // 수량을 넣은 품목이 하나도 없으면 판단하지 않는다 (2026-12-10 CI/PL 실행 점검: 처음 화면 € 0.00에 문안 체크 칸이 보이고 켜면 빈 범위가 저장됨)
  const shipped = lines.some((l) => l.qty || l.ctn) || acc.some((l) => l.qty);
  const fta = !shipped ? null : fta_decision(country, ci_total, doc_currency(doc), rates, origin_unknown(lines, acc), {
    // 켤 때의 품목·원산지 범위와 다르면 끈 것으로 보고 다시 확인하게 한다 (#39 7차 재확인 2)
    on_for: fta_on_for(doc, lines, acc),
    scope_changed: fta_scope_changed(doc, lines, acc), all_foreign: origin_all_foreign(lines, acc), free_origin: free_origin_items(lines, acc) });
  const D = form_data(doc, country, lines, acc, fta);

  // ---------- 바이어 ----------
  const buyer_input = (k: keyof Buyer, label: string) => {
    const err = (bc as Partial<Record<keyof Buyer, string>>)[k] ?? "";
    // 전화 국가번호는 수출국으로 정해지므로 고를 칸 없이 전화번호 칸 앞에 회색으로 고정해 보여 준다 (값에는 넣지 않음)
    const phone = k === "phone" ? { prefix: f.calling_code, prefix_title: `${f.country} 국가번호 (수출국 기준)` } : {};
    return <TextField label={label} value={doc.buyer[k]} error={err} showErrorBadge={!!doc.buyer[k].trim()}
      type={k === "email" ? "email" : k === "phone" ? "tel" : "text"} onCommit={set_field(`buyer.${k}`, `바이어 ${label}`)} {...phone} />;
  };
  async function do_split() {
    const raw = doc.addr_raw.trim();
    if (!raw) return;
    // 다른 나라 주소를 수출국 규칙으로 나누면 우편번호·도시가 틀리게 들어간다 (12/07: 싱가포르 수출 + 프랑스 주소 → 도시 Singapore, 우편번호 빈 칸)
    if (addr_mismatch) {
      show(`주소가 ${country_name(addr_mismatch)} 주소라 수출국(${country_name(country!)}) 기준으로 나누지 않았습니다. 상단 [국가 선택]을 확인하세요.`);
      return;
    }
    const seq = ++split_seq.current;
    show("주소 분리 중…");
    const { result, via } = await split_address(raw, country!);
    // 기다리는 사이 PI 반영·직접 수정으로 주소가 바뀌었거나 더 나중에 [주소 분리]를 눌렀으면 이 결과는 버린다 (옛 주소가 들어가지 않게, #36 리뷰)
    if (seq !== split_seq.current || addr_now.current !== raw) {
      if (seq === split_seq.current) show("주소가 바뀌어 이전 분리 결과는 반영하지 않았습니다. [주소 분리]를 다시 누르세요.");
      return;
    }
    update((d) => {
      if (d.addr_raw.trim() !== raw) return;
      d.addr_split_from = raw;
      Object.assign(d.buyer, { line1: result.line1, line2: result.line2, state: result.state, postal: result.postal,
        city: result.city || (country === "sg" ? "Singapore" : d.buyer.city) });
    }, `바이어 주소 분리 (${via})`);
    show(`주소 분리 완료 (${via === "AI" ? "AI" : "규칙"})`);
  }

  // ---------- 선적 선택 칸 ----------
  const pick = (path: "pol" | "dest" | "pod", label: string, options: string[], fallback: string, custom: boolean) => {
    const city = path !== "pol";
    const saved = path === "pol" ? doc.pol : chosen_dest(doc, country)[path];
    const current = (city ? dest_city(saved, country) : saved) || fallback;
    if (options.length === 1) return <TextField label={label} value={options[0]} onCommit={() => undefined} disabled />;
    // 선택지가 없는 나라(싱가포르·프랑스 외, 12/08): 입력하면 후보(UN/LOCODE)가 뜨고, 후보에 없는 값도 그대로. 예시 글씨 없음(12/08 요청). 서류에는 ", 국가명"을 붙인다
    if (!options.length && city) {
      const places = path === "dest" ? dest_places : pod_places;
      // 칸에는 서류와 같이 "SHANGHAI, CHINA"로 보인다 (12/12 요청). 저장값은 도시만 (onCommit에서 ", 국가명"을 뗀다)
      const full = (c: string) => (c ? `${c}, ${address_format(country).country}` : "");
      return <TextField label={label} value={full(current)}
        suggest={places.length ? (typed) => match_places(places, dest_city(typed, country), 20, country).map((o) => ({ ...o, value: full(o.value) })) : undefined}
        onCommit={(v) => update((d) => { d[path] = dest_city(v.trim().toUpperCase(), country); d.dest_country = country; if (d.legacy_terms && terms_field(incoterm_code(d.legacy_terms)) === path) d.legacy_terms = ""; }, `CI/PL 수정: ${label}`)} />;
    }
    const list = options.includes(current) || !current ? options : [...options, current];
    const short = (o: string) => (path === "pol" ? o.replace(/,\s*R\.O\.KOREA$/, "") : o);
    return (
      <div className={s.field}>
        <label htmlFor={`cipl_${path}`}>{label}</label>
        <div className={s.pick}>
        <select id={`cipl_${path}`} className={`${s.select} ${s.pick_select} ${doc.review_on && !current ? s.missing : ""}`} value={current} onChange={async (e) => {
          let v = e.target.value;
          if (!v) return;
          if (v === "__custom") {
            const typed = await dialog({ title: "직접 입력 (영문 대문자 권장)", input: current, ok: "확인", cancel: true });
            if (typeof typed !== "string" || !typed.trim()) return;
            v = typed.trim().toUpperCase();
          }
          // 예전 인도조건("DAP LYON")의 장소 칸(Final Destination)을 직접 고르면 확인한 것으로 보고 예전 값을 지운다. 다른 칸(적재항 등)은 지우지 않는다 (#36 3차 리뷰)
          update((d) => { d[path] = city ? dest_city(v, country) : v; if (city) d.dest_country = country; if (d.legacy_terms && terms_field(incoterm_code(d.legacy_terms)) === path) d.legacy_terms = ""; }, `CI/PL 수정: ${label}`);
        }}>
          {!current && <option value="">- 선택 -</option>}
          {list.map((o) => <option key={o} value={o}>{short(o)}</option>)}
          {custom && <option value="__custom">직접 입력…</option>}
        </select>
        {/* 목록에는 도시·항구 이름만, 닫힌 칸에는 서류에 들어갈 값(", 국가명" 포함)을 겹쳐 보여 준다 */}
        <span className={s.pick_value} aria-hidden="true">{city ? dest_full(current, country) : current}</span>
        </div>
      </div>
    );
  };

  // ---------- 임시 저장·저장 결과 ----------
  // 임시 저장: 누락이 있어도 저장, 작성한 계정 본인만 본다. 저장: 누락·저장 불가 사유가 없을 때만, 확인 담당자 이름을 받아 팀 공유 결과로 저장
  // (2026-12-10 저장 권한 공지). 같은 이름이 있으면 덮어쓸지 묻는다: 임시 저장은 내 것 중에서, 결과는 팀 전체 결과 중에서
  async function save_draft(status: "temp" | "saved") {
    if (!saves) { show("로그인한 뒤 저장할 수 있습니다."); return; }
    const final = status === "saved";
    // 이름 기본값: "날짜 - 국가 - 제품" 영어로 (12/11 요청). 불러온 저장 결과를 다시 저장할 때는 그 이름
    const fallback = fit_title((final && editing?.title) || doc_title(doc, country!, lines));
    const typed = await dialog({ title: "문서 이름", text: final ? "저장한 결과는 혜윰 팀원 모두가 조회·불러오기·수정·삭제할 수 있습니다." : "임시 저장은 이 계정에서만 보이고 본인만 이어서 작업합니다.", input: fallback, ok: final ? "다음" : "임시 저장", cancel: true });
    if (typed === null || typed === false) return;
    const title = String(typed).trim() || fallback;
    // PR #48 리뷰: 200자 넘는 이름은 DB가 거절해 "인터넷 연결" 안내로 실패했다 → 저장 전에 알린다
    const title_len = Array.from(title).length;
    if (title_len > TITLE_MAX) { show(`문서 이름이 너무 깁니다 (${title_len}자). ${TITLE_MAX}자 이하로 줄여 주세요.`, 5000); return; }
    let checked_by = "";
    if (final) {
      const name = await dialog({ title: "확인 담당자", text: "서류 내용을 확인한 담당자 이름을 입력하세요.", input: profile?.name ?? "", ok: "저장", cancel: true });
      if (name === null || name === false) return;
      checked_by = String(name).trim();
      if (!checked_by) { show("확인 담당자 이름을 입력하세요."); return; }
    }
    // 덮어쓸 대상은 최신 목록에서 찾는다 (다른 팀원이 방금 저장·삭제한 결과까지)
    let mine: Draft[], team: SharedResult[];
    try { [mine, team] = await Promise.all([saves.list_drafts(), final ? saves.list_results() : Promise.resolve([])]); }
    catch (e) { show(save_error_text(e), 5000); return; }
    const draft: Draft = {
      id: crypto.randomUUID(), title, country: country!, owner, saved_at: new Date().toLocaleString("ko-KR"),
      status, ...(final ? { checked_by, snapshot: structuredClone(D) } : {}),
      doc: structuredClone(doc), product_codes: products.map((p) => p.code), option_ids: accessories.map((a) => a.option_id),
      item_names: Object.fromEntries([...products.map((p) => [p.code, p.name_ko]), ...accessories.map((a) => [a.option_id, accessory_label(a)])]),
    };
    const same_temp = mine.find((w) => w.title === title);
    // 같은 이름 임시 저장이 이 화면이 마지막으로 본 그대로인가 (다른 창에서 그 뒤에 임시 저장했으면 false)
    const temp_is_seen = !!same_temp && draft_seen?.id === same_temp.id && draft_seen.token === (same_temp.save_token ?? null);
    let kept_temp = false;
    try {
      if (!final) {
        if (same_temp && !(await dialog({ title: `"${title}" 임시 저장 문서가 이미 있습니다.`, text: `${temp_is_seen ? "" : `이 화면에서 불러온 뒤 다른 창에서 다시 임시 저장한 내용일 수 있습니다(${same_temp.saved_at}). `}덮어쓰시겠습니까?`, ok: "덮어쓰기", cancel: true }))) return;
        const token = crypto.randomUUID(), id = same_temp?.id ?? draft.id;
        // 덮어쓸 때는 확인 창에서 본 임시 저장 표시와 같을 때만 덮는다 (창을 연 사이 다른 창이 다시 저장한 최신 내용을 말없이 덮지 않게, #48 11ad282 이후 점검)
        try { await saves.save_draft({ ...draft, id, save_token: token }, same_temp ? { token: same_temp.save_token ?? null } : undefined); }
        catch (e) {
          if (!(e instanceof DraftChangedError)) throw e;
          show(`확인 창을 연 사이 다른 창에서 "${title}" 임시 저장을 다시 저장하거나 삭제해 덮어쓰지 않았습니다. 목록을 새로 불러왔으니 최신 내용을 확인한 뒤 다시 임시 저장하세요.`, 7000);
          void refresh_saves();
          return;
        }
        set_draft_seen({ id, token });
      } else {
        // 불러온 저장 결과를 그 사이 다른 팀원이 지웠으면, 알리고 새 문서로 저장할지 묻는다 (#48 415ee43 검토 3b: 말없이 새 ID로 되살아남)
        if (editing && !team.some((w) => w.id === editing.id)) {
          // 취소하면 불러온 결과(지워진 것)를 그대로 기억해 다시 저장할 때도 같은 확인을 받는다 (#48 75a6202 재검토 4: 취소 뒤 다시 저장하면 말없이 새로 생김)
          if (!(await dialog({ title: `불러온 저장 결과 "${editing.title}"를 그 사이 다른 팀원이 삭제했습니다.`, text: "삭제된 결과는 되살리지 않습니다. 지금 화면 내용을 새 저장 결과로 저장할까요? 새 결과는 혜윰 팀원 모두의 목록에 보입니다.", ok: "새 문서로 저장", cancel: true }))) { void refresh_saves(); return; }
        }
        const existing = team.find((w) => w.title === title);
        let base: { id: string; revision: number } | null = null;
        if (existing) {
          // 불러온 뒤 다른 팀원이 먼저 고쳤으면 그 사실을 함께 알린다
          const changed = editing?.id === existing.id && editing.revision !== existing.revision;
          const by = existing.updated_by_name || existing.created_by_name || "다른 팀원";
          const text = changed
            ? `불러온 뒤 ${by}님이 이 결과를 먼저 고쳤습니다(${existing.saved_at}). 덮어쓰면 그 내용 대신 지금 화면 내용이 모든 팀원에게 보입니다.`
            : `${existing.mine ? "" : `${existing.created_by_name || "다른 팀원"}님이 저장한 결과입니다. `}덮어쓰면 고친 내용이 모든 팀원에게 보입니다.`;
          if (!(await dialog({ title: `"${title}" 저장 결과가 이미 있습니다. 덮어쓰시겠습니까?`, text, ok: "덮어쓰기", cancel: true }))) return;
          base = { id: existing.id, revision: existing.revision };
        }
        const r = await saves.save_result(draft, base);
        set_editing({ id: r.id, revision: r.revision, title: r.title });
        // 같은 이름의 내 임시 저장은 결과로 옮겨졌으므로 지운다 (예전에는 같은 문서가 임시 저장 → 저장으로 바뀌었음). 실패해도 결과 저장은 끝난 것.
        // 단, 이 화면이 본 뒤 다른 창에서 다시 임시 저장했으면 그 최신 임시 저장은 남긴다 (#48 415ee43 검토 4)
        // 지우는 순간 DB 값이 이 화면이 본 표시와 같은지 다시 확인한다(덮어쓰기 확인 창을 연 사이 다른 창이 저장했을 수 있음, #48 75a6202 재검토 3)
        if (same_temp && temp_is_seen && draft_seen) {
          try { await saves.delete_draft(same_temp.id, draft_seen.token); set_draft_seen(null); }
          catch (e) { if (e instanceof DraftChangedError) kept_temp = true; }
        } else if (same_temp) kept_temp = true;
      }
    } catch (e) {
      show(e instanceof ResultConflictError ? "그 사이 다른 팀원이 이 결과를 고치거나 삭제했습니다. [이전 작업]에서 최신 내용을 확인한 뒤 다시 저장하세요." : save_error_text(e), 6000);
      void refresh_saves();
      return;
    }
    void refresh_saves();
    set_store((prev) => prev && { ...prev, log: [log_entry(final ? `저장: ${title} (확인: ${checked_by})` : `임시 저장: ${title}`), ...prev.log].slice(0, 60) });
    show(final
      ? `"${title}" 저장되었습니다. 혜윰 팀원 모두의 목록에 보입니다. (확인: ${checked_by})${kept_temp ? " 같은 이름의 임시 저장은 다른 창에서 더 새로 저장된 내용일 수 있어 남겨 두었습니다." : ""}`
      : `"${title}" 임시 저장되었습니다. (본인만 보임)`, kept_temp ? 7000 : undefined);
  }
  async function load_draft(w: Draft | SharedResult): Promise<boolean> {
    if (!(await dialog({ title: `"${w.title}" 문서를 불러오시겠습니까?`, text: "현재 작성 중인 내용이 불러온 문서 내용으로 대체됩니다.", ok: "불러오기", cancel: true }))) return false;
    // 문서에 수량이 있던 제품·부속물품 중 지금 수출 선택에 없는 것은 CI에서 빠지므로 알리고 저장을 막는다
    // (부속물품을 못 불러온 상태면 기존 "저장된 부속물품 조회 실패"가 막는다)
    const name = (id: string) => w.item_names?.[id] ?? id;
    const missing: RestoreMissing[] = [
      ...Object.entries(w.doc.items).filter(([code, e]) => (Number(e.ctn) > 0 || Number(e.pack) > 0) && !products.some((p) => p.code === code)).map(([id]) => ({ kind: "product" as const, id, name: name(id) })),
      ...(source?.accessories_available ? Object.entries(w.doc.accessories).filter(([id, e]) => Number(e.qty) > 0 && !accessories.some((a) => a.option_id === id)).map(([id]) => ({ kind: "accessory" as const, id, name: name(id) })) : []),
    ];
    set_store((prev) => prev && { ...prev, doc: { ...normalize_doc(structuredClone(w.doc)), dest_country: w.country, restore_missing: missing.length ? missing : null }, log: [log_entry(`문서 불러오기: ${w.title}`), ...prev.log].slice(0, 60) });
    // 팀 저장 결과를 불러왔으면 그 결과와 순번을 기억한다 (고쳐 저장할 때 그 결과를 덮어씀). 임시 저장을 불러오면 지운다
    set_editing("revision" in w ? { id: w.id, revision: w.revision, title: w.title } : null);
    set_draft_seen("revision" in w ? null : { id: w.id, token: w.save_token ?? null });
    set_works_open(false);
    // 저장본을 불러와 고치는 경우: 지금 제품 정보로 다시 계산한 값이 저장 당시와 다르면 알린다 (저장본 서류는 이전 작업에서 그대로 받을 수 있음)
    if (w.snapshot) {
      const now = form_data(normalize_doc(w.doc), w.country, product_lines(products, normalize_doc(w.doc)), accessory_lines(accessories, normalize_doc(w.doc)));
      const sig = (d: DocData) => JSON.stringify([d.ci.map((x) => [x.desc, x.qty, x.price, x.amt]), d.pl.map((x) => [x.box, x.pack, x.nw, x.gw])]);
      if (sig(now) !== sig(w.snapshot)) {
        const tot = (d: DocData) => money_total(d.ci.reduce((a, x) => a + x.amt, 0), d.currency);
        show(`제품 정보가 저장 당시와 달라 수량·금액을 다시 계산했습니다 (저장 당시 ${tot(w.snapshot)} → 현재 ${tot(now)}). 저장 당시 서류는 이전 작업에서 받으세요.`, 6000);
      }
    }
    if (missing.length) void dialog({ title: `불러온 문서의 품목 ${missing.length}건이 현재 수출 선택에 없습니다.`, text: `${missing.map((m) => `${m.kind === "product" ? "제품" : "부속물품"} ${m.name}`).join(", ")} — 제품 관리·부속물품 탭에서 다시 선택하거나, 이 서류에서 제외하세요. 처리 전까지 저장할 수 없습니다.`, ok: "확인", cancel: false });
    if (w.country !== country) router.push(`?country=${w.country}`, { scroll: false });
    return true;
  }
  async function delete_draft(w: Draft | SharedResult) {
    if (!saves) { show("로그인한 뒤 삭제할 수 있습니다."); return; }
    const shared = "revision" in w;
    // 팀 공유 결과는 공지의 확인 문구로 묻는다 (2026-12-10)
    const ok = shared
      ? await dialog({ title: DELETE_SHARED, text: `"${w.title}"${w.mine ? "" : ` · ${w.created_by_name || "다른 팀원"}님이 저장한 결과`}`, ok: "삭제", cancel: true })
      : await dialog({ title: `"${w.title}" 임시 저장 문서를 삭제하시겠습니까?`, ok: "삭제", cancel: true });
    if (!ok) return;
    try {
      // 목록에서 본 순번으로 지운다: 확인 창을 연 사이 다른 팀원이 고쳤으면 지우지 않고 최신 내용을 다시 보게 한다 (#48 415ee43 검토 3a)
      if (shared) await saves.delete_result(w.id, w.revision); else await saves.delete_draft(w.id, w.save_token ?? null);
    } catch (e) {
      show(e instanceof DraftChangedError ? "확인 창을 연 사이 다른 창에서 이 임시 저장을 다시 저장해 지우지 않았습니다. 목록을 새로 불러왔으니 최신 내용을 확인하세요."
        : e instanceof ResultConflictError ? "그 사이 다른 팀원이 이 결과를 고치거나 삭제했습니다. 목록을 새로 불러왔으니 최신 내용을 확인한 뒤 다시 삭제하세요." : save_error_text(e), 6000);
      void refresh_saves();
      return;
    }
    if (shared && editing?.id === w.id) set_editing(null);
    if (!shared && draft_seen?.id === w.id) set_draft_seen(null);
    void refresh_saves();
    set_store((prev) => prev && { ...prev, log: [log_entry(`${shared ? "저장 결과" : "임시 저장"} 삭제: ${w.title}`), ...prev.log].slice(0, 60) });
  }

  // [이전 작업] 한 줄: 임시 저장(본인)과 저장 결과(팀 공유)를 같은 표 줄로, 결과에는 저장한 사람·최근 수정한 사람을 붙인다 (12/14 26차: 카드 → 표)
  const work_row = (w: Draft | SharedResult) => {
    const shared = "revision" in w;
    const who = shared ? `저장 ${w.mine ? "나" : w.created_by_name || "-"}${w.revision > 1 && w.updated_by_name ? ` · 최근 수정 ${w.updated_by_name}` : ""}` : "이 계정만";
    return (
      <div key={w.id} className={s.wk_row} role="row">
        <span role="cell" className={s.wk_title}>
          <b>{w.title}</b>{shared && editing?.id === w.id && <span className={s.wk_now}>지금 불러옴</span>}
          <small>{country_name(w.country)}{w.doc.dest ? ` · ${w.doc.dest}` : ""} · {w.doc.buyer.company || "바이어 미입력"}{w.doc.inv_no ? ` · ${w.doc.inv_no}` : ""}</small>
          {w.snapshot && <small>저장 당시 수량 {w.snapshot.ci.reduce((a, x) => a + x.qty, 0).toLocaleString("en-US")} · 금액 {money_total(w.snapshot.ci.reduce((a, x) => a + x.amt, 0), w.snapshot.currency)}</small>}
        </span>
        <span role="cell"><span className={`${s.badge} ${shared ? s.badge_good : s.badge_warn}`}>{shared ? "저장" : "임시 저장"}</span></span>
        <span role="cell" className={s.wk_when}>{w.saved_at}<small>{who}{shared && w.checked_by ? ` · 확인 ${w.checked_by}` : ""}</small></span>
        <span role="cell" className={s.wk_acts}>
          <button type="button" className={s.wk_open} onClick={() => void load_draft(w)}>불러오기</button>
          {w.snapshot && (
            <>
              <button type="button" className={s.wk_link} aria-label={`${w.title} 저장 당시 엑셀 받기`} onClick={() => { const snap = w.snapshot!; void download_cipl_xlsx(snap, w.title).catch(() => show("엑셀 파일 생성에 실패했습니다.")); }}>엑셀</button>
              <button type="button" className={s.wk_link} aria-label={`${w.title} 저장 당시 PDF 저장`} onClick={() => { set_works_open(false); set_print_data(w.snapshot!); set_print_name(w.title); set_print_mode("BOTH"); }}>PDF</button>
            </>
          )}
          <button type="button" className={`${s.wk_link} ${s.wk_del}`} aria-label={`${w.title} ${shared ? "저장 결과" : "임시 저장"} 삭제`} onClick={() => void delete_draft(w)}>삭제</button>
        </span>
      </div>
    );
  };

  function apply_pi(a: PiApply) {
    if (a.fields.some(([path]) => path === "addr_raw")) split_seq.current++;   // 진행 중인 [주소 분리] 결과는 버린다
    const cur_from = doc_currency(store!.doc);
    update((d) => {
      // PI 통화로 CI 통화를 바꾸면 이전 통화로 넣은 단가(무상 0 제외)는 비운다 (통화 선택을 바꿀 때와 같음, 12/07 요청)
      if (a.currency && a.currency !== d.currency) {
        d.currency = a.currency;
        for (const e of [...Object.values(d.items), ...Object.values(d.accessories)]) if (e.price != null && e.price !== 0) e.price = null;
      }
      d.review_on = true;   // PI로 한 번 채운 뒤부터 빈 칸 빨간 표시·누락 목록을 보여 준다 (12/07 요청)
      a.fields.forEach(([path, v]) => {
        const city = path === "dest" || path === "pod";
        set_path(d, path, city ? dest_city(v, country!) : v);
        if (city) d.dest_country = country;
        // PI 주소는 한 줄로만 가져온다 (12/07). 예전 바이어의 주소 1·2·도시·우편번호가 새 주소와 섞여 나가지 않게 비운다. 서류에는 한 줄이 그대로 들어가고, 나누기는 [주소 분리]로 선택
        if (path === "addr_raw") Object.assign(d.buyer, { line1: "", line2: "", city: "", state: "", postal: "" });
      });
      a.items.forEach((it) => {
        const cur = d.items[it.code] ?? { ctn: 0, price: null };
        // PI 단가를 반영하지 못했으면 예전·기본 단가로 금액이 나가지 않게 담당자 확인 표시
        // 단가를 가져오지 않는 경우(수량만 반영·통화 유지·PI 단가 미정)는 지금 단가와 기존 "PI 단가 확인 필요" 표시를 그대로 둔다 (#39 7차 리뷰 ①)
        // 수량은 PI 개 수(EA)로, 박스 수는 개 수 ÷ 입수 (나누어떨어지지 않으면 덜 찬 박스 1개)
        d.items[it.code] = { ctn: it.ctn ?? cur.ctn, price: it.price ?? cur.price, pi_price_check: pi_price_check_after(it.price, it.price_unresolved, cur.pi_price_check) };
        const pack = it.pack ?? cur.pack;
        if (pack != null) d.items[it.code].pack = pack;
      });
    }, `PI 불러오기: ${a.file} · ${a.fields.length + a.items.length}개 항목${a.currency && a.currency !== cur_from ? ` · CI 통화 ${cur_from} → ${a.currency}` : ""}`);
    show(`PI에서 ${a.fields.length + a.items.length}개 항목을 반영했습니다.`);
  }

  async function export_xlsx() {
    try {
      const name = await download_cipl_xlsx(D, country ? doc_title(doc, country, lines) : "");
      set_store((prev) => prev && { ...prev, log: [log_entry(`엑셀 내보내기: ${name}`), ...prev.log].slice(0, 60) });
    } catch {
      void dialog({ title: "엑셀 파일 생성에 실패했습니다.", text: "네트워크 연결을 확인한 후 다시 시도하세요. 입력한 내용은 유지됩니다.", ok: "확인", cancel: false });
    }
  }

  const view = store.view;
  const tpl_view = !!tpl && tpl_on;   // 업로드 양식 탭을 보고 있음
  const consignee = D.consignee.map(([l, v]) => l + (v || "")).join("\n");
  const shipper_text = D.shipper.map(([l, v]) => l + (v || "")).join("\n");   // 수출자 표기 미리보기 (12/07 요청: 바이어 CONSIGNEE 표기처럼)

  return (
    <MarkMissing.Provider value={doc.review_on}>
    <div className={s.stack}>
      {stale && (
        <section className={s.alert_fail} role="alert">
          <b>다른 탭에서 이 CI/PL이 수정되었습니다.</b>
          <div className={s.row} style={{ marginTop: 6 }}>
            <span>현재 탭의 내용이 최신이 아니어서 자동 저장과 엑셀·PDF 저장이 중지되었습니다. 적용할 내용을 선택하세요.</span>
            <button type="button" className={`${s.btn} ${s.btn_small} ${s.btn_primary}`} onClick={() => { set_store(load_store(store_for ?? "local", { latest: true })); set_seen_country(null); set_stale(false); show("최신 내용을 불러왔습니다."); }}>최신 내용 불러오기</button>
            <button type="button" className={`${s.btn} ${s.btn_small}`} onClick={async () => {
              if (!(await dialog({ title: "현재 탭 내용으로 저장하시겠습니까?", text: "다른 탭에서 수정한 내용은 현재 탭 내용으로 대체됩니다.", ok: "현재 탭 내용으로 저장", cancel: true }))) return;
              save_store(store, store_for ?? "local"); set_stale(false);
            }}>현재 탭 내용으로 저장</button>
          </div>
        </section>
      )}
      {failed_box}
      {gap.length > 0 && (
        <section className={s.alert_fail} role="alert">
          <b>불러온 문서의 품목 {gap.length}건이 현재 수출 선택에 없습니다.</b>
          <ul>{gap.map((m) => <li key={m.kind + m.id}>{m.kind === "product" ? "제품" : "부속물품"} {m.name}</li>)}</ul>
          <div className={s.row} style={{ marginTop: 6 }}>
            <span>제품 관리·부속물품 탭에서 다시 선택하면 자동으로 해제됩니다.</span>
            <button type="button" className={`${s.btn} ${s.btn_small}`}
              onClick={() => update((d) => { d.restore_missing = null; }, `불러온 문서의 누락 품목 제외: ${gap.map((m) => m.name).join(", ")}`)}>이 서류에서 제외하고 계속</button>
          </div>
        </section>
      )}
      <PiImportPanel country={country} products={products} doc={doc} onApply={apply_pi}
        onMessage={(title, text) => void dialog({ title, text, ok: "확인", cancel: false })} />

      <section className={s.card}>
        <h2>해외 바이어 정보 (Consignee)</h2>
        {doc.buyer_from && (
          <div className={s.alert_fail} role="alert" style={{ marginBottom: 12 }}>
            <b>바이어 정보가 {country_name(doc.buyer_from)} 기준</b> — 지금 수출국: {country_name(country)}. 확인 전 엑셀·PDF 저장 불가
            <div className={s.row} style={{ marginTop: 6 }}>
              <button type="button" className={`${s.btn} ${s.btn_small}`}
                onClick={() => update((d) => { d.buyer_from = null; }, `바이어 확인: ${country_name(country)} 수출에 기존 바이어 유지`)}>이 바이어로 계속</button>
              <button type="button" className={`${s.btn} ${s.btn_small}`}
                onClick={() => update((d) => { d.buyer = blank_buyer(); d.addr_raw = ""; d.buyer_from = null; }, "바이어 정보 비움 (수출국 변경)")}>바이어 정보 비우기</button>
            </div>
          </div>
        )}
        {/* Company · Tax Code · Attn · E-mail · Tel 한 줄 (Tel 국가번호는 칸 앞에 고정). 칸 이름은 수출자 정보와 같은 영어 표기 (12/05 요청) */}
        <div className={s.grid5}>
          {buyer_input("company", "Company")}
          {buyer_input("tax_code", "Tax Code")}
          {buyer_input("contact", "Attn")}
          {buyer_input("email", "E-mail")}
          {buyer_input("phone", "Tel")}
        </div>
        <div className={s.grid3}>
          <div className={`${s.field} ${s.full} ${s.addr_split}`}>
            <label htmlFor="cipl_addr_raw">Address</label>
            <div className={s.row}>
              <input id="cipl_addr_raw" className={`${s.input} ${doc.review_on && bc.address ? s.missing : ""}`} style={{ flex: 1, minWidth: 220 }} defaultValue={doc.addr_raw} key={doc.addr_raw}
                onBlur={(e) => { if (e.target.value !== doc.addr_raw) update((d) => { d.addr_raw = e.target.value; }); }} />
              <button type="button" className={`${s.btn} ${s.btn_primary}`} onClick={() => void do_split()}>주소 분리</button>
            </div>
            {addr_mismatch && (
              <div className={s.alert_fail} role="alert" style={{ marginTop: 6 }}>
                <b>{country_name(addr_mismatch)} 주소</b>입니다. 지금 수출국은 {with_ira(country_name(country))} 주소를 나누지 않고, 확인 전 엑셀·PDF 저장 불가 (상단 [국가 선택]에서 {with_ro(country_name(addr_mismatch))} 바꾸거나 Address 확인)
              </div>
            )}
          </div>
          {/* 주소 1·2 · 도시 · 우편번호 한 줄. 도시·우편번호는 내용이 짧아 좁게 */}
          {/* 나눈 칸은 선택이라 비어 있어도 빨갛게 표시하지 않는다 (필수는 위 Address 한 줄, 12/07). 형식 오류는 표시 */}
          <MarkMissing.Provider value={false}>
            <div className={`${s.full} ${s.addr_grid}`}>
              {buyer_input("line1", "Address 1 (도로명·번지)")}
              {buyer_input("line2", "Address 2 (건물·층·호수)")}
              {buyer_input("city", "City")}
              {buyer_input("postal", "Postal Code")}
            </div>
          </MarkMissing.Provider>
        </div>
        <div className={s.field}>
          <span className={s.field_label}>CONSIGNEE 표기 (CI/PL)</span>
          <div className={s.addr_preview}>{doc.buyer.company || doc.buyer.line1 || doc.addr_raw.trim() ? consignee : <span className={s.muted}>바이어 정보 입력 시 자동 생성</span>}</div>
        </div>
      </section>

      <section className={s.card}>
        <h2>선적 정보 (Shipment)</h2>
        {/* 두 줄: 서류 번호·날짜·조건 / 운송·원산지. 드롭다운이 들어가는 앞 세 칸을 조금 넓게 */}
        <div className={s.grid6}>
          <TextField label="Invoice No." value={doc.inv_no} onCommit={set_field("inv_no", "Invoice No.")} />
          <DateField label="Invoice Date" value={doc.inv_date} onCommit={set_field("inv_date", "Invoice Date")} />
          <TextField label="Packing List No." value={doc.pl_no} onCommit={set_field("pl_no", "Packing List No.")} />
          <DateField label="Packing List Date" value={doc.pl_date} onCommit={set_field("pl_date", "Packing List Date")} />
          {/* Terms of delivery는 인코텀즈 코드만 고른다. 서류에는 코드 + 장소(FOB → Port of Loading)로 찍힌다 (12/07) */}
          <div className={s.field}>
            <label htmlFor="cipl_incoterms">Terms of delivery</label>
            <select id="cipl_incoterms" className={`${s.select} ${(doc.review_on && !doc.incoterms) || terms_check ? s.missing : ""}`} value={doc.incoterms}
              onChange={(e) => update((d) => { d.incoterms = e.target.value; }, "CI/PL 수정: Terms of delivery")}>
              <option value="">- 선택 -</option>
              {INCOTERM_CODES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            {terms_check && (
              <div className={s.sub_name_fail} role="alert">
                예전 값 {terms_check.old} ↔ 지금 {terms_check.now}. {terms_check.field} 칸에서 고르거나{" "}
                <button type="button" className={s.cal_link} onClick={() => update((d) => { d.legacy_terms = ""; }, `인도조건 예전 장소 무시 (${terms_check.old})`)}>예전 장소 무시</button>
              </div>
            )}
          </div>
          <TextField label="Notify Party" value={doc.notify} onCommit={set_field("notify", "Notify Party")} />
          {pick("pol", "Port of Loading", POL_OPTIONS.map((o) => o.value), "", false)}
          {pick("dest", "Final Destination", dest_options(country).dest, dest_default(doc, country), true)}
          {pick("pod", "Port of Discharge", dest_options(country).pod, pod_default(country), true)}
          <TextField label="Vessel / Flight" value={doc.vessel} onCommit={set_field("vessel", "Vessel / Flight")} />
          <DateField label="Sailing on or about" value={doc.sailing} onCommit={set_field("sailing", "Sailing on or about")} />
          {/* 원산지는 KOREA 고정 (12/07) */}
          <TextField label="Country of Origin" value={ORIGIN} onCommit={() => undefined} disabled />
        </div>
        {/* 결제조건 · 제조사 · 화인을 같은 폭으로 한 줄에 */}
        <div className={s.grid3}>
          <TextArea label="Method and term of payment" value={doc.payment} onCommit={set_field("payment", "결제조건")} />
          <TextArea label="Manufacturer (한 줄에 하나씩)" value={doc.manufacturer} onCommit={set_field("manufacturer", "Manufacturer")} />
          <TextArea label="Marks & Numbers" value={doc.marks} onCommit={set_field("marks", "Marks & Numbers")} />
        </div>
      </section>

      <details className={`${s.card} ${s.fold}`} open={store.fold.bank}
        onToggle={(e) => { const open = e.currentTarget.open; if (open !== store.fold.bank) set_store((p) => p && { ...p, fold: { ...p.fold, bank: open } }); }}>
        <summary>
          은행 정보 (Bank Account Info)
          <span className={s.spacer} />
          {/* 제목 줄 버튼: 카드 접기/펼치기는 막고, 접혀 있으면 펼친 뒤 관리 창을 연다 */}
          <button type="button" className={`${s.btn} ${s.btn_small}`} style={{ fontWeight: 500 }}
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); set_store((p) => p && { ...p, fold: { ...p.fold, bank: true } }); set_bank_manage(true); }}>계좌 관리</button>
        </summary>
        <BankFields bank={doc.bank} bank_id={doc.bank_id} accounts={banks}
          onPick={(a) => update((d) => { d.bank = bank_of(a); d.bank_id = a.id; }, `은행 계좌 선택: ${a.label}`)}
          onField={(k, label, v) => update((d) => { d.bank[k] = v; d.bank_id = "manual"; }, `CI/PL 수정: 은행 ${label}`)}
          onSaveAccounts={(list) => { const ok = save_banks(list); if (ok) set_banks(list); return ok; }}
          managing={bank_manage} onCloseManage={() => set_bank_manage(false)} />
      </details>

      <details className={`${s.card} ${s.fold}`} open={store.fold.shipper}
        onToggle={(e) => { const open = e.currentTarget.open; if (open !== store.fold.shipper) set_store((p) => p && { ...p, fold: { ...p.fold, shipper: open } }); }}>
        <summary>수출자 정보 (Shipper)</summary>
        <div className={`${s.shipper_grid} ${s.fold_body}`}>
          <TextField label="Company" value={doc.shipper.name} onCommit={set_field("shipper.name", "수출자 Company")} />
          <TextField label="Registration No" value={doc.shipper.reg} onCommit={set_field("shipper.reg", "수출자 Registration No")} />
          <TextField label="Attn" value={doc.shipper.attn} onCommit={set_field("shipper.attn", "수출자 Attn")} />
          <TextField label="Tel" value={doc.shipper.tel} onCommit={set_field("shipper.tel", "수출자 Tel")} />
          <TextField label="E-mail" value={doc.shipper.email} onCommit={set_field("shipper.email", "수출자 E-mail")} />
        </div>
        <TextArea label="Address" value={doc.shipper.addr} onCommit={set_field("shipper.addr", "수출자 Address")} />
        <div className={s.field}>
          <span className={s.field_label}>SHIPPER 표기 (CI/PL)</span>
          <div className={s.addr_preview}>{shipper_text}</div>
        </div>
      </details>

      <ProductTable lines={lines} update={update} currency={doc_currency(doc)} onCurrency={(c) => void change_currency(c)} pallet_on={doc.pallet.on} />
      <AccessoryCard lines={acc} doc={doc} available={source.accessories_available} update={update}
        ack={doc.no_accessories_ok} saved_count={saved_acc} onRetry={reload_source}
        onAck={(v) => update((d) => { d.no_accessories_ok = v; }, v ? "이 송장은 부속물품 없이 작성 확인" : "부속물품 없이 작성 확인 취소")} />

      <section className={s.card} aria-live="polite">
        {/* 처음 열면 빈 칸 표시·누락 목록 없이 둔다. PI를 반영하거나 [누락 확인]을 누르면 보인다 (12/07 요청) */}
        {!doc.review_on
          ? <div className={s.row}>
              <span className={s.muted}>
                PI를 불러오면 채워지지 않은 칸을 빨간색으로 표시하고 여기에 모아 보여 드립니다. PI 없이 작성했다면 [누락 확인]을 누르세요.
                {block_count > 0 && " 지금은 엑셀·PDF 저장이 막혀 있습니다."}
              </span>
              <div className={s.spacer} />
              <button type="button" className={`${s.btn} ${s.btn_small}`} onClick={() => update((d) => { d.review_on = true; }, "누락 확인")}>누락 확인</button>
            </div>
          : notes.length
          ? <div className={s.alert_fail}>
              <b>누락·불일치 {notes.length}건</b>{block_count > 0 && <span className={s.muted}> · 저장 막힘 {block_count}건은 해결 전 엑셀·PDF 저장 불가</span>}
              <ul>{notes.map((x, i) => <li key={i}>{x.text}{x.block && <> <span className={`${s.badge} ${s.badge_fail}`}>저장 막힘</span></>}</li>)}</ul>
            </div>
          : <div className={s.alert_good}>누락 항목 없음</div>}
      </section>

      <section className={s.card} id="preview">
        <div className={s.row}>
          <div className={s.tabs} role="tablist">
            {(["CI", "PL"] as const).map((v) => (
              <button key={v} type="button" role="tab" aria-selected={!tpl_on && view === v} className={`${s.tab} ${!tpl_on && view === v ? s.tab_on : ""}`}
                onClick={() => { set_tpl_on(false); set_store((p) => p && { ...p, view: v }); }}>{v === "CI" ? "Commercial Invoice" : "Packing List"}</button>
            ))}
            {tpl && (
              <button type="button" role="tab" aria-selected={tpl_on} className={`${s.tab} ${tpl_on ? s.tab_on : ""}`} title={tpl.file}
                onClick={() => set_tpl_on(true)}>업로드 양식 ({tpl.kind === "CIPL" ? "CI·PL" : tpl.kind})</button>
            )}
          </div>
          <div className={s.spacer} />
          <TemplateUploadButton onMessage={(title, text) => void dialog({ title, text, ok: "확인", cancel: false })}
            onPick={(t) => { set_tpl(t); set_tpl_on(true); }} />
          {/* 업로드 양식 탭을 보고 있으면 엑셀·PDF가 채운 양식으로 나간다 */}
          {tpl_view ? (
            <>
              <button type="button" className={`${s.btn} ${s.btn_small}`} disabled={blocked || !tpl_api?.ready}
                title={blocked ? "누락·불일치의 \"저장 막힘\" 항목을 해결한 후 저장할 수 있습니다." : tpl_api?.reason || undefined}
                onClick={() => void tpl_api?.download()}>엑셀 내보내기 (업로드 양식)</button>
              <button type="button" className={`${s.btn} ${s.btn_primary} ${s.btn_small}`} disabled={blocked || !tpl_api?.ready}
                title={blocked ? "누락·불일치의 \"저장 막힘\" 항목을 해결한 후 저장할 수 있습니다." : tpl_api?.reason || undefined}
                onClick={() => set_print_mode("TPL")}>PDF 저장</button>
            </>
          ) : (<>
          <button type="button" className={`${s.btn} ${s.btn_small}`} disabled={blocked}
            title={blocked ? "누락·불일치의 \"저장 막힘\" 항목을 해결한 후 저장할 수 있습니다." : undefined} onClick={() => void export_xlsx()}>엑셀 내보내기 (CI·PL 시트)</button>
          <div className={s.menu_wrap} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) set_pdf_menu(false); }}
            onKeyDown={(e) => { if (e.key === "Escape") set_pdf_menu(false); }}>
            <button type="button" className={`${s.btn} ${s.btn_primary} ${s.btn_small}`} disabled={blocked}
              title={blocked ? "누락·불일치의 \"저장 막힘\" 항목을 해결한 후 저장할 수 있습니다." : undefined}
              aria-haspopup="menu" aria-expanded={pdf_menu} onClick={() => set_pdf_menu((v) => !v)}>PDF 저장 ▾</button>
            {pdf_menu && !blocked && (
              <div className={s.menu} role="menu">
                <button type="button" role="menuitem" className={s.menu_item} onClick={() => { set_pdf_menu(false); set_print_mode(view); }}>개별 {view}</button>
                <button type="button" role="menuitem" className={s.menu_item} onClick={() => { set_pdf_menu(false); set_print_mode("BOTH"); }}>CI·PL 통합</button>
              </div>
            )}
          </div>
          </>)}
        </div>
        {/* CI·PL 탭으로 돌아가도 업로드 양식은 남겨 두고 숨기기만 한다 (탭으로 다시 볼 수 있음) */}
        {tpl && (
          <div hidden={!tpl_on}>
            <TemplatePreview key={tpl.id} d={D} origin={D.origin ?? doc.origin} tpl={tpl} printing={print_mode === "TPL"} onApi={set_tpl_api}
              onClose={() => { set_tpl(null); set_tpl_on(false); }}
              onKind={(k) => set_tpl((t) => t && { ...t, kind: k })}
              onMessage={(title, text) => void dialog({ title, text, ok: "확인", cancel: false })}
              onDone={(name) => set_store((prev) => prev && { ...prev, log: [log_entry(`다른 양식에 채우기: ${name}`), ...prev.log].slice(0, 60) })} />
          </div>
        )}
        {/* 원산지신고 문안을 넣었는지·왜 안 넣었는지 (화면에만). 업로드 양식에는 문안이 들어가지 않는다 */}
        {/* 12/14 26차(채채: 줄바꿈돼 눈에 안 들어오고 탭 줄에 붙음): 협정 이름·상태를 머리 줄로, 설명은 문장마다 한 줄 */}
        {fta && (() => {
          const name = fta.rule.fta, at = fta.note.indexOf(`${name}: `);
          const body = at >= 0 ? fta.note.slice(0, at) + fta.note.slice(at + name.length + 2) : fta.note;
          const lines_of = `${body}${tpl && tpl_on && fta.add ? " 업로드 양식에는 문안이 들어가지 않으니 양식에 직접 적으세요." : ""}`
            .split(/(?<=\.)\s+(?=[가-힣A-Z[])|\s+—\s+/).filter(Boolean);
          const state = fta.add ? "문안 넣음" : fta.can_on ? "확인 후 넣기" : "문안 안 넣음";
          return (
            <div className={`${s.fta_note} ${fta.check ? s.fta_check : ""}`} role="status">
              <div className={s.fta_head}>
                <b>{name} 원산지신고</b>
                <span className={`${s.fta_state} ${fta.add ? s.fta_state_on : ""}`}>{state}</span>
                {fta.can_on && (
                  <label className={s.fta_toggle}>
                    <input type="checkbox" checked={fta.add}
                      onChange={(e) => { const on = e.target.checked; const scope = fta_scope(lines, acc); update((d) => { d.fta_decl_for = on ? name : null; d.fta_decl_scope = on ? scope : null; }, `원산지신고 문안 ${on ? "넣기" : "빼기"} (${name})`); }} />
                    원산지신고 문안 넣기
                  </label>
                )}
              </div>
              <ul className={s.fta_lines}>{lines_of.map((x, i) => <li key={i}>{x}</li>)}</ul>
            </div>
          );
        })()}
        {!(tpl && tpl_on) && <div className={s.doc_wrap}>{view === "CI" ? <CiPreview d={D} /> : <PlPreview d={D} />}</div>}
      </section>

      {/* 인쇄할 서류만 body 바로 아래에 붙이고, 인쇄할 때 나머지는 display:none (빈 쪽이 생기지 않게) */}
      {print_mode && print_mode !== "TPL" && createPortal(
        <div className={s.print_target} aria-hidden="true">
          {print_mode !== "PL" && <CiPreview d={print_data ?? D} />}
          {/* PL은 가로 A4 (12/11 요청). CI·PL 통합이면 CI 쪽은 세로, PL 쪽만 가로 (CSS 이름 붙인 페이지 pl_land)
              PR #48 검토(12/11): 통합에서 빈 쪽 구분 칸(page_break) + 페이지 이름 바뀜으로 쪽이 두 번 넘어가 빈 쪽이 생겼다 → PL 감싸개 하나에서 한 번만 넘긴다 */}
          {print_mode !== "CI" && <div className={`${s.pl_land} ${print_mode === "BOTH" ? s.page_break : ""}`}><PlPreview d={print_data ?? D} /></div>}
        </div>,
        document.body,
      )}

      <div className={s.row}>
        {(() => {
          const works_button = <button type="button" className={`${s.btn} ${s.works_btn}`} onClick={() => { set_works_open(true); void refresh_saves(); }}>이전 작업 ({drafts.length + results.length})</button>;
          return tool_slot ? createPortal(works_button, tool_slot) : works_button;
        })()}
        {editing && <span className={s.muted}>불러온 저장 결과: {editing.title}</span>}
        <div className={s.spacer} />
        <button type="button" className={s.btn} disabled={!saves} title={saves ? "이 계정에서만 보입니다" : "로그인한 뒤 저장할 수 있습니다."}
          onClick={() => void save_draft("temp")}>임시 저장</button>
        <button type="button" className={`${s.btn} ${s.btn_primary}`} disabled={!saves || blocked || save_issues > 0}
          title={!saves ? "로그인한 뒤 저장할 수 있습니다." : blocked || save_issues > 0 ? "누락·불일치 항목을 해결한 후 저장할 수 있습니다." : "혜윰 팀원 모두가 조회·불러오기할 수 있게 저장합니다"}
          onClick={() => void save_draft("saved")}>저장</button>
      </div>

      {/* 확인 창(불러오기·삭제)이 이 창 위에 떠야 해서 <dialog> 대신 겹 화면으로 (확인 창은 z-index 50) */}
      {works_open && <div className={s.wk_overlay} onMouseDown={(e) => { if (e.target === e.currentTarget) set_works_open(false); }}
        onKeyDown={(e) => { if (e.key === "Escape" && !ask) set_works_open(false); }}>
      <div className={s.wk_dialog} role="dialog" aria-modal="true" aria-labelledby="cipl_works_title">
        <div className={s.wk_head}>
          <h2 id="cipl_works_title">이전 작업</h2>
          <button type="button" className={s.wk_close} autoFocus onClick={() => set_works_open(false)}>닫기</button>
        </div>
        <div className={s.wk_body}>
          {!saves && <p className={s.wk_empty}>로그인한 뒤 본인의 임시 저장과 팀이 저장한 결과를 볼 수 있습니다.</p>}
          {saves_error && <p className={s.muted} role="alert">{saves_error}</p>}
          {saves && (() => {
            const f = works_filter, q = f.q.trim().toLowerCase();
            const all: (Draft | SharedResult)[] = [...drafts, ...results];
            const countries = [...new Set(all.map((w) => w.country))];
            let list = all.filter((w) => (!f.kind || (f.kind === "saved") === ("revision" in w)) && (!f.country || w.country === f.country)
              && (!q || [w.title, w.doc.buyer.company, w.doc.inv_no, w.doc.dest].some((x) => String(x ?? "").toLowerCase().includes(q))));
            if (f.sort === "old") list = [...list].reverse();
            if (f.sort === "name") list = [...list].sort((a, b) => a.title.localeCompare(b.title, "ko"));
            const filtered = !!(f.q || f.kind || f.country || f.sort !== "new");
            return (
              <div className={s.wk_box}>
                <div className={s.wk_filters}>
                  <label className={s.wk_search}>
                    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M11 11l3.5 3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
                    <input type="search" value={f.q} placeholder="제목·바이어·Invoice 검색" aria-label="이전 작업 검색" onChange={(e) => set_works_filter({ ...f, q: e.target.value })} />
                  </label>
                  <select value={f.kind} aria-label="구분으로 찾기" onChange={(e) => set_works_filter({ ...f, kind: e.target.value as WorksFilter["kind"] })}>
                    <option value="">전체 구분</option><option value="temp">임시 저장</option><option value="saved">저장</option>
                  </select>
                  <select value={f.country} aria-label="국가로 찾기" onChange={(e) => set_works_filter({ ...f, country: e.target.value })}>
                    <option value="">전체 국가</option>
                    {countries.map((c) => <option key={c} value={c}>{country_name(c)}</option>)}
                  </select>
                  <select value={f.sort} aria-label="정렬" onChange={(e) => set_works_filter({ ...f, sort: e.target.value as WorksFilter["sort"] })}>
                    <option value="new">최근 저장 순</option><option value="old">오래된 순</option><option value="name">제목 순</option>
                  </select>
                </div>
                <p className={s.wk_meta}>작업 <b>{list.length}</b>건 · 임시 저장은 이 계정만, 저장은 혜윰 팀원 모두 조회·수정{filtered && <> · <button type="button" onClick={() => set_works_filter(EMPTY_WORKS_FILTER)}>필터 초기화</button></>}</p>
                {list.length ? (
                  <div className={s.wk_table} role="table" aria-label="이전 작업 목록">
                    <div className={`${s.wk_row} ${s.wk_th}`} role="row"><span role="columnheader">문서</span><span role="columnheader">구분</span><span role="columnheader">저장일</span><span role="columnheader">작업</span></div>
                    {list.map(work_row)}
                  </div>
                ) : <p className={s.wk_empty}>{all.length ? "조건에 맞는 작업 없음" : "저장한 작업 없음"}</p>}
              </div>
            );
          })()}
        </div>
      </div>
      </div>}

      {ask && (
        <Modal title={ask.title} onClose={() => close_ask(ask.input !== undefined ? null : false)}>
          {ask.text && <p className={s.muted}>{ask.text}</p>}
          {ask.input !== undefined && (
            <input key={ask.title} className={s.input} autoFocus defaultValue={ask.input} aria-label={ask.title}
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
    </MarkMissing.Provider>
  );
}
