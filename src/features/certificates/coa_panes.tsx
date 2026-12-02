"use client";

// 원본·번역본 비교 칸. 왼쪽: 원본 미리보기(PDF·이미지는 파일 그대로, 문서 파일은 읽어 낸 글자). 오른쪽: 번역본 편집.
// 원본·번역본은 같은 높이의 칸 안에서 각각 스크롤한다. 확대·축소(PDF 포함)와 크게 보기를 지원하며 원본은 수정하지 않는다.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { blocks_from_text, cell_key, check_against_source, issue_help, summarize_checks, token_kind_label, verify_blocks, type DocBlock, type PairIssue, type SourceItem, type VerifyIssue } from "./coa_document";
import { is_image_mime } from "./coa_files";
import styles from "./coa.module.css";

const zoom_steps = [0.6, 0.75, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2];

function useZoom() {
  const [index, set_index] = useState(3);
  return {
    zoom: zoom_steps[index],
    out: () => set_index((value) => Math.max(0, value - 1)),
    in: () => set_index((value) => Math.min(zoom_steps.length - 1, value + 1)),
    reset: () => set_index(3),
  };
}

// 칸 크게 보기: 화면 위에 칸 하나를 크게 띄우고(뒤는 어둡게), 문서는 가운데에 두고 칸 안에서 스크롤한다. Esc·바깥 누르기로 닫는다.
function Pane({ title, extra, tools, bar, children }: { title: ReactNode; extra?: ReactNode; tools?: ReactNode; bar?: ReactNode; children: ReactNode }) {
  const [expanded, set_expanded] = useState(false);
  useEffect(() => {
    if (!expanded) return;
    const on_key = (event: KeyboardEvent) => {
      if (event.key === "Escape") set_expanded(false);
    };
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    window.addEventListener("keydown", on_key);
    return () => {
      root.style.overflow = before;
      window.removeEventListener("keydown", on_key);
    };
  }, [expanded]);
  return (
    <>
      {expanded && <div className={styles.pane_backdrop} onClick={() => set_expanded(false)} aria-hidden="true" />}
      <section className={styles.pane} data-expanded={expanded || undefined} role={expanded ? "dialog" : undefined} aria-modal={expanded || undefined}>
        <div className={styles.pane_head}>
          <div className={styles.pane_title}>{title}</div>
          <div className={styles.pane_tools}>
            {extra}
            {tools}
            <button
              type="button"
              className={styles.expand_button}
              title={expanded ? "작게 보기 (Esc)" : "크게 보기"}
              aria-label={expanded ? "작게 보기" : "크게 보기"}
              aria-pressed={expanded}
              onClick={() => set_expanded((value) => !value)}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {expanded ? <path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" /> : <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />}
              </svg>
            </button>
          </div>
        </div>
        {bar && <div className={styles.pane_bar}>{bar}</div>}
        <div className={styles.pane_body}>{children}</div>
      </section>
    </>
  );
}

function ZoomTools({ zoom }: { zoom: ReturnType<typeof useZoom> }) {
  return (
    <span className={styles.zoom_group}>
      <button type="button" className={styles.zoom_button} onClick={zoom.out} aria-label="축소" title="축소">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5M8 11h6" />
        </svg>
      </button>
      <button type="button" className={styles.zoom_value} onClick={zoom.reset} title="100%로">
        {Math.round(zoom.zoom * 100)}%
      </button>
      <button type="button" className={styles.zoom_button} onClick={zoom.in} aria-label="확대" title="확대">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5M8 11h6M11 8v6" />
        </svg>
      </button>
    </span>
  );
}

/** 읽기 전용 문서 보기 (원본 글자, 번역 미리보기 공용) */
export function DocView({ blocks, side }: { blocks: DocBlock[]; side: "source" | "target" }) {
  const text = (block: { source: string; target: string }) => (side === "source" ? block.source : block.target);
  return (
    <>
      {blocks.map((block) => {
        if (block.kind === "table") {
          const columns = Math.max(1, ...block.rows.map((row) => row.cells.length));
          return (
            <table key={block.id} className={styles.doc_table}>
              <tbody>
                {block.rows.map((row, r) => (
                  <tr key={r}>
                    {Array.from({ length: columns }, (_, c) => {
                      const Cell = row.header ? "th" : "td";
                      return <Cell key={c}>{row.cells[c] ? text(row.cells[c]) : ""}</Cell>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          );
        }
        const value = text(block);
        if (block.kind === "title") return <p key={block.id} className={styles.doc_title}>{value}</p>;
        if (block.kind === "heading") return <p key={block.id} className={styles.doc_heading}>{value}</p>;
        if (block.kind === "bullet") return <p key={block.id} className={styles.doc_bullet}>• {value}</p>;
        if (block.kind === "signature") return <p key={block.id} className={styles.doc_signature}>{value}</p>;
        return <p key={block.id} className={styles.doc_para}>{value}</p>;
      })}
    </>
  );
}

// 원본을 담는 칸(pane_body)의 보이는 폭·높이를 잰다
function useBoxSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, set_size] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const box = ref.current?.parentElement;
    if (!box) return;
    const measure = () => set_size({ width: box.clientWidth, height: box.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    measure();
    return () => observer.disconnect();
  }, []);
  return { ref, ...size };
}

const page_ratio = 1.415; // A4 세로/가로 (어림값)
const page_gap = 12;
const max_sheet = 832; // 폭 맞춤 최대 폭 (글자 원본 .doc 최대 폭 52rem과 같게)

// PDF 미리보기: 칸 폭에 맞춰(번역본과 나란히 읽기) 쪽수만큼 높이를 잡고, 칸 안에서 스크롤한다. 확대하면 커진다.
function PdfFrame({ url, pages, title, zoom }: { url: string; pages: number; title: string; zoom: number }) {
  const { ref, width, height: box_height } = useBoxSize<HTMLDivElement>();
  const count = Math.max(1, Math.min(pages, 40));
  const fit_width = Math.min(width, max_sheet);
  const frame_width = Math.round(Math.max(fit_width, 200) * zoom);
  const height = width && box_height ? Math.round(count * ((frame_width - page_gap * 2) * page_ratio + page_gap) + page_gap) : undefined;
  return (
    <div ref={ref} className={styles.pdf_wrap}>
      {/* 칸 크기를 잰 뒤에 띄워야 미리보기가 처음부터 맞는 배율로 열린다 */}
      {height ? (
        <iframe
          className={styles.pane_frame}
          style={{ width: `${frame_width}px`, height: `${height}px` }}
          src={`${url}#toolbar=0&navpanes=0&view=FitH`}
          title={`원본 미리보기: ${title}`}
        />
      ) : null}
    </div>
  );
}

// 이미지 원본: PDF와 같이 칸 폭에 맞추고, 확대하면 커지고 스크롤한다.
function FitImage({ url, title, zoom }: { url: string; title: string; zoom: number }) {
  const { ref, width } = useBoxSize<HTMLDivElement>();
  const pad = 24;
  return (
    <div ref={ref} className={styles.image_wrap}>
      {/* eslint-disable-next-line @next/next/no-img-element -- 사용자가 올린 원본 파일(blob)을 그대로 보여 준다 */}
      <img
        src={url}
        alt={`원본 성적서: ${title}`}
        style={width ? { width: `${Math.round(Math.min(width - pad, max_sheet) * zoom)}px`, height: "auto" } : undefined}
      />
    </div>
  );
}

export function OriginalPane({
  file,
  pages,
  mime,
  source_text,
  title,
  actions,
}: {
  file: Blob | null;
  pages?: number | null;
  mime: string;
  source_text: string | null;
  title: string;
  actions?: ReactNode;
}) {
  const zoom = useZoom();
  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  // 미리보기 주소 해제는 잠깐 미룬다. 개발 모드처럼 효과가 정리 후 곧바로 다시 실행되면 해제를 취소해,
  // 칸 크기를 잰 뒤 늦게 열리는 PDF 미리보기가 이미 해제된 주소를 받지 않게 한다.
  const revoke_timers = useRef(new Map<string, number>());
  useEffect(() => {
    if (!url) return;
    const timers = revoke_timers.current;
    window.clearTimeout(timers.get(url));
    timers.delete(url);
    return () => {
      timers.set(url, window.setTimeout(() => {
        URL.revokeObjectURL(url);
        timers.delete(url);
      }, 1000));
    };
  }, [url]);
  const blocks = useMemo(() => (source_text ? blocks_from_text(source_text) : []), [source_text]);
  const is_pdf = mime === "application/pdf";
  const is_image = is_image_mime(mime);
  const has_file_view = is_pdf || is_image;
  // PDF·이미지는 원본 파일 그대로, 그 밖(Word·Excel·TXT)은 읽어 낸 글자로 보여 준다 (보기 방식 선택 칸 없음)
  const showing = has_file_view ? "file" : "text";

  return (
    <Pane
      title={
        <>
          <span className={styles.pane_icon} aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
              <path d="M14 3v5h5" />
              <path d="M9 13h6M9 17h4" />
            </svg>
          </span>
          <span title={title}>원본</span>
        </>
      }
      tools={<ZoomTools zoom={zoom} />}
    >
      {!file ? (
        <div className={styles.empty_pane}>원본이 없습니다.</div>
      ) : showing === "file" && is_pdf && url ? (
        <PdfFrame url={url} pages={pages ?? 1} title={title} zoom={zoom.zoom} />
      ) : showing === "file" && is_image && url ? (
        <FitImage url={url} title={title} zoom={zoom.zoom} />
      ) : blocks.length ? (
        <div className={styles.doc} style={{ ["--zoom" as string]: zoom.zoom }}>
          <DocView blocks={blocks} side="source" />
        </div>
      ) : (
        <div className={styles.empty_pane}>
          <p>이 파일은 화면에서 바로 볼 수 없고, 아직 글자를 읽지 못했습니다.</p>
          {actions}
        </div>
      )}
    </Pane>
  );
}

const shown_issues = (issues: VerifyIssue[] | undefined) => (issues ?? []).filter((issue) => issue.kind !== "empty");

// 대조 경고: 누르면 원문·번역문, 어디가 다른지, 왜 문제인지, 어떻게 고치는지를 보여 주고 '이 경고 무시'를 고를 수 있다
function IssueNotes({ issues, source, target, on_ignore }: { issues: VerifyIssue[]; source: string; target: string; on_ignore: (key: string) => void }) {
  const [open, set_open] = useState<string | null>(null);
  return (
    <div className={styles.issue_list}>
      {issues.map((issue) => {
        if (issue.kind === "empty") return null;
        const help = issue_help[issue.kind];
        const is_open = open === issue.key;
        return (
          <div key={issue.key} className={styles.issue_wrap}>
            <button type="button" className={styles.issue_text} aria-expanded={is_open} onClick={() => set_open(is_open ? null : issue.key)} title="눌러서 자세히 보기">
              {issue.message} <span className={styles.issue_more}>{is_open ? "닫기" : "자세히"}</span>
            </button>
            {is_open && (
              <div className={styles.issue_detail} role="dialog" aria-label={help.title}>
                <strong>{help.title}</strong>
                <dl>
                  <dt>원문</dt>
                  <dd>{source || "-"}</dd>
                  <dt>번역문</dt>
                  <dd>{target || "-"}</dd>
                  {issue.missing && issue.missing.length > 0 && (
                    <>
                      <dt>원문에만 있음</dt>
                      <dd className={styles.issue_values}>{issue.missing.join(", ")}</dd>
                    </>
                  )}
                  {issue.extra && issue.extra.length > 0 && (
                    <>
                      <dt>번역문에만 있음</dt>
                      <dd className={styles.issue_values}>{issue.extra.join(", ")}</dd>
                    </>
                  )}
                </dl>
                <p><b>왜 문제인가요?</b> {help.why}</p>
                <p><b>이렇게 고치세요.</b> {help.fix} 확인해 보니 문제가 없다면 [이 경고 무시]를 누르세요.</p>
                <div className={styles.issue_actions}>
                  <button type="button" className={`${styles.button} ${styles.small}`} onClick={() => set_open(null)}>닫기</button>
                  <button
                    type="button"
                    className={`${styles.button_primary} ${styles.small}`}
                    onClick={() => {
                      set_open(null);
                      on_ignore(issue.key);
                    }}
                  >
                    이 경고 무시
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function EditText({ value, on_change, label }: { value: string; on_change: (value: string) => void; label: string }) {
  return <textarea className={styles.edit_text} rows={1} value={value} aria-label={label} onChange={(event) => on_change(event.target.value)} spellCheck={false} />;
}

// 업로드한 원문 기준 대조 결과 한 줄 + 자세히
// 빨강: 값·단위·날짜가 다르거나 시험명–결과 짝이 바뀜 / 주황: 시험명–결과 짝을 자동으로 판정할 수 없어 직접 확인 필요 / 초록: 모두 확인됨
function SourceCheckLine({ source_text, blocks, missing_pages, unconfirmed_pages, strict_columns, on_retranslate }: { source_text: string | null; blocks: DocBlock[]; missing_pages?: number[]; unconfirmed_pages?: number[]; strict_columns?: boolean; on_retranslate?: () => void }) {
  const [open, set_open] = useState(false);
  const check = useMemo(() => check_against_source(source_text, blocks, Boolean(missing_pages?.length), strict_columns), [source_text, blocks, missing_pages, strict_columns]);
  // 값마다 어느 줄(시험 항목)에서 나왔는지 함께 보여 준다. 많으면 앞의 8개만
  const list = (items: SourceItem[]) => (
    <ul className={styles.source_items}>
      {items.slice(0, 8).map((item, index) => (
        <li key={index}>
          <em>{token_kind_label[item.kind]}</em> <strong>{item.value}</strong> <span title={item.line}>— {item.line || "-"}</span>
        </li>
      ))}
      {items.length > 8 && <li>… 외 {items.length - 8}개</li>}
    </ul>
  );
  const pair_list = (items: PairIssue[]) => (
    <ul className={styles.source_items}>
      {items.slice(0, 8).map((item, index) => (
        <li key={index} title={`원문: ${item.source}\n번역: ${item.target}`}>
          <span>원문</span> <strong>{item.source}</strong> <span>→ 번역</span> <strong>{item.target}</strong>
        </li>
      ))}
      {items.length > 8 && <li>… 외 {items.length - 8}개</li>}
    </ul>
  );
  // 원본 일부 쪽의 결과표가 그림이라 글자로 읽지 못했으면: 그 쪽은 자동 대조에서 빠진다 → 원본 PDF로 다시 번역할 수 있게
  const partial = missing_pages?.length ? (
    <span className={styles.check_warn}>
      원본 {missing_pages.join(", ")}쪽 확인 필요 — 결과표가 그림이라 글자로 읽지 못했을 수 있어, 그 쪽 값은 자동 대조에서 빠집니다.
      {unconfirmed_pages?.length ? ` 검수 완료 때 이 쪽을 원본 PDF와 대조했다고 확인하기 전까지 Word·PDF에 경고가 남습니다.` : ""}
    </span>
  ) : null;
  // 원본이 PDF·이미지면 언제든 원본 파일을 AI가 직접 읽어 다시 번역할 수 있다 (그림 속 결과표·LOT가 빠졌을 때)
  const retranslate = on_retranslate ? (
    <button type="button" className={`${styles.button} ${styles.small}`} onClick={on_retranslate} title="읽어 낸 글자 대신 원본 파일을 AI가 직접 읽어 다시 번역합니다 (그림으로 된 결과표·LOT가 빠졌을 때)">
      원본 PDF로 다시 번역
    </button>
  ) : null;
  if (!check.available) {
    return (
      <>
        <span className={styles.check_warn}>원문 글자가 없어(스캔본) 업로드 원문 기준 자동 대조를 할 수 없습니다. 원본 파일과 직접 대조해 주세요.</span>
        {retranslate}
      </>
    );
  }
  const red = check.count + check.ai_source.length;
  const amber = check.pair_unverified.length;
  if (!red && !amber) {
    return (
      <>
        <span className={styles.check_ok}>업로드 원문 기준 수치·날짜·단위·기호·판정·LOT, 칸 위치, 시험명–결과 짝 일치</span>
        {partial}
        {retranslate}
      </>
    );
  }
  return (
    <span className={styles.source_check}>
      <button type="button" className={styles.issue_text} data-tone={red ? undefined : "amber"} aria-expanded={open} onClick={() => set_open((value) => !value)}>
        {red ? `업로드 원문과 다른 곳 ${check.count + (check.count ? 0 : check.ai_source.length)}개` : ""}
        {red && amber ? " · " : ""}
        {amber ? `시험명–결과 짝 직접 확인 필요 ${amber}개` : ""} <span className={styles.issue_more}>{open ? "닫기" : "자세히"}</span>
      </button>
      {partial}
      {retranslate}
      {open && (
        <span className={styles.source_detail}>
          {check.column_mismatch.length > 0 && (
            <span>
              <b>값이 원문과 다른 칸에 있음</b> (예: 결과가 기준 칸으로 옮겨 감) {pair_list(check.column_mismatch)}
            </span>
          )}
          {check.pair_mismatch.length > 0 && (
            <span>
              <b>시험명과 결과의 짝이 원문과 다름</b> (같은 결과가 다른 시험명에 붙음) {pair_list(check.pair_mismatch)}
            </span>
          )}
          {check.missing.length > 0 && (
            <span>
              <b>원문 값이 번역본의 같은 자리에 없음</b> (값·단위가 바뀌었거나, 다른 항목과 자리가 바뀌었거나, 빠짐) {list(check.missing)}
            </span>
          )}
          {check.extra.length > 0 && (
            <span>
              <b>번역본에서 원문과 자리가 맞지 않는 값</b> {list(check.extra)}
            </span>
          )}
          {check.ai_source.length > 0 && (
            <span>
              <b>AI가 읽은 원문이 업로드 원문과 다름</b> {list(check.ai_source)}
            </span>
          )}
          {amber > 0 && (
            <span className={styles.source_amber}>
              <b>직접 확인 필요</b> — 시험명이 번역돼 같은 시험인지 자동으로 판정할 수 없는 줄입니다. 원본과 비교해 시험명과 결과가 맞게 짝지어졌는지 확인해 주세요. {pair_list(check.pair_unverified)}
            </span>
          )}
          {red > 0 && <span>원본을 보고 각 시험 항목의 결과·단위·날짜를 원문과 같은 시험명 옆에 똑같이 고쳐 주세요. 시험 항목이 빠졌다면 해당 줄을 추가해야 합니다.</span>}
        </span>
      )}
    </span>
  );
}

export function TranslationPane({
  blocks,
  source_text,
  missing_pages,
  unconfirmed_pages,
  strict_columns,
  on_retranslate,
  on_change,
  header,
  bar,
  empty,
}: {
  blocks: DocBlock[];
  /** 업로드한 원본에서 읽어 낸 글자 (원문 기준 대조에 쓴다) */
  source_text: string | null;
  missing_pages?: number[];
  /** 원본의 확인 필요 쪽 중 담당자가 아직 대조 확인하지 않은 쪽 */
  unconfirmed_pages?: number[];
  /** 원문 칸 구조가 확실한 원본(CSV·엑셀·Word)인지 — 칸 수가 달라도 같은 칸끼리 비교 */
  strict_columns?: boolean;
  /** [원본 PDF로 다시 번역] (원본이 PDF·이미지일 때) */
  on_retranslate?: () => void;
  on_change: (blocks: DocBlock[]) => void;
  header: ReactNode;
  /** 머리줄 아래 작업 줄 (사용 국가 · 임시 저장 · 검수 완료 · 내보내기) */
  bar?: ReactNode;
  empty: ReactNode;
}) {
  const zoom = useZoom();
  const [show_source, set_show_source] = useState(true);
  const checks = useMemo(() => verify_blocks(blocks), [blocks]);
  const summary = summarize_checks(checks);

  const set_text = (id: string, value: string) => on_change(blocks.map((block) => (block.id === id && block.kind !== "table" ? { ...block, target: value } : block)));
  // '이 경고 무시': 그 칸(문단)에 경고 키를 기록한다. 같은 불일치일 때만 숨고, 내용이 바뀌어 다른 불일치가 생기면 다시 보인다
  const ignore_text = (id: string, key: string) =>
    on_change(blocks.map((block) => (block.id === id && block.kind !== "table" ? { ...block, ignored: [...(block.ignored ?? []), key] } : block)));
  const ignore_cell = (id: string, r: number, c: number, key: string) =>
    on_change(
      blocks.map((block) =>
        block.id === id && block.kind === "table"
          ? { ...block, rows: block.rows.map((row, ri) => (ri === r ? { ...row, cells: row.cells.map((cell, ci) => (ci === c ? { ...cell, ignored: [...(cell.ignored ?? []), key] } : cell)) } : row)) }
          : block,
      ),
    );
  const set_cell = (id: string, r: number, c: number, value: string) =>
    on_change(
      blocks.map((block) =>
        block.id === id && block.kind === "table"
          ? { ...block, rows: block.rows.map((row, ri) => (ri === r ? { ...row, cells: row.cells.map((cell, ci) => (ci === c ? { ...cell, target: value } : cell)) } : row)) }
          : block,
      ),
    );

  return (
    <Pane
      title={header}
      bar={bar}
      extra={
        blocks.length ? (
          <label className={styles.check_label} title="번역문 위에 원문을 작게 보여 줍니다">
            <input type="checkbox" checked={show_source} onChange={(event) => set_show_source(event.target.checked)} />
            원문 함께
          </label>
        ) : null
      }
      tools={<ZoomTools zoom={zoom} />}
    >
      {!blocks.length ? (
        <div className={styles.empty_pane}>{empty}</div>
      ) : (
        <>
          <div className={styles.notice_bar} style={{ borderRadius: 0, position: "sticky", top: 0, zIndex: 2 }}>
            <span className={styles.check_bar}>
              {summary.mismatch ? <span className={styles.check_bad}>칸별 대조 필요 {summary.mismatch}건</span> : null}
              {summary.empty > 0 && <span className={styles.check_warn}>미번역 {summary.empty}건</span>}
              {summary.unclear > 0 && <span className={styles.check_warn}>원문 확인 필요 {summary.unclear}건</span>}
              <SourceCheckLine source_text={source_text} blocks={blocks} missing_pages={missing_pages} unconfirmed_pages={unconfirmed_pages} strict_columns={strict_columns} on_retranslate={on_retranslate} />
            </span>
            <span>숫자·단위·날짜·부등호·LOT나 시험명–결과 짝이 원문과 다르면 빨갛게, 자동으로 판정할 수 없으면 주황으로 표시됩니다. 경고를 누르면 자세한 내용이 나옵니다.</span>
          </div>
          <div className={styles.doc} style={{ ["--zoom" as string]: zoom.zoom }}>
            {blocks.map((block) => {
              if (block.kind === "table") {
                const columns = Math.max(1, ...block.rows.map((row) => row.cells.length));
                return (
                  <table key={block.id} className={`${styles.doc_table} ${styles.edit_table}`}>
                    <tbody>
                      {block.rows.map((row, r) => (
                        <tr key={r}>
                          {Array.from({ length: columns }, (_, c) => {
                            const cell = row.cells[c];
                            const Cell = row.header ? "th" : "td";
                            if (!cell) return <Cell key={c} />;
                            const issues = shown_issues(checks.get(cell_key(block.id, r, c)));
                            return (
                              <Cell key={c} data-issue={issues.length ? "" : undefined}>
                                {show_source && cell.source && <div className={styles.source_hint}>{cell.source}</div>}
                                <EditText value={cell.target} on_change={(value) => set_cell(block.id, r, c, value)} label={`표 ${r + 1}행 ${c + 1}열 번역`} />
                                {issues.length > 0 && <IssueNotes issues={issues} source={cell.source} target={cell.target} on_ignore={(key) => ignore_cell(block.id, r, c, key)} />}
                              </Cell>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                );
              }
              const issues = block.kind === "signature" ? [] : shown_issues(checks.get(block.id));
              const kind_class = block.kind === "title" ? styles.edit_title : block.kind === "heading" ? styles.edit_heading : "";
              return (
                <div key={block.id} className={`${styles.edit_block} ${kind_class}`} data-issue={issues.length ? "" : undefined}>
                  {show_source && block.source && <div className={styles.source_hint}>{block.kind === "bullet" ? `• ${block.source}` : block.source}</div>}
                  {block.kind === "signature" ? (
                    <p className={styles.doc_signature}>{block.target}</p>
                  ) : (
                    <EditText value={block.target} on_change={(value) => set_text(block.id, value)} label="번역문" />
                  )}
                  {issues.length > 0 && <IssueNotes issues={issues} source={block.source} target={block.target} on_ignore={(key) => ignore_text(block.id, key)} />}
                </div>
              );
            })}
          </div>
        </>
      )}
    </Pane>
  );
}
