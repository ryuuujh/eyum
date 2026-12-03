'use client';
// 12/3 화면 개편: 오른쪽 라벨 미리보기 시트. 점선 밑줄 문구에 마우스를 올리거나 눌러 초점을 주면 한국어 뜻이 보인다.
// 한국어 뜻은 초안 줄 단위 값(row.meaning)이다. 표시만 하며 초안 값은 바꾸지 않는다.
import type { DraftRow } from '../services/label_generator';
import type { review_nutrition_label } from '../services/nutrition_label';
import styles from '../../../app/labels/labels.module.css';

type Nutrition = ReturnType<typeof review_nutrition_label>;

function Term({ row }: { row: DraftRow }) {
  const tip_id = `label_tip_${row.key}`;
  return <span className={styles.term} tabIndex={0} aria-describedby={tip_id}>
    {row.text}
    <span id={tip_id} role="tooltip" lang="ko" className={styles.tip}>{row.meaning ?? '한국어 뜻 확인 필요'}</span>
  </span>;
}

// 12/3 PM 결정: 영양성분 줄은 제품 관리 영양값으로 만든 영양표를 시트 안에 그린다(국가별 기준 검증 전 · 검토용). 문구(row.text)는 바꾸지 않는다.
export function LabelSheet({ rows, country_code, nutrition }: { rows: DraftRow[]; country_code?: 'fr' | 'sg'; nutrition?: Nutrition | null }) {
  const placeholder = country_code === 'fr' ? '[À vérifier]' : '[Confirmation required]';
  const name = rows.find(row => row.key === 'product_name');
  // 12/3 PM: 수입자와 책임사업자가 같은 사업자면 라벨에 한 줄로 합쳐 보여 준다(화면 표시만, 초안·출력 데이터는 두 줄 그대로).
  const importer = rows.find(row => row.key === 'importer');
  const operator = rows.find(row => row.key === 'operator');
  const merged = Boolean(importer && operator && importer.text.trim() && importer.text === operator.text);
  return <div className={styles.sheet} lang={country_code === 'fr' ? 'fr' : 'en'}>
    {name && <p className={styles.sheet_name}>{name.text ? <Term row={name} /> : <span className={styles.sheet_pending}>{placeholder}</span>}</p>}
    {rows.filter(row => row.key !== 'product_name' && !(merged && row.key === 'operator')).map(row => row.key === 'nutrition' && nutrition && !row.text ? <div key={row.key} className={styles.sheet_nutrition}>
      <p><strong>{nutrition.title}</strong> <span className={styles.sheet_basis}>{nutrition.basis}</span> <span className={styles.sheet_review_tag} lang="ko">검토용</span></p>
      <table><tbody>{nutrition.rows.map(n => <tr key={n.key}><th scope="row">{n.name}</th><td>{n.value ?? placeholder}</td></tr>)}</tbody></table>
    </div> : <p key={row.key} className={styles.sheet_line}>
      <strong>{merged && row.key === 'importer' && operator ? `${row.title} / ${operator.title}` : row.title}:</strong> {row.text ? <Term row={row} /> : <span className={styles.sheet_pending}>{placeholder}</span>}
    </p>)}
  </div>;
}
