"use client";

// 현지 시각 안내 한 줄(상자 없이 회색 글자, 시계·날짜·시각만 초록): [시계] 싱가포르 날짜 기준 · 현재 12월 7일 (월) 10:22 · 한국보다 1시간 느림
// 일정 등록 창(현지 시간 체크 아래)과 국가 추가 창(국가·지역을 고른 뒤)이 함께 쓴다. 문구는 명사로 끝낸다.
// 현지 날짜도 함께 보여 준다: 한국과 현지 날짜가 다를 때(한국 8일 오전 = 미국 7일 저녁) 날짜를 하루 틀리게 넣거나 읽지 않게
import styles from "../../app/home.module.css";
import { date_key_in_zone, diff_from_seoul, format_clock, format_date_ko } from "./home_time";

export function LocalNow({ zone, basis, at }: { zone: string; /** 앞에 붙는 기준 문구 (예: '싱가포르 날짜 기준') */ basis?: string; at?: Date }) {
  const now = at ?? new Date();
  const date = format_date_ko(date_key_in_zone(now, zone));
  // 화면에서는 '서울' 대신 '한국' (시각 띠의 시간대 이름과 달리 이용자에게 익숙한 말)
  const diff = diff_from_seoul(zone, now).replace("서울", "한국");
  return (
    <p className={styles.local_now}>
      <svg className={styles.local_now_icon} viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M8 4.75V8l2.25 1.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {basis && (
        <>
          <span>{basis}</span>
          <span className={styles.local_now_sep} aria-hidden="true" />
        </>
      )}
      <span>
        현재 <strong className={styles.local_now_time}>
          {`${date} ${format_clock(now, zone)}`}
        </strong>
      </span>
      <span className={styles.local_now_sep} aria-hidden="true" />
      <span>{diff}</span>
    </p>
  );
}
