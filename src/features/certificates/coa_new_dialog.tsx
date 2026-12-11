"use client";

// 신규 CoA 등록: 필수는 제품 선택과 원본 파일 두 가지. 성적서 이름은 선택(비우면 파일 이름).
// 발행기관·LOT·시험일 같은 수동 입력은 받지 않는다 (CoA 양식이 제각각이라 입력을 최소화).
// 등록하면 원본을 보관함(팀 DB, 연결 설정이 없으면 이 브라우저)에 저장하고 제품과 연결한 뒤, 작업 화면에 바로 연다.
import { useEffect, useRef, useState } from "react";
import { find_lot } from "./coa_document";
import { CoaDialog } from "./coa_dialog";
import { base_name, check_file, format_bytes, mime_for, original_accept } from "./coa_files";
import { detect_language } from "./coa_languages";
import { list_originals, new_id, save_original, type CoaOriginal, read_rules_version } from "./coa_storage";
import styles from "./coa.module.css";

type Product = { code: string; name_ko: string; export_selected?: boolean };

async function sha256(blob: Blob) {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function NewCoaDialog({
  author,
  initial_file = null,
  on_close,
  on_created,
}: {
  author: string;
  /** 초기 화면에서 끌어다 놓거나 고른 파일 (창이 열릴 때 미리 넣어 둔다) */
  initial_file?: File | null;
  on_close: () => void;
  on_created: (original: CoaOriginal) => void;
}) {
  const [products, set_products] = useState<Product[] | null>(null);
  const [product_error, set_product_error] = useState("");
  const [product_code, set_product_code] = useState("");
  const [file, set_file] = useState<File | null>(null);
  const [file_error, set_file_error] = useState("");
  const [title, set_title] = useState("");
  const [dragging, set_dragging] = useState(false);
  const [progress, set_progress] = useState("");
  const [error, set_error] = useState("");

  // 제품 관리 탭의 제품 목록 (읽기만, /api/products)
  useEffect(() => {
    let active = true;
    fetch("/api/products", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((list: unknown) => {
        if (!active) return;
        const rows = Array.isArray(list) ? (list as Product[]).filter((item) => item && typeof item.code === "string" && typeof item.name_ko === "string") : [];
        set_products(rows);
        if (rows.length === 1) set_product_code(rows[0].code);
      })
      .catch(() => {
        if (active) set_product_error("제품 목록을 불러오지 못했습니다. 제품 관리 탭의 제품 정보를 읽을 수 없어 등록할 수 없습니다.");
      });
    return () => {
      active = false;
    };
  }, []);

  // 초기 화면에서 받은 파일을 미리 넣는다 (형식·크기 검사 포함)
  useEffect(() => {
    if (initial_file) pick(initial_file);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 창이 열릴 때 한 번만
  }, []);

  // 파일을 빠르게 두 번 고르면 먼저 고른 파일의 검사가 늦게 끝나 그 파일로 바뀌지 않게, 마지막으로 고른 파일만 반영한다
  const pick_seq = useRef(0);
  async function pick(next: File | null) {
    const seq = ++pick_seq.current;
    set_file(null);
    set_file_error("");
    if (!next) return;
    const head = new Uint8Array(await next.slice(0, 16).arrayBuffer());
    if (seq !== pick_seq.current) return;
    const problem = check_file(next.name, next.size, head);
    if (problem) set_file_error(problem);
    else set_file(next);
  }

  async function submit() {
    const product = products?.find((item) => item.code === product_code);
    if (!product || !file || progress) return;
    set_error("");
    try {
      set_progress("같은 파일이 이미 등록됐는지 확인하는 중…");
      const hash = await sha256(file);
      const existing = (await list_originals()).find((original) => original.file_hash === hash);
      if (existing) {
        set_error(`같은 파일이 이미 보관함에 있습니다: "${existing.title}" (${existing.product_name}). 보관함에서 열어 주세요.`);
        set_progress("");
        return;
      }

      set_progress("원본 글자 읽는 중…");
      const form = new FormData();
      form.append("file", file);
      const response = await fetch("/certificates/api/extract", { method: "POST", body: form });
      const read = (await response.json().catch(() => ({}))) as { status?: CoaOriginal["read_status"]; method?: CoaOriginal["read_method"]; text?: string | null; note?: string; pages?: number; missing_pages?: number[]; error?: string };
      if (!response.ok) throw new Error(read.error ?? "원본을 읽지 못했습니다.");

      // 등록할 때는 외부 AI로 보내지 않는다. 스캔본·사진은 작업 화면의 [AI 번역](담당자 확인 후)이 원본 파일을 직접 읽어 번역한다
      const read_status = read.status ?? "failed";
      const read_method = read.method ?? null;
      const text = read.text ?? null;
      const note = read.note ?? "";
      const mime = mime_for(file.name)!;
      const source_lang = text ? detect_language(text) : "unknown";
      const lang_by: CoaOriginal["lang_by"] = "rule";

      set_progress("보관함에 저장하는 중…");
      const now = new Date().toISOString();
      const original: CoaOriginal = {
        id: new_id(),
        product_code: product.code,
        product_name: product.name_ko,
        title: title.trim() || base_name(file.name),
        file_name: file.name,
        mime,
        size: file.size,
        pages: typeof read.pages === "number" ? read.pages : null,
        missing_pages: Array.isArray(read.missing_pages) && read.missing_pages.length ? read.missing_pages : undefined,
        read_version: read_rules_version,
        file,
        file_hash: hash,
        source_lang,
        lang_by,
        read_status,
        read_method,
        read_note: note,
        source_text: text,
        lot: find_lot(text),
        pinned: false,
        created_at: now,
        created_by: author,
        updated_at: now,
      };
      // 저장된 기록으로 연다 (팀 보관함은 DB가 정한 시각·파일 ID가 들어 있다)
      on_created(await save_original(original));
    } catch (failure) {
      set_error(failure instanceof Error ? failure.message : "등록하지 못했습니다. 다시 시도해 주세요.");
      set_progress("");
    }
  }

  const ready = Boolean(product_code && file && !file_error && !progress);

  return (
    <CoaDialog
      title="신규 CoA 등록"
      on_close={() => {
        if (!progress) on_close();
      }}
      footer={
        <>
          <button type="button" className={styles.button} onClick={on_close} disabled={Boolean(progress)}>취소</button>
          <button type="button" className={styles.button_primary} onClick={submit} disabled={!ready}>원본 등록</button>
        </>
      }
    >
      <div className={styles.form_field}>
        <label htmlFor="coa_product">
          제품 선택 <span className={styles.required}>*</span>
        </label>
        {product_error ? (
          <p className={styles.alert}>{product_error}</p>
        ) : products === null ? (
          <p className={styles.hint}>제품 목록 불러오는 중…</p>
        ) : products.length === 0 ? (
          <p className={styles.alert}>제품 관리 탭에 등록된 제품이 없습니다. 제품을 먼저 등록해 주세요.</p>
        ) : (
          <select id="coa_product" className={styles.select} value={product_code} onChange={(event) => set_product_code(event.target.value)}>
            <option value="" disabled>제품 선택</option>
            {products.map((product) => (
              <option key={product.code} value={product.code}>{product.name_ko}</option>
            ))}
          </select>
        )}
      </div>

      <div className={styles.form_field}>
        <span className={styles.form_label} id="coa_file_label">
          원본 CoA 파일 <span className={styles.required}>*</span>
        </span>
        <label
          className={styles.dropzone}
          data-over={dragging || undefined}
          data-picked={file ? "" : undefined}
          onDragOver={(event) => {
            event.preventDefault();
            set_dragging(true);
          }}
          onDragLeave={() => set_dragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            set_dragging(false);
            pick(event.dataTransfer.files?.[0] ?? null);
          }}
        >
          <input id="coa_file" type="file" className={styles.sr_only} accept={original_accept} aria-labelledby="coa_file_label" onChange={(event) => pick(event.target.files?.[0] ?? null)} />
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
            <path d="M14 3v5h5" />
            {file ? <path d="M9 12h6M9 15.5h6M9 19h4" /> : <path d="M12 17v-6M9.5 13.5 12 11l2.5 2.5" />}
          </svg>
          {file ? (
            <>
              <span className={styles.picked_text}>
                <strong title={file.name}>{file.name}</strong>
                <span>
                  {format_bytes(file.size)} · <span className={styles.picked_change}>변경</span>
                </span>
              </span>
            </>
          ) : (
            <>
              <strong>파일 끌어다 놓기 또는 눌러서 선택</strong>
              <span>PDF, Word, Excel, 이미지(PNG·JPG) · 최대 20MB</span>
            </>
          )}
        </label>
        {file_error && <p className={styles.alert}>{file_error}</p>}
      </div>

      <div className={styles.form_field}>
        <label htmlFor="coa_title">
          성적서 이름 <span className={styles.optional}>(선택)</span>
        </label>
        <input id="coa_title" className={styles.input} maxLength={200} value={title} placeholder={file ? base_name(file.name) : "예: 컵떡볶이 베트남 CoA"} onChange={(event) => set_title(event.target.value)} />
        <p className={styles.hint}>보관함에 표시되는 이름 · 비워 두면 파일 이름으로 저장</p>
      </div>

      {progress && (
        <p className={styles.progress} role="status">
          <span className={styles.spinner} aria-hidden="true" />
          {progress}
        </p>
      )}
      {error && <p className={styles.alert} role="alert">{error}</p>}
    </CoaDialog>
  );
}
