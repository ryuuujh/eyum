// 작은 국기 (캘린더 공휴일 표시용).
// Windows 브라우저는 국기 이모지(🇸🇬)를 그리지 못하고 'SG' 글자로 보여 주므로, 국기를 직접 그린다.
import styles from "../../app/home.module.css";

/** 싱가포르 국기의 별 5개 (초승달 오른쪽에 오각형으로) */
function stars() {
  const cx = 8.4;
  const cy = 4.1;
  const r = 1.55;
  return Array.from({ length: 5 }, (_, index) => {
    const angle = (-90 + index * 72) * (Math.PI / 180);
    return <circle key={index} cx={cx + r * Math.cos(angle)} cy={cy + r * Math.sin(angle)} r={0.42} fill="#fff" />;
  });
}

/** 태극기의 괘 하나 (막대 3개, 작은 크기라 끊긴 막대는 생략) — 대각선에 수직으로 */
function trigram(cx: number, cy: number, angle: number) {
  return (
    <g transform={`rotate(${angle} ${cx} ${cy})`} fill="#000">
      <rect x={cx - 1.2} y={cy - 0.95} width={2.4} height={0.42} />
      <rect x={cx - 1.2} y={cy - 0.21} width={2.4} height={0.42} />
      <rect x={cx - 1.2} y={cy + 0.53} width={2.4} height={0.42} />
    </g>
  );
}

export function CountryFlag({ code }: { code: string }) {
  if (code === "KR") {
    // 태극기: 흰 바탕, 가운데 태극(위 빨강·아래 파랑, 대각선으로 기울임), 네 모서리 괘
    return (
      <svg className={styles.country_flag} viewBox="0 0 18 12" aria-hidden="true">
        <rect width="18" height="12" fill="#fff" />
        <g transform="rotate(33.69 9 6)">
          <path d="M6 6a3 3 0 0 1 6 0z" fill="#cd2e3a" />
          <path d="M6 6a3 3 0 0 0 6 0z" fill="#0047a0" />
          <circle cx="7.5" cy="6" r="1.5" fill="#cd2e3a" />
          <circle cx="10.5" cy="6" r="1.5" fill="#0047a0" />
        </g>
        {trigram(3.9, 2.6, -56.31)}
        {trigram(14.1, 9.4, -56.31)}
        {trigram(14.1, 2.6, 56.31)}
        {trigram(3.9, 9.4, 56.31)}
      </svg>
    );
  }
  if (code === "FR") {
    return (
      <svg className={styles.country_flag} viewBox="0 0 18 12" aria-hidden="true">
        <rect width="6" height="12" fill="#0055a4" />
        <rect x="6" width="6" height="12" fill="#fff" />
        <rect x="12" width="6" height="12" fill="#ef4135" />
      </svg>
    );
  }
  if (code === "SG") {
    return (
      <svg className={styles.country_flag} viewBox="0 0 18 12" aria-hidden="true">
        <rect width="18" height="6" fill="#ef3340" />
        <rect y="6" width="18" height="6" fill="#fff" />
        <circle cx="5" cy="3.1" r="2.3" fill="#fff" />
        <circle cx="5.9" cy="3.1" r="2.15" fill="#ef3340" />
        {stars()}
      </svg>
    );
  }
  // 그림이 없는 국가는 코드 글자
  return <span className={styles.holiday_flag}>{code}</span>;
}
