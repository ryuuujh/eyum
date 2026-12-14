"use client";
// CI/PL·수출신고서 탭 [국가 선택] 버튼과 팝업 (Claude, 12/08 · 국가 선택 확대 제안의 CI/PL 시범 적용, 같은 날 수출신고서 탭에도)
// 상단 공통 드롭다운(싱가포르·프랑스) 자리에 이 버튼을 띄운다 (dashboard_frame.tsx의 #top_bar_tools 자리, workspace_navigation.ts country_picker: "own").
// 나라 이름(한글·영문·코드)을 입력하면 후보가 뜨고, 맞는 나라를 확인한 뒤 [선택]하면 주소 ?country=<코드>로 바꾼다.
// 고른 국가는 이 브라우저에 기억해 두고, 국가 없이 CI/PL·수출신고서를 열면(사이드바 이동 등) 그 국가로 다시 연다.
// 두 탭이 같은 기억을 쓴다 (수출신고서는 CI/PL 송장을 읽으므로 같은 나라로 열려야 불일치가 덜 남).
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { country_info, is_country_code, search_countries } from "../countries";
import { country_name } from "../defaults";
import s from "../cipl.module.css";

const LAST_KEY = "eyum_cipl_country_v1";

function with_country(code: string) {
  const query = new URLSearchParams(window.location.search);
  query.set("country", code);
  return `?${query}${window.location.hash}`;
}

// 12/14 26차(채채: 수출신고서의 국가 드롭다운 삭제): readonly면 고르는 단추 대신 CI/PL 기준 수출국 글만 보인다 (기억한 국가로 다시 여는 동작은 같음)
export function CiplCountryPicker({ country, readonly = false }: { country: string | null; readonly?: boolean }) {
  const router = useRouter();
  const [slot, set_slot] = useState<HTMLElement | null>(null);
  const [open, set_open] = useState(false);

  useEffect(() => {
    queueMicrotask(() => set_slot(document.getElementById("top_bar_tools")));
  }, []);
  useEffect(() => {
    if (country) { try { localStorage.setItem(LAST_KEY, country); } catch { /* 저장 못 해도 화면은 그대로 */ } return; }
    let last: string | null = null;
    try { last = localStorage.getItem(LAST_KEY); } catch { /* 없음 */ }
    if (is_country_code(last)) router.replace(with_country(last), { scroll: false });
  }, [country, router]);

  const choose = (code: string) => {
    set_open(false);
    if (code !== country) router.push(with_country(code), { scroll: false });
  };

  // 고른 나라가 있으면 버튼 안에 그 이름을, 없으면 "국가 선택"을 쓴다 (12/08 요청: 버튼 밖에 따로 쓰지 않음)
  const bar = readonly ? (
    <span className={s.country_chip} aria-label={country ? `수출국 ${country_name(country)} (CI/PL 기준)` : "수출국 미정"}>
      <small>수출국</small>{country ? country_name(country) : "CI/PL에서 선택"}
    </span>
  ) : (
    <button type="button" className={`${s.btn} ${s.btn_primary} ${s.country_btn}`} onClick={() => set_open(true)} aria-haspopup="dialog"
      aria-label={country ? `수출국 ${country_name(country)}, 국가 바꾸기` : "국가 선택"} title={country ? "수출국 바꾸기" : undefined}>
      {country ? country_name(country) : "국가 선택"}
      <svg className={s.country_caret} viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4" /></svg>
    </button>
  );
  return (
    <>
      {slot && createPortal(bar, slot)}
      {open && <CountryDialog current={country} onChoose={choose} onClose={() => set_open(false)} />}
    </>
  );
}

function CountryDialog({ current, onChoose, onClose }: { current: string | null; onChoose: (code: string) => void; onClose: () => void }) {
  const [q, set_q] = useState("");
  const [picked, set_picked] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);

  const list = search_countries(q);
  // 고른 후보가 목록에서 빠지면 첫 후보를 고른 것으로 본다
  const sel = list.find((c) => c.code === picked) ?? list[0] ?? null;
  const move = (step: number) => {
    if (!list.length) return;
    const i = sel ? list.indexOf(sel) : -1;
    set_picked(list[(i + step + list.length) % list.length].code);
  };
  const now = current ? country_info(current) : null;

  return (
    <Modal title="수출국 선택" onClose={onClose}>
      <input ref={input} className={`${s.input} ${s.country_search}`} value={q} placeholder="나라 이름 입력 (예: 일본, Japan, JP)"
        aria-label="나라 이름" role="combobox" aria-expanded={list.length > 0} aria-controls="country_options"
        onChange={(e) => { set_q(e.target.value); set_picked(null); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
          else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
          else if (e.key === "Enter" && sel && !e.nativeEvent.isComposing) { e.preventDefault(); onChoose(sel.code); }
        }} />
      {now && !q && <p className={s.country_hint}>지금 수출국: {now.ko} ({now.en})</p>}
      {q.trim() && !list.length && <p className={s.country_hint}>찾는 나라가 없습니다. 영문 이름이나 다른 표기로도 찾아 보세요.</p>}
      {list.length > 0 && (
        <ul id="country_options" role="listbox" aria-label="찾은 나라" className={s.country_list}>
          {list.map((c) => (
            <li key={c.code} role="option" aria-selected={sel?.code === c.code}>
              <button type="button" className={`${s.country_opt} ${sel?.code === c.code ? s.country_opt_on : ""}`}
                onClick={() => set_picked(c.code)} onDoubleClick={() => onChoose(c.code)}>
                <b>{c.ko}</b><span>{c.en}</span><span className={s.country_code}>{c.code.toUpperCase()} · {c.calling_code}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {sel && <p className={s.country_confirm}><b>{sel.ko}</b> ({sel.en}, 국가번호 {sel.calling_code}) 맞나요?</p>}
      <div className={s.country_actions}>
        <button type="button" className={s.btn} onClick={onClose}>취소</button>
        <button type="button" className={`${s.btn} ${s.btn_primary}`} disabled={!sel} onClick={() => sel && onChoose(sel.code)}>선택</button>
      </div>
    </Modal>
  );
}
