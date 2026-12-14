"use client";

import { cx, Table, ui } from "@/components/ui";
import { AiBusy } from "@/components/ui/kit";
import { format_hs_code } from "@/features/products/hs_format";
import { useEffect, useRef, useState } from "react";
import type { ConfirmedClassification, HsConfirmationInput, HsPickerInput, HsSearchResult } from "@/lib/hs/contracts";

type Props = HsPickerInput & {
  search: (item: HsPickerInput, answers: Record<string, string>) => Promise<HsSearchResult>;
  confirm: (selection: HsConfirmationInput) => Promise<ConfirmedClassification>;
  onConfirmed: (classification: ConfirmedClassification) => void;
};

export default function HsCodePicker(props: Props) {
  return <PickerSession key={JSON.stringify([props.item_type, props.item_id])} {...props} />;
}

function PickerSession(props: Props) {
  const { item_id, item_name, item_type, item_name_en, attributes, description, existing_classification, search, confirm, onConfirmed } = props;
  const [result, setResult] = useState<HsSearchResult>();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<number>();
  const [reviewer, setReviewer] = useState("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [busy_kind, setBusy] = useState<false | 'search' | 'save'>(false);   // 무엇을 하는 중인지 (진행 표시 글자용)
  const busy = busy_kind !== false;
  const generation = useRef(0);

  useEffect(() => {
    return () => { generation.current += 1; };
  }, []);

  async function run_search() {
    const request = ++generation.current;
    setBusy('search');
    setSelected(undefined);
    setResult(undefined);
    setMessage("");
    try {
      const response = await search({ item_id, item_name, item_type, item_name_en, attributes, description, existing_classification }, answers);
      if (request !== generation.current) return;
      setResult(response);
      if (!response.candidates.length) setMessage("검색 후보가 없습니다.");
    } catch {
      if (request === generation.current) setMessage("후보 검색에 실패했습니다.");
    } finally {
      if (request === generation.current) setBusy(false);
    }
  }

  async function save() {
    const candidate = selected === undefined ? undefined : result?.candidates[selected];
    if (!result || !candidate || !reviewer.trim() || !reason.trim()) return;
    const request = ++generation.current;
    setBusy('save');
    try {
      const value = await confirm({ classification_id: result.classification_id, hs6: candidate.hs6,
        hsk10: candidate.hsk10, confirmed_by: reviewer.trim(), human_reason: reason.trim() });
      if (request !== generation.current) return;
      onConfirmed(value);
      setMessage("담당자 확인을 저장했습니다.");
      setResult(undefined);
      setSelected(undefined);
    } catch {
      if (request === generation.current) setMessage("확정할 수 없습니다. 후보와 공식 데이터 버전을 다시 확인해 주세요.");
    } finally {
      if (request === generation.current) setBusy(false);
    }
  }

  return <section className={cx(ui.card)}>
    {existing_classification && <p className={cx("text-sm")}>현재 확인 코드 <b>{format_hs_code(existing_classification.hsk10 ?? existing_classification.hs6)}</b></p>}
    {!!result?.questions.length && <div className={cx(`mt-3 ${ui.formGrid}`)}>{result.questions.map(question => <label key={question.field_key} className={cx("block")}>
      <span className={cx(`block ${ui.label}`)}>{question.label}</span>
      {question.options?.length ? <select disabled={busy} className={cx(ui.input)}
        value={answers[question.field_key] ?? ""} onChange={e => setAnswers({ ...answers, [question.field_key]: e.target.value })}>
        <option value="">선택</option>{question.options.map(option => <option key={option}>{option}</option>)}</select>
        : <input disabled={busy} className={cx(ui.input)} value={answers[question.field_key] ?? ""}
          onChange={e => setAnswers({ ...answers, [question.field_key]: e.target.value })} />}
    </label>)}</div>}
    <div className={cx("mt-3 flex items-center gap-3")}><button type="button" className={cx(ui.btnPrimary)} disabled={busy || !item_id} onClick={run_search}>후보 찾기</button>{busy && <AiBusy text={busy_kind === 'save' ? '저장 중' : 'HS 후보 찾는 중'} />}</div>
    {result?.ai_rationale && <p className={cx(`mt-3 ${ui.note}`)}>AI 검색어 제안 근거 · {result.ai_rationale}</p>}
    {!!result?.candidates.length && <div className={cx("mt-4")}><Table head={["선택", "HS6", "HSK10", "품명", "공식 자료"]}>{result.candidates.map((candidate, index) => <tr key={candidate.hsk10 ?? candidate.hs6} className={cx(ui.tr)}>
        <td className={cx(`${ui.td} w-10`)}><input type="radio" aria-label={candidate.hsk10 ?? candidate.hs6} checked={index === selected} disabled={busy}
          onChange={() => setSelected(index)} /></td><td className={cx(`${ui.td} w-24 font-mono whitespace-nowrap`)}>{format_hs_code(candidate.hs6)}</td><td className={cx(`${ui.td} w-32 font-mono whitespace-nowrap`)}>{format_hs_code(candidate.hsk10) ?? "—"}</td><td className={cx(ui.td)}>{candidate.label}</td>
        <td className={cx(`${ui.td} w-24 whitespace-nowrap`)}><a href={candidate.official_source_url} target="_blank" rel="noreferrer" className={cx("text-primary hover:underline")}>관세청 자료</a></td>
      </tr>)}
    </Table></div>}
    {selected !== undefined && <div className={cx(`mt-4 ${ui.formGrid}`)}>
      <label className={cx("block")}><span className={cx(`block ${ui.label}`)}>담당자</span><input className={cx(ui.input)} value={reviewer} onChange={e => setReviewer(e.target.value)} /></label>
      <label className={cx("block sm:col-span-2")}><span className={cx(`block ${ui.label}`)}>확정 근거</span><input className={cx(ui.input)} value={reason} onChange={e => setReason(e.target.value)} /></label>
      <div className={cx("sm:col-span-3 flex justify-end")}><button type="button" className={cx(ui.btnPrimary)} disabled={busy || !reviewer.trim() || !reason.trim()} onClick={save}>담당자 확인</button></div>
    </div>}
    <p className={cx(`mt-4 ${ui.hint}`)}>이 화면의 확인은 기업 내부 기록이에요. 분류가 불확실하면 관세사나 관세청 품목분류 사전심사에서 확인할 수 있어요.</p>
    {message && <p role="status" className={cx("mt-2 text-sm text-primary")}>{message}</p>}
  </section>;
}
