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

export function CountryFlag({ code }: { code: string }) {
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
