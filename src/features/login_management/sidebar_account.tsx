"use client";

// 사이드바 맨 아래 계정 줄. 누르면 작은 계정 메뉴(이름 직급 · 이메일, 내 정보, 비밀번호 바꾸기, 로그아웃)가 뜬다.
// 12/11 채채: 내 계정 페이지 대신 메뉴로 바꿈. 개발 모드(팀 DB 설정 없음)에서는 누를 수 없는 안내 줄만 보인다.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useAccount } from "./account_session";
import { MyInfoDialog } from "./my_info_dialog";
import { PasswordDialog } from "./password_dialog";
import styles from "./sidebar_account.module.css";

const menu_gap = 8;
const screen_margin = 8;

function PersonIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20a7 7 0 0 1 14 0" strokeLinecap="round" />
    </svg>
  );
}

function NameLine({ name, position }: { name: string; position: string }) {
  return (
    <span className={styles.name_line}>
      <strong>{name}</strong>
      {position && <span className={styles.position}>{position}</span>}
    </span>
  );
}

export function SidebarAccount() {
  const { profile, status, sign_out } = useAccount();
  const [open, set_open] = useState(false);
  const [place, set_place] = useState<CSSProperties | null>(null);
  const [password_open, set_password_open] = useState(false);
  const [info_open, set_info_open] = useState(false);
  const [pending, set_pending] = useState(false);
  const [failed, set_failed] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  // 메뉴 자리: 접힌 사이드바(아이콘만)는 오른쪽 옆, 펼친 사이드바는 위. 위가 좁으면(좁은 화면) 아래로 연다.
  useLayoutEffect(() => {
    if (!open) return;
    function locate() {
      const anchor = trigger.current?.getBoundingClientRect();
      const panel = menu.current?.getBoundingClientRect();
      if (!anchor || !panel) return;
      const max_top = Math.max(screen_margin, window.innerHeight - panel.height - screen_margin);
      const beside = anchor.width < 80 && anchor.right + menu_gap + panel.width <= window.innerWidth - screen_margin;
      if (beside) {
        set_place({ left: anchor.right + menu_gap, top: Math.min(Math.max(screen_margin, anchor.bottom - panel.height), max_top) });
        return;
      }
      // 12/14 채채: 펼친 사이드바에서도 접힌 때와 같은 크기(기본 16rem)로. 계정 줄 왼쪽에 맞추고, 화면을 넘으면 안쪽으로 당긴다.
      const width = panel.width;
      const above = anchor.top - menu_gap - panel.height;
      set_place({
        left: Math.min(Math.max(screen_margin, anchor.left), Math.max(screen_margin, window.innerWidth - width - screen_margin)),
        top: above >= screen_margin ? above : Math.min(anchor.bottom + menu_gap, max_top),
      });
    }
    locate();
    window.addEventListener("resize", locate);
    return () => window.removeEventListener("resize", locate);
  }, [open]);

  // 자리가 정해져 메뉴가 보인 뒤에 첫 줄로 초점을 옮긴다 (가려진 동안에는 초점을 받을 수 없다).
  const placed = Boolean(place);
  useEffect(() => {
    if (open && placed) menu.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
  }, [open, placed]);

  useEffect(() => {
    if (!open) return;
    function close_outside(event: PointerEvent) {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !trigger.current?.contains(target)) set_open(false);
    }
    document.addEventListener("pointerdown", close_outside);
    return () => document.removeEventListener("pointerdown", close_outside);
  }, [open]);

  function close_menu(return_focus = true) {
    set_open(false);
    set_place(null);
    if (return_focus) trigger.current?.focus();
  }

  function handle_menu_key(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") { event.preventDefault(); close_menu(); return; }
    if (event.key === "Tab") { close_menu(false); return; }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)") ?? []);
    if (!items.length) return;
    const current = items.indexOf(document.activeElement as HTMLElement);
    const step = event.key === "ArrowDown" ? 1 : -1;
    items[(current + step + items.length) % items.length].focus();
  }

  async function handle_sign_out() {
    set_pending(true);
    set_failed(false);
    try {
      await sign_out();
    } catch {
      set_failed(true);
      set_pending(false);
    }
  }

  if (!profile) {
    const guest_text = status === "unconfigured" ? ["개발 모드", "로그인 없이 사용 중"] : ["내 계정", "계정 확인 중"];
    return (
      <div className={styles.account} title={guest_text.join(" · ")}>
        <div className={styles.guest}>
          <span className={styles.avatar} data-guest="" aria-hidden="true"><PersonIcon /></span>
          <span className={`${styles.text} menu_label`}>
            <strong>{guest_text[0]}</strong>
            <span className={styles.detail}>{guest_text[1]}</span>
          </span>
        </div>
      </div>
    );
  }

  const name = profile.name || "내 계정";
  const initial = Array.from(name)[0];
  const label = [name, profile.position].filter(Boolean).join(" ");

  return (
    <div className={styles.account}>
      <button ref={trigger} type="button" className={styles.trigger} aria-haspopup="menu" aria-expanded={open}
        aria-label={`${label} 계정 메뉴`} title={label}
        onClick={() => { if (open) close_menu(false); else { set_failed(false); set_open(true); } }}>
        <span className={styles.avatar} aria-hidden="true">{initial}</span>
        <span className={`${styles.text} menu_label`}>
          <NameLine name={name} position={profile.position} />
        </span>
        <svg className={`${styles.chevron} menu_label`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="m6 15 6-6 6 6" />
        </svg>
      </button>
      {open && (
        <div ref={menu} role="menu" aria-label="계정 메뉴" className={styles.menu} onKeyDown={handle_menu_key}
          style={place ?? { left: 0, top: 0, visibility: "hidden" }}>
          <div className={styles.menu_head}>
            <span className={styles.avatar} data-large="" aria-hidden="true">{initial}</span>
            <span className={styles.text}>
              {/* 12/14 채채: 이름 옆에 직급(예: 홍길동 사원) */}
              <NameLine name={name} position={profile.position} />
              {profile.email && profile.email !== name && <span className={styles.detail}>{profile.email}</span>}
            </span>
          </div>
          <hr className={styles.menu_line} />
          <button type="button" role="menuitem" className={styles.menu_item}
            onClick={() => { close_menu(false); set_info_open(true); }}>
            <PersonIcon />
            내 정보
          </button>
          <button type="button" role="menuitem" className={styles.menu_item}
            onClick={() => { close_menu(false); set_password_open(true); }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="4" y="11" width="16" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
            비밀번호 바꾸기
          </button>
          <hr className={styles.menu_line} />
          <button type="button" role="menuitem" className={styles.menu_item} onClick={handle_sign_out} disabled={pending}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <path d="m16 17 5-5-5-5" />
              <path d="M21 12H9" />
            </svg>
            {pending ? "로그아웃 중…" : "로그아웃"}
          </button>
          {failed && <p className={styles.menu_error} role="alert">로그아웃 실패. 다시 시도</p>}
        </div>
      )}
      {info_open && (
        <MyInfoDialog profile={profile} on_close={() => { set_info_open(false); trigger.current?.focus(); }} />
      )}
      {password_open && (
        <PasswordDialog email={profile.email} on_close={() => { set_password_open(false); trigger.current?.focus(); }} />
      )}
    </div>
  );
}
