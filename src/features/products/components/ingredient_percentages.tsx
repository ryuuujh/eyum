import { useMemo, useState } from 'react';
import { cx, ui } from '@/components/ui';
import { parse_ingredients, type CompForm } from '../form';
import { percentage_rows, valid_percentage, type PercentageInput, type PercentageInputs } from '../ingredient_percentages';

type Props = {
  comp: CompForm;
  shared: boolean;
  onChange: (values: PercentageInputs) => void;
};

export function IngredientPercentages({ comp, shared, onChange }: Props) {
  const rows = useMemo(() => percentage_rows(parse_ingredients(comp.ingredients, comp.id, [])), [comp.id, comp.ingredients]);
  const entries = comp.ingredient_percentages ?? {};
  const current = new Set(rows.map(row => row.key));
  const missing = Object.entries(entries).filter(([key]) => !current.has(key));
  const [expanded, setExpanded] = useState(false);
  if (!rows.length && !missing.length) return null;
  const filled = rows.filter(({key}) => valid_percentage(entries[key])).length;
  const shared_whole = shared && Object.values(entries).some(entry => entry.basis === '완제품 기준');
  const invalid = shared_whole || Object.keys(entries).length !== filled;
  const change = (key: string, entry?: PercentageInput) => {
    const next = { ...entries };
    if (entry && (entry.value.trim() || entry.basis)) next[key] = entry;
    else delete next[key];
    setExpanded(true);
    onChange(next);
  };
  return <section className={cx('mt-2 rounded-md border border-slate-200 px-3 py-2')}>
    <button type="button" aria-expanded={expanded || invalid} className={cx('flex w-full items-center gap-2 text-left text-xs font-semibold text-slate-700')}
      onClick={() => setExpanded(!expanded)}>
      <span aria-hidden>{expanded || invalid ? '▾' : '▸'}</span>
      원재료 표시 함량
      <span className={cx(invalid ? 'text-amber-700' : 'font-normal text-slate-500')}>{invalid ? '입력 확인 필요' : filled ? filled + '개 등록' : '선택 입력'}</span>
    </button>
    {(expanded || invalid) && <div className={cx('mt-2 space-y-2 text-xs text-slate-600')}>
      <p>포장에 표시한 함량만 입력하세요. 표시가 없는 원료는 비워 두세요.</p>
      {shared && <p className={cx('text-amber-800')}>다른 제품과 함께 쓰는 구성품에는 구성품 기준만 입력할 수 있습니다. 완제품 기준은 새 구성품으로 따로 등록하세요.</p>}
      {shared_whole && <p role="alert" className={cx('text-amber-900')}>기존 완제품 기준 함량은 라벨에 전달하지 않습니다. 근거를 확인한 뒤 수정하거나 직접 지우세요. 변경하면 함께 쓰는 모든 제품에 반영됩니다.</p>}
      {missing.map(([key, entry]) => <div key={key} className={cx('rounded bg-amber-50 p-2 text-amber-900')}>
        <p>원료가 바뀌었습니다. 이전 값 {entry.label} {entry.value}% {entry.basis}을 확인하고 필요한 원료에 다시 입력하세요.</p>
        <button type="button" className={cx('mt-1 font-semibold underline')} onClick={() => change(key)}>이전 값 지우기</button>
      </div>)}
      {rows.map(({key, label}) => {
        const entry = entries[key] ?? { label, value: '', basis: '' };
        const bad = !!entries[key] && !valid_percentage(entry);
        return <div key={key} className={cx('flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2')}>
          <span className={cx('min-w-0 flex-1 basis-32 break-words')}>{label}</span>
          <label className={cx('flex items-center gap-1')}>
            <input aria-label={label + ' 표시 함량(%)'} inputMode="decimal" value={entry.value}
              className={cx(ui.input)} style={{width:'5.25rem', padding:'0.3rem 0.5rem', fontSize:13}}
              onChange={e => change(key, { ...entry, label, value: e.target.value })} />%
          </label>
          <select className={cx(ui.input)} style={{width:'auto', padding:'0.3rem 0.5rem', fontSize:13}}
            aria-label={label + ' 표시 함량 기준'} value={entry.basis}
            onChange={e => change(key, { ...entry, label, basis: e.target.value as PercentageInput['basis'] })}>
            <option value="">기준 선택</option>
            <option>구성품 기준</option>
            <option disabled={shared}>완제품 기준</option>
          </select>
          <button type="button" aria-label={label + ' 함량 지우기'} className={cx('text-slate-600 underline disabled:opacity-40')}
            disabled={!entries[key]} onClick={() => change(key)}>지우기</button>
          {bad && <span className={cx('w-full text-amber-800')}>0보다 크고 100 이하인 수치와 기준을 모두 입력하세요.</span>}
        </div>;
      })}
    </div>}
  </section>;
}
