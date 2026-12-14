"use client";
// 은행 정보 카드 + 계좌 관리 창 (Claude, 12/01).
// 부서·거래마다 쓰는 계좌가 다를 수 있어 여러 계좌를 미리 등록한다. 목록 맨 위가 새 서류 기본값 (화면 표시는 "기본", 12/14).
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
export const account_title = (a: BankAccount, i: number) => `${i === 0 ? "기본 · " : ""}${a.label || "이름 없음"} · ${a.bank || "-"} ${tail(a.no)}`.trim();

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
  // 12/14 26차(채채: 위아래 순서 바꾸기가 왜 필요?): 순서는 '맨 위 = 새 서류 기본 계좌'에만 쓰여서 ↑↓ 대신 [기본으로] 하나로
  const make_default = (i: number) => {
    if (i <= 0) return;
    commit([list[i], ...list.filter((_, j) => j !== i)]);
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
          {/* 12/14 27차 보완(채채: 동그라미로 고를 수 있는데 [사용] 칸이 따로 있을 이유가 없음) → 맨 앞 동그라미 = 이 서류에 쓸 계좌.
              기본 계좌(새 서류 자동 입력)는 용도 옆 '기본' 표시 + 관리 칸 [기본으로] */}
          <p className={s.bank_lead}>동그라미: 이 서류에 쓸 계좌 · 기본: 새 서류에 자동 입력</p>
          {list.length ? (
            <div className={s.wk_table} role="table" aria-label="등록 계좌 목록">
              <div className={`${s.bank_row} ${s.wk_th}`} role="row"><span role="columnheader">선택</span><span role="columnheader">용도</span><span role="columnheader">은행 · 계좌</span><span role="columnheader">관리</span></div>
              {list.map((a, i) => (
                <div key={a.id} className={`${s.bank_row} ${a.id === current ? s.bank_row_on : ""}`} role="row">
                  <span role="cell" className={s.bank_default}>
                    <input type="radio" name="bank_pick" checked={a.id === current} aria-label={`${a.label || "이름 없음"} 이 서류에 사용`} onChange={() => onPick(a)} />
                  </span>
                  <span role="cell" className={s.wk_title}>
                    <b>{a.label || "이름 없음"}{i === 0 && <span className={`${s.badge} ${s.badge_good} ${s.bank_badge}`}>기본</span>}</b>
                  </span>
                  <span role="cell" className={s.wk_title}>
                    <span>{[a.bank, a.branch].filter(Boolean).join(" · ") || "-"}</span>
                    <small>{a.no}{a.swift ? ` · ${a.swift}` : ""}</small>
                  </span>
                  <span role="cell" className={s.wk_acts}>
                    {deleting === a.id ? (
                      <>
                        <button type="button" className={s.bank_tool} onClick={() => set_deleting(null)}>취소</button>
                        <button type="button" className={`${s.bank_tool} ${s.bank_tool_del}`} onClick={() => { set_deleting(null); commit(list.filter((x) => x.id !== a.id)); }}>삭제 확인</button>
                      </>
                    ) : (
                      <>
                        {i > 0 && <button type="button" className={s.bank_tool} aria-label={`${a.label} 기본 계좌로`} onClick={() => make_default(i)}>기본으로</button>}
                        <button type="button" className={s.bank_tool} aria-label={`${a.label} 수정`} onClick={() => { set_error(""); set_editing(a); }}>수정</button>
                        <button type="button" className={s.bank_tool} aria-label={`${a.label} 삭제`} onClick={() => set_deleting(a.id)}>삭제</button>
                      </>
                    )}
                  </span>
                </div>
              ))}
            </div>
          ) : <p className={s.wk_empty}>등록된 계좌 없음. [계좌 추가]로 자주 쓰는 계좌를 넣어 두면 서류마다 고를 수 있음</p>}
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
