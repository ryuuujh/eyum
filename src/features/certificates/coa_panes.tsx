"use client";

// 원본·번역본 비교 칸. 왼쪽: 원본 미리보기(PDF·이미지는 파일 그대로, 문서 파일은 읽어 낸 글자). 오른쪽: 번역본 편집.
// 원본·번역본은 같은 높이의 칸 안에서 각각 스크롤한다. 확대·축소(PDF 포함)와 크게 보기를 지원하며 원본은 수정하지 않는다.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { blocks_from_text, cell_key, check_against_source, fold_fixes, issue_help, join_adjacent_fixes, locate, split_unread, summarize_checks, verify_blocks, type DocBlock, type PairIssue, type SourceItem, type VerifyIssue } from "./coa_document";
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

// 대조 경고: 칸에는 '원문과 다름 [자세히]'(또는 '원문 확인 필요 표시가 있습니다') 한 줄만 보이고,
// [자세히]를 누르면 원문·번역문·고칠 곳(번역의 글자 → 원문대로)을 보여 주고 '이 경고 무시'를 고를 수 있다.
// 한 칸에 다른 곳이 여러 종류(숫자·단위 등)여도 '원문과 다름' 한 줄로 묶는다
/** 고칠 곳 목록에서 끝의 괄호 설명만 다른 같은 내용('sauceeeee → sauce (같은 글자 반복)'과 'sauceeeee → sauce')은 앞의 것 하나만 남긴다 */
/** 같은 고침인지 볼 때: 끝의 설명 괄호와 문장부호·띄어쓰기는 보지 않는다 ('3 → 2'와 '3. → 2.'는 같은 고침) */
const fix_key = (fix: string) => fix.replace(/\s*\([^()]*\)$/, "").replace(/[^\p{L}\p{N}→]/gu, "").toLowerCase();

function unique_fixes(fixes: string[]) {
  const seen = new Set<string>();
  return fixes.filter((fix) => {
    const base = fix_key(fix);
    if (seen.has(base)) return false;
    seen.add(base);
    return true;
  });
}

function IssueNotes({
  issues,
  source,
  target,
  base_target,
  on_ignore,
  on_restore,
}: {
  issues: VerifyIssue[];
  source: string;
  target: string;
  /** 비교 기준 글: AI 처음 번역, 없으면 예전 번역본을 열 때의 글 (보여 주고 되돌릴 때 씀) */
  base_target?: string;
  on_ignore: (keys: string[]) => void;
  on_restore?: () => void;
}) {
  const [open, set_open] = useState<string | null>(null);
  // 자세히 창은 화면 기준(fixed)으로 띄워 번역본 칸·창 오른쪽 끝에서 잘리지 않게 한다.
  // 버튼 아래(자리가 없으면 위)에, 화면 좌우 끝을 넘지 않게 놓고, 창을 스크롤하거나 크기를 바꾸면 닫는다
  const [anchor, set_anchor] = useState<DOMRect | null>(null);
  const [place, set_place] = useState<{ left: number; top: number } | null>(null);
  const detail_ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const box = detail_ref.current;
    if (!open || !anchor || !box) return set_place(null);
    const gap = 12;
    // 화면 너비·높이는 브라우저 스크롤 막대를 뺀 크기(clientWidth)로 잰다 — innerWidth는 스크롤 막대를 포함해 창 오른쪽 끝이 막대 밑으로 들어간다
    const view_width = document.documentElement.clientWidth;
    const view_height = document.documentElement.clientHeight;
    const width = box.offsetWidth;
    const height = box.offsetHeight;
    const left = Math.max(gap, Math.min(anchor.left, view_width - width - gap));
    const below = anchor.bottom + 4;
    const top = below + height <= view_height - gap ? below : Math.max(gap, anchor.top - height - 4);
    set_place({ left, top });
  }, [open, anchor]);
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event.target instanceof Node && detail_ref.current?.contains(event.target)) return;
      set_open(null);
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);
  const value_issues = issues.filter((issue) => issue.kind !== "empty" && issue.kind !== "unclear" && issue.kind !== "pair_check" && issue.kind !== "edited");
  const edited_issues = issues.filter((issue) => issue.kind === "edited");
  // 같은 칸에 '원문과 다름'과 '처음 번역과 다름'이 함께 있으면(대개 같은 수정 하나) '원문과 다름' 한 줄로 합치고,
  // 자세히 안에 처음 번역과 [처음 번역으로]를 같이 보여 준다. [이 경고 무시]는 둘 다 숨긴다
  const merged = value_issues.length > 0 && edited_issues.length > 0;
  // 기준이 AI 처음 번역인지, 예전 번역본을 열 때의 글인지에 따라 이름을 바꾼다
  const from_saved = edited_issues[0]?.base === "saved";
  const base_name = from_saved ? "저장된 번역" : "처음 번역";
  // AI가 원문을 읽지 못해 [원문 확인 필요]를 적은 칸은 그 자리의 값도 빠지므로 '원문과 다름'이 같이 뜬다.
  // 둘 다 있으면 '원문 확인 필요' 한 줄로 합치고, 자세히에 채울 값(고칠 곳)을 함께 보여 준다
  const unclear_issues = issues.filter((issue) => issue.kind === "unclear");
  const with_unclear = unclear_issues.length > 0 && value_issues.length > 0;
  const groups = [
    ...(value_issues.length
      ? [
          {
            id: "diff",
            // 위 대조 줄 'AI가 못 읽은 곳 N'과 같은 이름으로 보인다
            label: with_unclear ? "AI가 못 읽은 곳" : "원문과 다름",
            title: with_unclear ? issue_help.unclear.title : "원문과 다름",
            keys: [...(with_unclear ? unclear_issues : []), ...value_issues, ...(merged ? edited_issues : [])].map((issue) => issue.key),
            // 같은 오타를 값 조각과 낱말로 두 번 세지 않게 (fold_fixes)
            // 원문에서 붙어 있는 값(471 + mg)은 한 고침으로 묶어 보인다
            fixes: join_adjacent_fixes(merged ? fold_fixes(value_issues.flatMap((issue) => issue.fixes ?? []), edited_issues) : unique_fixes(value_issues.flatMap((issue) => issue.fixes ?? [])), source, target),
            manual: false,
            edited: false,
            with_ai: merged,
            unclear: with_unclear,
          },
        ]
      : []),
    ...(with_unclear ? [] : unclear_issues).map((issue) => ({ id: issue.key, label: "AI가 못 읽은 곳", title: issue_help.unclear.title, keys: [issue.key], fixes: [] as string[], manual: false, edited: false, with_ai: false, unclear: true })),
    // 한 칸에 여러 시험의 판정이 있는데 어느 판정이 어느 시험의 것인지 자동으로 정할 수 없을 때 (예: '살모넬라, 리스테리아: 각각 음성, 양성')
    // 또는 부정어(No·not)가 어느 판정까지 닿는지 가릴 수 없을 때 (예: 'No growth on the control plate and Salmonella was detected')
    ...issues.filter((issue) => issue.kind === "pair_check").map((issue) => ({ id: issue.key, label: issue.key.startsWith("name_check:") ? "시험명 직접 확인" : issue.key.startsWith("neg_check:") ? "부정 범위 직접 확인" : "판정 짝 직접 확인", title: issue.key.startsWith("name_check:") ? "시험명 직접 확인" : issue.key.startsWith("neg_check:") ? "부정 범위 직접 확인" : issue_help.pair_check.title, keys: [issue.key], fixes: [] as string[], manual: true, edited: false, with_ai: false, unclear: false })),
    // AI가 처음 번역한 낱말을 담당자가 바꾼 칸 (riz → rizk 같은 실수를 바로 보이게)
    ...(merged ? [] : edited_issues).map((issue) => ({ id: issue.key, label: `${base_name}과 다름`, title: `${base_name}과 다름`, keys: [issue.key], fixes: issue.fixes ?? [], manual: false, edited: true, with_ai: true, unclear: false })),
  ];
  return (
    <div className={styles.issue_list}>
      {groups.map((group) => {
        const is_open = open === group.id;
        return (
          <div key={group.id} className={styles.issue_wrap}>
            <button
              type="button"
              className={styles.issue_text}
              aria-expanded={is_open}
              onClick={(event) => {
                set_anchor(event.currentTarget.getBoundingClientRect());
                set_open(is_open ? null : group.id);
              }}
              title="눌러서 자세히 보기"
            >
              {group.label} <span className={styles.issue_more}>{is_open ? "닫기" : "자세히"}</span>
            </button>
            {is_open && (
              <div
                ref={detail_ref}
                className={styles.issue_detail}
                role="dialog"
                aria-label={group.title}
                style={place ? { left: place.left, top: place.top } : { left: 0, top: 0, visibility: "hidden" }}
              >
                <strong>{group.title}</strong>
                <dl>
                  <dt>원문</dt>
                  <dd>{source || "-"}</dd>
                  {group.with_ai && (
                    <>
                      <dt>{base_name}</dt>
                      <dd>{base_target || "-"}</dd>
                    </>
                  )}
                  <dt>{group.with_ai ? "지금 번역" : "번역문"}</dt>
                  <dd>{target || "-"}</dd>
                  {group.fixes.length > 0 && (
                    <>
                      <dt>고칠 곳</dt>
                      <dd className={styles.issue_values}>{group.fixes.join(", ")}</dd>
                    </>
                  )}
                </dl>
                {group.edited ? (
                  <p>
                    <b>{from_saved ? "번역본을 열 때의 낱말이 바뀌었습니다." : "AI가 처음 번역한 낱말이 바뀌었습니다."}</b> 실수로 바뀌었다면 [{base_name}으로]를, 일부러 고쳤다면 [이 변경 맞음]을 누르세요.
                  </p>
                ) : group.unclear ? (
                  <p>
                    <b>AI가 원문의 이 부분을 읽지 못해 [원문 확인 필요]로 남겼습니다.</b> 원본 파일을 보고 맞는 값을 적어 넣으세요{group.fixes.length ? " (채울 값은 '고칠 곳')" : ""}. 확인해 보니 문제가 없다면 [이 경고 무시]를 누르세요.
                  </p>
                ) : group.manual && group.id.startsWith("name_check:") ? (
                  <p><b>원문은 시험명(예: Detection of Salmonella)인데 번역은 ‘검출되었다·a été détectée·was detected’처럼 결과를 단정합니다.</b> 시험명이면 시험명으로 옮기세요(살모넬라 검출 시험·Détection de Salmonella). 원문이 실제로 결과를 말한다면 [이 경고 무시]를 누르세요.</p>
                ) : group.manual && group.id.startsWith("neg_check:") ? (
                  <p><b>검출·불검출이 원문과 같은지 직접 확인하세요.</b> 원문의 부정어(No·not 등)가 앞 구절에만 해당하는지 뒤의 판정까지 해당하는지 자동으로 가릴 수 없습니다. 맞다면 [이 경고 무시]를 누르세요.</p>
                ) : group.manual ? (
                  <p><b>시험마다 원문과 같은 판정(음성·양성 등)이 붙었는지 직접 확인하세요.</b> 한 칸에 여러 시험의 판정이 있어 어느 판정이 어느 시험의 것인지 자동으로 가릴 수 없습니다. 맞다면 [이 경고 무시]를 누르세요.</p>
                ) : (
                  <p><b>원문과 같게 고치세요.</b> 확인해 보니 문제가 없다면 [이 경고 무시]를 누르세요.</p>
                )}
                <div className={styles.issue_actions}>
                  <button type="button" className={`${styles.button} ${styles.small}`} onClick={() => set_open(null)}>닫기</button>
                  {group.with_ai && on_restore && base_target !== undefined && (
                    <button
                      type="button"
                      className={`${styles.button} ${styles.small}`}
                      onClick={() => {
                        set_open(null);
                        on_restore();
                      }}
                    >
                      {base_name}으로
                    </button>
                  )}
                  <button
                    type="button"
                    className={`${styles.button_primary} ${styles.small}`}
                    onClick={() => {
                      set_open(null);
                      on_ignore(group.keys);
                    }}
                  >
                    {group.edited ? "이 변경 맞음" : "이 경고 무시"}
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

/** 번역본의 그 칸으로 스크롤하고 잠깐 강조한다 (크게 보기 창이 열려 있으면 보이는 쪽) */
function jump_to(key: string) {
  const found = [...document.querySelectorAll<HTMLElement>(`[data-loc="${CSS.escape(key)}"]`)].filter((element) => element.offsetParent !== null);
  const element = found.at(-1);
  if (!element) return;
  element.scrollIntoView({ behavior: "smooth", block: "center" });
  element.querySelector<HTMLTextAreaElement>("textarea")?.focus({ preventScroll: true });
  element.setAttribute("data-flash", "");
  window.setTimeout(() => element.removeAttribute("data-flash"), 1800);
}

type FixItem = { text: string; line: string; at: string | null; /** 같은 칸에서 함께 적은 바뀐 낱말 수 */ extra?: number; /** 처음(저장된) 번역에서 바뀐 낱말 고침이 들어 있음 */ words?: boolean };

const short_text = (value: string, size = 24) => {
  const text = value.replace(/\s+/g, " ").trim();
  return text.length > size ? `${text.slice(0, size - 1)}…` : text;
};

/** 어디인지: 그 칸이 속한 표 줄의 첫 원문 칸(항목 이름), 문단이면 '항목:' 앞부분 (원본 언어 그대로) */
function place_of(blocks: DocBlock[], at: string | null, line: string) {
  if (at) {
    const [id, row] = at.split(":");
    const block = blocks.find((item) => item.id === id);
    if (block?.kind === "table" && row !== undefined) {
      const name = block.rows[Number(row)]?.cells.find((cell) => cell.source.trim())?.source;
      if (name) return short_text(name, 18);
    }
    if (block && block.kind !== "table" && block.kind !== "signature") return short_text(block.source.split(/[:：]/)[0], 18);
  }
  const first = line.split(" | ")[0];
  return short_text(first.split(/[:：]/)[0], 18);
}


// 업로드한 원문 기준 대조 결과 한 줄 + 자세히
// 빨강: 값·단위·날짜가 다르거나 시험명–결과 짝이 바뀜 / 주황: 시험명–결과 짝을 자동으로 판정할 수 없어 직접 확인 필요 / 초록: 모두 확인됨
function SourceCheckLine({
  source_text,
  blocks,
  checks,
  missing_pages,
  unconfirmed_pages,
  strict_columns,
  other_issues = 0,
}: {
  source_text: string | null;
  blocks: DocBlock[];
  /** 칸별 경고 (같은 칸의 '처음 번역과 다름' 낱말을 고칠 곳에 함께 보이려고) */
  checks: Map<string, VerifyIssue[]>;
  missing_pages?: number[];
  unconfirmed_pages?: number[];
  strict_columns?: boolean;
  /** 같은 줄의 다른 빨강·주황 표시 수 (처음 번역과 다름 등) */
  other_issues?: number;
}) {
  const [open, set_open] = useState(false);
  const check = useMemo(() => check_against_source(source_text, blocks, Boolean(missing_pages?.length), strict_columns), [source_text, blocks, missing_pages, strict_columns]);
  // 고칠 곳: '번역의 글자 → 원문대로 고친 글자'. 같은 자리(표 행·문단 줄)에서 바뀐 값만 짝짓는다 (coa_document의 source_fixes)
  // AI가 못 읽은 칸([원문 확인 필요])의 빠진 값은 'AI가 못 읽은 곳'에서 채울 값으로 보여 주고, '원본 파일과 다른 값'에서는 뺀다
  const split = useMemo(() => split_unread(check, blocks), [check, blocks]);
  // 같은 칸에 처음 번역(또는 저장된 번역)에서 바뀐 낱말(예: prokduit → produit)도 있으면, 칸의 '원문과 다름 [자세히]'처럼
  // 그 칸의 고칠 곳 줄에 함께 적고 위 수에도 센다 (칸에는 2곳인데 위에는 1이라 헷갈리지 않게)
  // 한 글자 오타를 값 조각 여럿으로 잡았으면 칸과 같이 낱말 고침 하나로 합친다 (fold_fixes). 한 칸 = 한 줄, 수는 그 줄의 고침 수
  const fix_items: FixItem[] = useMemo(() => {
    const done = new Set<string>();
    return split.fixes.flatMap((item) => {
      if (item.at === null) return [item];
      const at = item.at;
      if (done.has(at)) return [];
      done.add(at);
      const edited = (checks.get(at) ?? []).filter((issue) => issue.kind === "edited");
      const words = new Set(edited.flatMap((issue) => issue.fixes ?? []));
      const values = split.fixes.filter((fix) => fix.at === at).map((fix) => fix.text);
      const folded = join_adjacent_fixes(fold_fixes(values, edited), item.line);
      return [{ ...item, text: folded.join(", "), extra: folded.length - values.length, words: folded.some((fix) => words.has(fix)) }];
    });
  }, [split, checks]);
  const word_count = fix_items.reduce((sum, item) => sum + (item.extra ?? 0), 0);
  // 낱말 고침이 더해졌으면 '값'이 아니므로 이름을 '원문과 다른 곳'으로
  const words_added = fix_items.some((item) => item.words);
  const go = (at: string | null) =>
    at ? (
      <button type="button" className={styles.jump_link} onClick={() => jump_to(at)}>
        바로 가기
      </button>
    ) : null;
  // 한 줄 = [어디] [무엇을 어떻게 고칠지] [바로 가기]. 줄 전체 내용은 마우스를 올리면 보인다
  type Row = { where: string; what: string; full: string; at: string | null };
  const rows = (items: Row[], unit = "곳") => (
    <ul className={styles.fix_rows}>
      {items.slice(0, 10).map((item, index) => (
        <li key={index}>
          <span className={styles.fix_where} title={item.full}>{item.where || "-"}</span>
          <strong className={styles.fix_what} title={item.full}>{item.what}</strong>
          <span className={styles.fix_go}>{go(item.at)}</span>
        </li>
      ))}
      {items.length > 10 && <li className={styles.fix_more}>… 외 {items.length - 10}{unit}</li>}
    </ul>
  );
  const fix_rows = (items: FixItem[]) => rows(items.map((item) => ({ where: place_of(blocks, item.at, item.line), what: item.text, full: item.line, at: item.at })));
  const value_rows = (items: SourceItem[], side: "source" | "target") =>
    rows(
      items.map((item) => {
        const at = item.at ?? locate(blocks, item.value, side, item.line) ?? locate(blocks, "", side, item.line);
        return { where: place_of(blocks, at, item.line), what: item.value, full: item.line, at };
      }),
      "개",
    );
  const pair_rows = (items: PairIssue[]) =>
    rows(
      items.map((item) => {
        // 같은 내용의 줄이 여럿이면 글자로 찾을 때 첫 줄로 가므로, 대조에서 정한 실제 줄(at)을 먼저 쓴다
        const at = item.at ?? locate(blocks, "", "target", item.target);
        return { where: place_of(blocks, at, item.source), what: item.target, full: `원문: ${item.source}\n번역: ${item.target}`, at };
      }),
      "개",
    );
  // 원본 일부 쪽의 결과표가 그림이라 글자로 읽지 못했으면: 그 쪽은 자동 대조에서 빠진다. 짧게 쓰고 자세한 뜻은 마우스를 올리면 보인다
  // ([AI 번역]은 이런 원본이면 자동으로 원본 파일을 AI에게 보낸다 — 별도 '원본 PDF로 다시 번역' 버튼은 겹쳐서 뺐다)
  const partial = missing_pages?.length ? (
    <span
      className={styles.check_warn}
      title={`원본 ${missing_pages.join(", ")}쪽은 결과표가 그림이라 글자로 읽지 못했을 수 있어, 그 쪽 값은 자동 대조에서 빠집니다. 원본과 직접 비교해 주세요.${unconfirmed_pages?.length ? " 검수 완료 때 이 쪽을 원본과 대조했다고 확인하기 전까지 Word·PDF에 경고가 남습니다." : ""}`}
    >
      {missing_pages.join(", ")}쪽 직접 확인
    </span>
  ) : null;
  // 원본 글자를 읽지 못한 원본(사진·스캔 PDF, 보안 설정 PDF)은 자동 비교를 하지 않는다.
  // 고칠 곳이 없는데 문구가 늘 떠 있어 오류처럼 보인다는 요청으로 줄에는 표시하지 않고, ⓘ 설명에만 남긴다 (TranslationPane)
  if (!check.available) return null;
  const red = split.count + word_count + check.ai_source.length;
  const unverified = check.pair_unverified.length;
  const lost = check.missing_lines.length;
  const manual = check.result_unverified.length;
  const unread = split.places.length;
  const amber = unverified + lost + manual + unread;
  // AI가 못 읽은 곳 한 줄 = 한 칸: [어디] [채울 값(원본 대조의 빠진 값), 없으면 원본을 보고 적기] [바로 가기]
  const unread_rows = rows(
    split.places.map((at) => {
      const line = split.unread_fixes.find((fix) => fix.at === at)?.line ?? "";
      const fill = join_adjacent_fixes(split.unread_fixes.filter((fix) => fix.at === at).map((fix) => fix.text), line);
      return { where: place_of(blocks, at, line), what: fill.length ? fill.join(", ") : "원본 파일을 보고 값을 적어 넣기", full: line, at };
    }),
  );
  if (!red && !amber) {
    // 원본 대조는 숫자·판정 같은 값만 본다. 같은 줄에 다른 경고(처음 번역과 다름 등)가 있으면 '모두 일치'(초록)가 '문제 없음'으로 읽혀
    // 헷갈리므로, 그때는 대조한 범위만 회색으로 알린다
    if (other_issues > 0) {
      return (
        <>
          <span className={styles.check_scope} title="숫자·단위·날짜·부등호·LOT, 시험 결과(검출·불검출·적합·음성 등), 칸 위치, 시험명–결과 짝은 업로드한 원본 파일과 같습니다. 낱말·철자는 원본 대조로 가릴 수 없어, 앞의 빨강·주황 표시를 따로 확인해 주세요.">숫자·결과(검출·적합 등)는 원본과 일치</span>
          {partial}
        </>
      );
    }
    return (
      <>
        <span className={styles.check_ok} title="숫자·단위·날짜·부등호·판정·LOT, 칸 위치, 시험명–결과 짝이 모두 업로드한 원본 파일과 같습니다.">원본 파일과 모두 일치</span>
        {partial}
      </>
    );
  }
  return (
    <span className={styles.source_check}>
      <button type="button" className={styles.issue_text} data-tone={red ? undefined : "amber"} aria-expanded={open} onClick={() => set_open((value) => !value)}>
        {[
          unread ? `AI가 못 읽은 곳 ${unread}` : "",
          // 바뀐 낱말까지 적으면 '값'이 아니므로 '원문과 다른 곳'으로 (칸의 '원문과 다름'과 같은 말)
          red ? `${words_added ? "원문과 다른 곳" : "원본 파일과 다른 값"} ${split.count + word_count + (split.count ? 0 : check.ai_source.length)}` : "",
          manual ? `판정 직접 확인 ${manual}` : "",
          unverified ? `시험명 확인 필요 ${unverified}` : "",
          lost ? `번역에 없는 원본 줄 ${lost}` : "",
        ]
          .filter(Boolean)
          .join(" · ")}{" "}
        <span className={styles.issue_more}>{open ? "닫기" : "자세히"}</span>
      </button>
      {partial}
      {open && (
        <span className={styles.source_detail}>
          {unread > 0 && (
            <span className={styles.source_amber} title="AI가 원본의 이 부분을 읽지 못해 [원문 확인 필요]로 남긴 곳입니다. 원본 파일을 보고 채울 값을 적어 넣으세요.">
              <b>AI가 못 읽은 곳 (채울 값)</b>
              {unread_rows}
            </span>
          )}
          {fix_items.length > 0 && (
            <span>
              <b>고칠 곳</b>
              {fix_rows(fix_items)}
            </span>
          )}
          {check.column_mismatch.length > 0 && (
            <span>
              <b>다른 칸에 들어간 값</b>
              {pair_rows(check.column_mismatch)}
            </span>
          )}
          {check.pair_mismatch.length > 0 && (
            <span>
              <b>다른 시험명에 붙은 결과</b>
              {pair_rows(check.pair_mismatch)}
            </span>
          )}
          {check.ai_source.length > 0 && (
            <span>
              <b>AI가 원문을 다르게 옮겨 적은 값</b>
              {value_rows(check.ai_source, "source")}
            </span>
          )}
          {manual > 0 && (
            <span className={styles.source_amber} title="한 칸(문단)에 여러 시험의 판정이 있어 어느 판정이 어느 시험의 것인지, 또는 원문의 부정어(No·not 등)가 뒤의 판정까지 해당하는지 자동으로 가릴 수 없습니다. 원본과 같은 판정(검출·불검출·음성·양성 등)이 붙었는지 직접 확인해 주세요.">
              <b>판정 직접 확인</b>
              {pair_rows(check.result_unverified)}
            </span>
          )}
          {lost > 0 && (
            <span className={styles.source_amber}>
              <b>번역에 없는 원본 줄</b>
              {rows(check.missing_lines.map((line) => ({ where: "", what: line, full: line, at: null })), "줄")}
            </span>
          )}
          {unverified > 0 && (
            <span className={styles.source_amber}>
              <b>시험명 확인 필요</b>
              {pair_rows(check.pair_unverified)}
            </span>
          )}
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
  const ignore_text = (id: string, keys: string[]) =>
    on_change(blocks.map((block) => (block.id === id && block.kind !== "table" ? { ...block, ignored: [...(block.ignored ?? []), ...keys] } : block)));
  const ignore_cell = (id: string, r: number, c: number, keys: string[]) =>
    on_change(
      blocks.map((block) =>
        block.id === id && block.kind === "table"
          ? { ...block, rows: block.rows.map((row, ri) => (ri === r ? { ...row, cells: row.cells.map((cell, ci) => (ci === c ? { ...cell, ignored: [...(cell.ignored ?? []), ...keys] } : cell)) } : row)) }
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

  // 원본 파일과 비교해 다른 곳이 있는지 (있으면 칸 단위 '숫자가 바뀐 칸' 표시는 겹치므로 줄에 따로 세지 않는다)
  const source_check = useMemo(() => check_against_source(source_text, blocks, Boolean(missing_pages?.length), strict_columns), [source_text, blocks, missing_pages, strict_columns]);
  const source_red = source_check.available && split_unread(source_check, blocks).count + source_check.ai_source.length > 0;

  // 색 뜻(원본 글자를 읽지 못했으면 자동 비교를 하지 않은 이유)은 '번역본' 제목 오른쪽 ⓘ에 마우스를 올리면 보인다
  const info = (
    <span
      className={styles.check_help}
      tabIndex={0}
      title={
        source_text?.trim()
          ? "빨강: 원본 파일과 다름 (숫자·단위·날짜·부등호·비교 표현(이하·이상·max 등)·LOT·시험명–결과 짝)\n주황: 프로그램이 판단할 수 없어 사람이 확인\n초록: 원본 파일과 일치\n빨강·주황 글자의 [자세히]를 누르면 어디가 다른지 나옵니다."
          : "이 원본은 사진·스캔 PDF이거나 보안 설정이 걸린 PDF라 프로그램이 원본 글자를 읽지 못해, 번역 값을 자동으로 비교하지 않았습니다.\n틀린 곳이 있다는 뜻은 아닙니다. 숫자·단위·LOT는 원본을 보고 직접 비교해 주세요."
      }
      aria-label={source_text?.trim() ? "표시 색의 뜻" : "자동 비교를 하지 않은 이유"}
    >
      ⓘ
    </span>
  );

  return (
    <Pane
      title={
        blocks.length ? (
          <span className={styles.title_with_info}>
            {header}
            {info}
          </span>
        ) : (
          header
        )
      }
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
          {/* 대조 줄: 보여 줄 표시가 있을 때만 (원본 글자를 읽지 못했고 칸 경고도 없으면 줄을 비워 두지 않는다) */}
          {(summary.mismatch > 0 || summary.empty > 0 || summary.unclear > 0 || summary.manual > 0 || summary.edited > 0 || summary.saved_edited > 0 || Boolean(source_text?.trim())) && (
          <div className={styles.notice_bar} style={{ borderRadius: 0, position: "sticky", top: 0, zIndex: 2 }}>
            <span className={styles.check_bar}>
              {/* 같은 실수를 두 번 세지 않게: 원본 파일과 비교한 결과에 다른 곳이 있으면 그 표시('원본 파일과 다른 값')만 보여 주고,
                  원본 파일 비교가 불가능하거나(사진 원본) 거기서 다른 곳이 없을 때만 칸 단위 표시를 보여 준다. 표 안의 빨간 칸 표시는 그대로 */}
              {summary.mismatch && !source_red ? <span className={styles.check_bad} title="같은 칸의 원문과 번역문에서 숫자·단위·기호가 다른 칸 수입니다. 표에서 빨간 칸을 확인해 주세요.">숫자가 바뀐 칸 {summary.mismatch}</span> : null}
              {summary.empty > 0 && <span className={styles.check_warn} title="번역문이 비어 있는 칸 수입니다.">번역 안 된 칸 {summary.empty}</span>}
              {/* 원본 파일과 비교할 수 있으면 'AI가 못 읽은 곳'은 '원본 파일과 …' 줄에 채울 값과 함께 나오므로 여기서는 세지 않는다 */}
              {summary.unclear > 0 && !source_check.available && <span className={styles.check_warn} title="AI가 원문을 읽기 어려워 [원문 확인 필요]로 표시한 곳 수입니다.">AI가 못 읽은 곳 {summary.unclear}</span>}
              {summary.edited > 0 && (
                <span className={styles.check_bad} title="AI가 처음 번역한 낱말을 고친 칸 수입니다. 칸의 '처음 번역과 다름 [자세히]'에서 바뀐 낱말을 보고 [처음 번역으로] 되돌리거나 [이 변경 맞음]을 누르세요.">
                  처음 번역과 다른 칸 {summary.edited}
                </span>
              )}
              {summary.saved_edited > 0 && (
                <span className={styles.check_bad} title="예전에 저장한 번역본을 연 뒤 낱말을 고친 칸 수입니다. 칸의 '저장된 번역과 다름 [자세히]'에서 바뀐 낱말을 보고 [저장된 번역으로] 되돌리거나 [이 변경 맞음]을 누르세요.">
                  저장된 번역과 다른 칸 {summary.saved_edited}
                </span>
              )}
              {/* 원본 파일과 비교할 수 있으면 같은 내용이 '원본 파일과 …' 줄에 '판정 직접 확인'으로 나오므로 겹쳐 세지 않는다 */}
              {summary.manual > 0 && !source_check.available && (
                <span className={styles.check_warn} title="한 칸에 여러 시험의 판정이 있어 어느 판정이 어느 시험의 것인지 자동으로 가릴 수 없는 칸 수입니다. 표시된 칸의 [자세히]를 눌러 확인해 주세요.">
                  판정 직접 확인 {summary.manual}
                </span>
              )}
              <SourceCheckLine source_text={source_text} blocks={blocks} checks={checks} missing_pages={missing_pages} unconfirmed_pages={unconfirmed_pages} strict_columns={strict_columns}
                other_issues={(summary.mismatch && !source_red ? summary.mismatch : 0) + summary.empty + summary.edited + summary.saved_edited + (!source_check.available ? summary.unclear + summary.manual : 0)}
              />
            </span>
          </div>
          )}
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
                              <Cell key={c} data-loc={cell_key(block.id, r, c)} data-issue={issues.length ? "" : undefined}>
                                {show_source && cell.source && <div className={styles.source_hint}>{cell.source}</div>}
                                <EditText value={cell.target} on_change={(value) => set_cell(block.id, r, c, value)} label={`표 ${r + 1}행 ${c + 1}열 번역`} />
                                {issues.length > 0 && (
                                  <IssueNotes
                                    issues={issues}
                                    source={cell.source}
                                    target={cell.target}
                                    base_target={cell.ai_target ?? cell.saved_target}
                                    on_ignore={(keys) => ignore_cell(block.id, r, c, keys)}
                                    on_restore={() => set_cell(block.id, r, c, cell.ai_target ?? cell.saved_target ?? cell.target)}
                                  />
                                )}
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
                <div key={block.id} className={`${styles.edit_block} ${kind_class}`} data-loc={block.id} data-issue={issues.length ? "" : undefined}>
                  {show_source && block.source && <div className={styles.source_hint}>{block.kind === "bullet" ? `• ${block.source}` : block.source}</div>}
                  {block.kind === "signature" ? (
                    <p className={styles.doc_signature}>{block.target}</p>
                  ) : (
                    <EditText value={block.target} on_change={(value) => set_text(block.id, value)} label="번역문" />
                  )}
                  {issues.length > 0 && (
                    <IssueNotes
                      issues={issues}
                      source={block.source}
                      target={block.target}
                      base_target={block.kind === "signature" ? undefined : (block.ai_target ?? block.saved_target)}
                      on_ignore={(keys) => ignore_text(block.id, keys)}
                      on_restore={() => block.kind !== "signature" && set_text(block.id, block.ai_target ?? block.saved_target ?? block.target)}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </Pane>
  );
}
