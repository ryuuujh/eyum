"use client";

// 로그인 화면 (12/11 채채 확정: 왼쪽은 캔버스 H-3b의 소개 판과 아래 카드 세 장, 오른쪽은 '로그인 H 색 1'의 로그인 칸과 이메일 저장).
// 팀 DB 설정이 있고 로그인하지 않았을 때 login_gate.tsx가 탭 화면 대신 보여 준다.
import Image from "next/image";
import { useState, type FormEvent, type ReactNode } from "react";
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
  const { sign_in } = useAccount();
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
        {message && <p className={styles.error} role="alert">{message}</p>}
        <button className={styles.submit} type="submit" disabled={submitting}>{submitting ? "로그인 중…" : "로그인"}</button>
        <p className={styles.help}>계정이 없나요? <strong>관리자에게 요청</strong></p>
      </form>
    </LoginFrame>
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
