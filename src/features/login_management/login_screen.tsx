"use client";

// 로그인 화면 (12/11 채채 확정: 왼쪽은 캔버스 H-3b의 소개 판과 아래 카드 세 장, 오른쪽은 '로그인 H 색 1'의 로그인 칸과 이메일 저장).
// 팀 DB 설정이 있고 로그인하지 않았을 때 login_gate.tsx가 탭 화면 대신 보여 준다.
import Image from "next/image";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { forget_last_account, read_last_account, remember_last_account, useAccount } from "./account_session";
import styles from "./login_screen.module.css";

const steps = [
  { tag: "01 · PRODUCT", title: "제품 정보 등록" },
  { tag: "02 · COMPLIANCE", title: "규제와 라벨 검토" },
  { tag: "03 · DOCUMENTS", title: "선적 서류와 CoA" },
];

function BrandMark() {
  return <Image className={styles.brand} src="/images/eyum_wordmark.png" alt="E:YUM" width={376} height={96} priority />;
}

/** 왼쪽 소개 판과 오른쪽 칸의 틀. 로그인 칸 · 확인 실패 화면이 같이 쓴다 */
export function LoginFrame({ children }: { children: ReactNode }) {
  return (
    <div className={styles.page}>
      <div className={styles.board}>
        <aside className={styles.intro} aria-label="서비스 소개">
          <BrandMark />
          <div className={styles.intro_body}>
            <span className={styles.intro_tag}>HYEYUM Export Workspace</span>
            <p className={styles.intro_title}>수출의 모든 단계를<br />하나의 흐름으로</p>
            <p className={styles.intro_text}>제품 등록부터 규제 검토, 라벨, 선적 서류, CoA 번역까지.<br />한 번 입력한 정보가 모든 단계로 이어집니다.</p>
          </div>
          <ol className={styles.steps}>
            {steps.map((step) => (
              <li key={step.tag}><span>{step.tag}</span><strong>{step.title}</strong></li>
            ))}
          </ol>
        </aside>
        <main className={styles.side}>
          <div className={styles.side_brand}><BrandMark /></div>
          <section className={styles.form_box}>{children}</section>
          <p className={styles.foot}>HYEYUM 팀 전용</p>
        </main>
      </div>
    </div>
  );
}

export function LoginScreen() {
  const { sign_in, access_denied } = useAccount();
  // 이 화면은 브라우저에서만 그려진다(서버가 그릴 때는 login_gate가 확인 중 화면을 보여 줌). 저장된 이메일은 처음 한 번 읽는다.
  const [saved_email] = useState(() => read_last_account()?.email ?? "");
  const [show_password, set_show_password] = useState(false);
  const [submitting, set_submitting] = useState(false);
  const [message, set_message] = useState("");

  async function submit_login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const fields = new FormData(event.currentTarget);
    const email = String(fields.get("email") ?? "").trim();
    const password = String(fields.get("password") ?? "");
    const save_email = fields.get("save_email") === "on";
    if (!email || !password) { set_message("이메일과 비밀번호 입력 필요"); return; }
    set_message("");
    set_submitting(true);
    try {
      await sign_in(email, password);
      if (save_email) remember_last_account(email); else forget_last_account();
    } catch (error) {
      const wrong = (error as { code?: string } | null)?.code === "invalid_credentials";
      set_message(wrong ? "이메일 또는 비밀번호가 맞지 않음" : "로그인 실패. 네트워크 연결 확인");
      set_submitting(false);
    }
  }

  return (
    <LoginFrame>
      <div className={styles.heading}>
        <h1>로그인</h1>
        <p>팀 계정 이메일과 비밀번호</p>
      </div>
      <form className={styles.form} onSubmit={submit_login} method="post" aria-busy={submitting} noValidate>
        <label className={styles.field}>
          이메일
          <input type="email" name="email" autoComplete="username" placeholder="이메일 주소" defaultValue={saved_email}
            required readOnly={submitting} autoFocus={!saved_email} />
        </label>
        <label className={styles.field}>
          비밀번호
          <span className={styles.password_box}>
            <input type={show_password ? "text" : "password"} name="password" autoComplete="current-password" placeholder="비밀번호"
              required readOnly={submitting} autoFocus={Boolean(saved_email)} />
            <button type="button" className={styles.eye} aria-pressed={show_password}
              aria-label={show_password ? "비밀번호 숨기기" : "비밀번호 보기"} title={show_password ? "비밀번호 숨기기" : "비밀번호 보기"}
              onClick={() => set_show_password(!show_password)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
                <circle cx="12" cy="12" r="3" />
                {show_password && <path d="M4 4l16 16" />}
              </svg>
            </button>
          </span>
        </label>
        <div className={styles.options}>
          <label className={styles.check}>
            <input type="checkbox" name="save_email" defaultChecked={Boolean(saved_email)} disabled={submitting} />
            이메일 저장
          </label>
          <span>비밀번호 분실 시 관리자 문의</span>
        </div>
        {(message || access_denied) && (
          <p className={styles.error} role="alert">{message || "시연용으로 지정된 계정으로 로그인해 주세요."}</p>
        )}
        <button className={styles.submit} type="submit" disabled={submitting}>{submitting ? "로그인 중…" : "로그인"}</button>
        <p className={styles.help}>계정이 없나요? <strong>관리자에게 요청</strong></p>
      </form>
    </LoginFrame>
  );
}

/** 탭 화면을 가려 둔 채 띄우는 화면(확인 중 · 확인 실패)의 틀 (12/11 PR #58 리뷰).
 *  탭에 열려 있던 팝업(<dialog> showModal, 예: 비밀번호 바꾸기)은 화면 맨 위 층을 잡고 그 밖을 누르지 못하게 한다.
 *  그래서 이 화면도 맨 위 층에 더 늦게 올려 [다시 시도]를 누를 수 있게 한다. 이 틀이 사라지면 앞 팝업은 내용 그대로 다시 쓰인다. */
export function LoginCover({ children }: { children: ReactNode }) {
  const cover = useRef<HTMLDialogElement>(null);
  const mounted = useRef(false);
  useEffect(() => {
    const dialog = cover.current;
    if (!dialog) return;
    mounted.current = true;
    if (!dialog.open) dialog.showModal();
    // Esc로는 닫지 않는다. Esc를 연달아 누르면 브라우저가 이 틀을 억지로 닫고 그 아래 탭의 팝업까지 닫아 입력이 사라지므로, 이 틀이 떠 있는 동안에는 Esc 자체를 막는다.
    const block_escape = (event: KeyboardEvent) => { if (event.key === "Escape") event.preventDefault(); };
    window.addEventListener("keydown", block_escape, true);
    return () => {
      mounted.current = false;
      window.removeEventListener("keydown", block_escape, true);
      if (dialog.open) dialog.close();
    };
  }, []);
  // closedby="none": Esc · 바깥 클릭으로 닫히지 않게 하는 브라우저 속성. 그래도 닫히면 탭 화면이 가려진 채 빈 화면이 되므로 다시 띄운다.
  return (
    <dialog ref={cover} className={styles.cover} aria-label="로그인 상태 확인" {...{ closedby: "none" }} onCancel={(event) => event.preventDefault()}
      onClose={() => { if (mounted.current && cover.current && !cover.current.open) cover.current.showModal(); }}>
      {children}
    </dialog>
  );
}

/** 로그인 상태를 확인하는 짧은 동안의 화면. 이미 로그인한 사람에게 소개 판이 번쩍이지 않게 로고만 둔다 */
export function LoginChecking() {
  return (
    <div className={styles.checking} role="status" aria-label="로그인 상태 확인 중">
      <BrandMark />
    </div>
  );
}

/** on_retry는 화면을 새로 고치지 않고 다시 확인한다(작성 중이던 내용 보존). 확인 중에는 login_gate가 확인 중 화면으로 바꾼다 */
export function LoginCheckFailed({ on_retry }: { on_retry: () => void }) {
  return (
    <LoginFrame>
      <div className={styles.heading}>
        <h1>로그인 상태 확인 실패</h1>
        <p role="alert">잠시 후 다시 시도</p>
      </div>
      <div className={styles.form}>
        <button className={styles.submit} type="button" onClick={on_retry}>다시 시도</button>
      </div>
    </LoginFrame>
  );
}
