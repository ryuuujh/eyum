"use client";
// 은행 정보 카드 + 계좌 관리 창 (Claude, 12/01).
// 부서·거래마다 쓰는 계좌가 다를 수 있어 여러 계좌를 미리 등록한다. 목록 순서가 우선순위이고, 1순위가 새 서류 기본값.
// 작성할 때는 목록에서 고르면 그 계좌 값이 서류에 복사된다 (계좌를 나중에 고쳐도 이미 쓴 서류 값은 그대로).
// PI에서 은행 정보는 읽지 않는다 (수출자 계좌는 회사 고정 정보 · 외부 파일 계좌 바꿔치기 위험).
import { useState } from "react";
import { Modal } from "@/components/ui/modal";
import { blank_bank } from "../defaults";
import type { Bank, BankAccount } from "../types";
import { TextField } from "./fields";
import s from "../cipl.module.css";

const BANK_FIELDS: [keyof Bank, string][] = [
  ["bank", "Bank"], ["branch", "Branch"], ["addr", "Bank Address"], ["name", "Account Name"], ["no", "Account No"], ["swift", "SWIFT CODE"],
];
const tail = (no: string) => (no.replace(/\D/g, "").length > 4 ? `…${no.replace(/\D/g, "").slice(-4)}` : no);
export const account_title = (a: BankAccount, i: number) => `${i + 1}순위 · ${a.label || "이름 없음"} · ${a.bank || "-"} ${tail(a.no)}`.trim();

type Props = {
  bank: Bank;
  bank_id: string | null;
  accounts: BankAccount[];
  onPick: (account: BankAccount) => void;
  onField: (key: keyof Bank, label: string, value: string) => void;
  onSaveAccounts: (list: BankAccount[]) => boolean;
  managing: boolean;                 // 계좌 관리 창 (버튼은 카드 제목 줄에 있음)
  onCloseManage: () => void;
};

export function BankFields({ bank, bank_id, accounts, onPick, onField, onSaveAccounts, managing, onCloseManage }: Props) {
  const picked = accounts.find((a) => a.id === bank_id);
  // 고른 계좌가 목록에서 지워졌거나 값이 달라졌으면 알린다 (서류 값은 그대로 둠)
  const changed = picked && BANK_FIELDS.some(([k]) => picked[k] !== bank[k]);
  const filled = Object.values(bank).some((v) => v.trim());
  const using = picked ? account_title(picked, accounts.indexOf(picked)) : filled ? "직접 입력" : "";

  return (
    <>
      {using ? <p className={s.muted} style={{ fontSize: 13, margin: "12px 0 10px" }}>사용 중: <b>{using}</b></p> : <div style={{ height: 12 }} />}
      {bank_id && bank_id !== "manual" && !picked && <p className={s.desc}>선택했던 계좌가 등록 목록에서 삭제되었습니다. 아래 값은 이 서류에 저장된 값입니다.</p>}
      {changed && (
        <div className={s.row} style={{ marginBottom: 10 }}>
          <span className={s.desc} style={{ margin: 0 }}>등록 계좌 정보가 변경되었습니다. 이 서류에는 이전 값이 들어가 있습니다.</span>
          <button type="button" className={`${s.btn} ${s.btn_small}`} onClick={() => onPick(picked)}>변경된 값으로 바꾸기</button>
        </div>
      )}
      <div className={s.grid3}>
        {BANK_FIELDS.map(([k, label]) => (
          <TextField key={k} label={label} value={bank[k]} onCommit={(v) => onField(k, label, v)} />
        ))}
      </div>
      {managing && (
        <AccountsModal accounts={accounts} current={picked?.id ?? null} onClose={onCloseManage} onSave={onSaveAccounts}
          onPick={(a) => { onPick(a); onCloseManage(); }} />
      )}
    </>
  );
}

type ModalProps = { accounts: BankAccount[]; current: string | null; onClose: () => void; onSave: (list: BankAccount[]) => boolean; onPick: (a: BankAccount) => void };

function AccountsModal({ accounts, current, onClose, onSave, onPick }: ModalProps) {
  const [list, set_list] = useState(accounts);
  const [editing, set_editing] = useState<BankAccount | null>(null);
  const [error, set_error] = useState("");
  const [deleting, set_deleting] = useState<string | null>(null);

  const commit = (next: BankAccount[]) => {
    if (!onSave(next)) { set_error("저장에 실패했습니다. 브라우저 저장 공간을 확인하세요."); return false; }
    set_list(next); set_error(""); return true;
  };
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    commit(next);
  };
  const save_edit = () => {
    if (!editing) return;
    const a = { ...editing, label: editing.label.trim() };
    if (!a.label || !a.bank.trim() || !a.no.trim()) { set_error("용도, Bank, Account No는 필수입니다."); return; }
    const exists = list.some((x) => x.id === a.id);
    if (commit(exists ? list.map((x) => (x.id === a.id ? a : x)) : [...list, a])) set_editing(null);
  };

  return (
    <Modal title={editing ? (list.some((x) => x.id === editing.id) ? "계좌 수정" : "계좌 추가") : "계좌 관리"} wide onClose={editing ? () => set_editing(null) : onClose}>
      {editing ? (
        <>
          <div className={s.grid3} style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
            <div className={s.full}>
              <TextField label="용도 (예: 수출 대금 USD, 해외영업팀)" value={editing.label} onCommit={(v) => set_editing({ ...editing, label: v })} />
            </div>
            {BANK_FIELDS.map(([k, label]) => (
              <TextField key={k} label={label} value={editing[k]} onCommit={(v) => set_editing({ ...editing, [k]: v })} />
            ))}
          </div>
          {error && <p className={s.sub_name_fail} style={{ fontSize: 13 }}>{error}</p>}
          <div className={s.dialog_foot}>
            <span className={s.dialog_note}>계좌 정보는 이 브라우저에만 저장됩니다.</span>
            <button type="button" className={s.btn} onClick={() => { set_editing(null); set_error(""); }}>취소</button>
            <button type="button" className={`${s.btn} ${s.btn_primary}`} onClick={save_edit}>저장</button>
          </div>
        </>
      ) : (
        <>
          <p className={s.desc}>목록 순서가 우선순위입니다. 1순위 계좌가 새 서류에 기본으로 입력되며, [선택]을 누르면 이 서류에 해당 계좌가 입력됩니다.</p>
          {list.length ? list.map((a, i) => (
            <div key={a.id} className={s.work}>
              <span className={`${s.badge} ${i === 0 ? s.badge_good : s.badge_warn}`}>{i + 1}순위</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <b>{a.label || "이름 없음"}</b>
                <div className={s.muted}>{[a.bank, a.branch].filter(Boolean).join(" · ")} · {a.no} {a.swift ? `· ${a.swift}` : ""}</div>
              </div>
              <div className={s.row}>
                {a.id === current
                  ? <span className={`${s.badge} ${s.badge_good}`}>사용 중</span>
                  : <button type="button" className={`${s.btn} ${s.btn_small} ${s.btn_primary}`} onClick={() => onPick(a)}>선택</button>}
                <button type="button" className={`${s.btn} ${s.btn_small}`} disabled={i === 0} aria-label={`${a.label} 우선순위 올리기`} onClick={() => move(i, -1)}>↑</button>
                <button type="button" className={`${s.btn} ${s.btn_small}`} disabled={i === list.length - 1} aria-label={`${a.label} 우선순위 내리기`} onClick={() => move(i, 1)}>↓</button>
                <button type="button" className={`${s.btn} ${s.btn_small}`} onClick={() => { set_error(""); set_editing(a); }}>수정</button>
                {deleting === a.id ? (
                  <>
                    <button type="button" className={`${s.btn} ${s.btn_small}`} onClick={() => set_deleting(null)}>취소</button>
                    <button type="button" className={`${s.btn} ${s.btn_small} ${s.btn_danger}`} onClick={() => { set_deleting(null); commit(list.filter((x) => x.id !== a.id)); }}>삭제 확인</button>
                  </>
                ) : (
                  <button type="button" className={`${s.btn} ${s.btn_small}`} onClick={() => set_deleting(a.id)}>삭제</button>
                )}
              </div>
            </div>
          )) : <p className={s.muted}>등록된 계좌가 없습니다.</p>}
          {error && <p className={s.sub_name_fail} style={{ fontSize: 13 }}>{error}</p>}
          <div className={s.dialog_foot}>
            <span className={s.dialog_note}>계좌 정보는 이 브라우저에만 저장됩니다.</span>
            <button type="button" className={s.btn} onClick={onClose}>닫기</button>
            <button type="button" className={`${s.btn} ${s.btn_primary}`} onClick={() => { set_error(""); set_editing({ ...blank_bank(), id: crypto.randomUUID(), label: "" }); }}>계좌 추가</button>
          </div>
        </>
      )}
    </Modal>
  );
}
