"use client";

// 번역본 내보내기 (2026-12-05 담당자 요청).
// - Word: 브라우저가 묻지 않고 바로 저장하므로, 먼저 파일 이름 창을 띄운다.
//   기본 이름(성적서 이름_언어_번역본_번역본 이름)을 채워 두어 그대로 Enter만 눌러도 된다.
//   고친 이름은 이번 내보내기에만 쓰고 저장하지 않는다 (번역본 이름은 보관함 편집에서 바꾼다).
// - PDF: 인쇄 창 → 'PDF로 저장'의 저장 창에서 이름을 정할 수 있으므로 이름 창 없이 바로 인쇄 창을 연다.
import { useState } from "react";
import { CoaDialog } from "./coa_dialog";
import { clean_file_base, download_docx, open_print, type ExportData } from "./coa_export";
import { fill_scale } from "./coa_page_lines";
import styles from "./coa.module.css";

export type ExportKind = "docx" | "pdf";

/** const { export_as, node } = useExportName(); export_as("docx", data) — Word는 이름을 묻고, PDF는 바로 인쇄 창 */
export function useExportName() {
  const [data, set_data] = useState<ExportData | null>(null);
  const [name, set_name] = useState("");
  const cleaned = clean_file_base(name);

  // 원본 쪽 채우기 배율을 재서 PDF·Word에만 적용 (2026-12-11 담당자 요청, 편집 화면은 그대로). 못 재면 1
  const with_fill = async (next: ExportData): Promise<ExportData> => ({ ...next, size_scale: await fill_scale(next.blocks, next.target_lang) });

  const export_as = (kind: ExportKind, next: ExportData) => {
    if (kind === "pdf") {
      void with_fill(next).then(open_print);
      return;
    }
    set_name(next.file_base);
    set_data(next);
  };

  const finish = () => {
    if (!data || !cleaned) return;
    set_data(null);
    void with_fill({ ...data, file_base: cleaned }).then(download_docx);
  };

  const node = data ? (
    <CoaDialog
      title="Word로 내보내기"
      on_close={() => set_data(null)}
      footer={
        <>
          <button type="button" className={styles.button} onClick={() => set_data(null)}>취소</button>
          <button type="button" className={styles.button_primary} disabled={!cleaned} onClick={finish}>내보내기</button>
        </>
      }
    >
      <div className={styles.form_field}>
        <label htmlFor="coa_export_name">파일 이름</label>
        <div className={styles.export_name}>
          <input
            id="coa_export_name"
            className={styles.input}
            maxLength={150}
            value={name}
            data-autofocus=""
            onChange={(event) => set_name(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                finish();
              }
            }}
          />
          <span className={styles.export_ext}>.docx</span>
        </div>
        <p className={styles.hint}>
          {cleaned && cleaned !== name.trim() ? `파일 이름에 쓸 수 없는 글자는 바꿔 저장합니다: ${cleaned}.docx` : "이번 내보내기에만 쓰이고, 번역본 이름은 바뀌지 않습니다."}
        </p>
      </div>
    </CoaDialog>
  ) : null;

  return { export_as, node };
}
