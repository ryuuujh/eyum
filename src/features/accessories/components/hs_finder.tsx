'use client';
// 부속물품 HS 찾기 (Claude, 11/28 캔버스 E-1 ~ E-3)
// E-1 이름만 → 후보(이유 두 줄 · 근거 카드) / E-2 못 찾으면 재질 · 용도 고르기 / E-3 그래도 없으면 AI에게 보낼 내용
// 새 부속물품이면 고른 후보로 등록(또는 HS 보류로 등록), 이미 있는 옵션이면 그 옵션에 확정(또는 보류).
import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { cx, ui } from '@/components/ui';
import { AiBusy } from '@/components/ui/kit';
import { format_hs_code } from '@/features/products/hs_format';
import { accessory_hs_ai_opinion, ask_ai_hs, preview_accessory_hs, save_accessory_hs, type Pick } from '../actions';
import { account_access_token, useAccount } from '@/features/login_management/account_session';
import { evidence_links, MATERIALS, PURPOSES, reasons_of, split_label, type HsHit, type HsPreview, type HsQuery } from '../hs_reasons';

type Target = { id: string; optionId: string; name: string; material: string; purpose: string; hs6?: string | null; hsk10?: string | null; state?: string };
type Step = 'name' | 'results' | 'attr' | 'ai';

function Pills({ label, items, value, onChange }: { label: string; items: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className={cx("mt-3")}>
      <div className={cx(ui.label)}>{label}</div>
      <div className={cx("flex flex-wrap gap-2")}>
        {items.map((v) => (
          <button key={v} type="button" onClick={() => onChange(value === v ? '' : v)}
            className={cx(`rounded-full border px-3 py-1 text-sm ${value === v ? 'border-primary bg-primary_tint font-semibold text-primary' : 'border-slate-300 bg-white text-slate-700 hover:border-primary'}`)}>{v}</button>
        ))}
      </div>
    </div>
  );
}

export function HsFinder({ target }: { target?: Target }) {
  const router = useRouter();
  const [name, setName] = useState(target?.name ?? '');
  const [material, setMaterial] = useState(target?.material ?? '');
  const [purpose, setPurpose] = useState(target?.purpose ?? '');
  const [answers, setAnswers] = useState<string[]>([]);
  // 12/10 채채: 재질 질문에서 고른 답(예: 뱃지 → 금속)을 그대로 옵션 재질로 남긴다 (엔진 안쪽 이름 '폴리프로필렌' 등 대신)
  const [picked_material, setPickedMaterial] = useState('');
  const [free, setFree] = useState('');
  const [step, setStep] = useState<Step>('name');
  const [hits, setHits] = useState<HsHit[]>([]);
  const [meta, setMeta] = useState<Omit<HsPreview, 'hits'>>({ question: null, broker: null, material_used: null, use_used: null });
  const [by_attr, setByAttr] = useState(false);
  const [sel, setSel] = useState(0);
  const [all_hits, setAllHits] = useState(false);
  // 12/9 채채: '확인한 사람'은 로그인한 계정 이름이 미리 채워지고 고칠 수만 있게 (예전엔 브라우저에 마지막 이름을 기억해 계정을 바꿔도 남았음)
  const { profile } = useAccount();
  const [by_input, setBy] = useState<string | null>(null);
  const by = by_input ?? (profile && profile.name !== '사용자' ? profile.name : '');
  const [ai, setAi] = useState({ shape: '', description: '' });
  const [message, setMessage] = useState('');
  // AI 의견 (12/8 채채): 필수 질문이 끝나 후보가 정해지면 자동으로 한 번 받는다. 후보 순서는 바꾸지 않고, 다시 찾으면 지운다.
  // 후보는 먼저 보여 주고 의견은 뒤에 붙는다(화면을 막지 않음). 늦게 온 옛 답은 버린다(opinion_seq)
  const [opinion_busy, setOpinionBusy] = useState(false);
  const [opinion_msg, setOpinionMsg] = useState('');
  const opinion_seq = useRef(0);
  // [AI 의견 다시 받기]: 같은 내용으로 다시 물으면 같은 답이라, 더 알려 줄 특징을 적게 한다
  const [extra, setExtra] = useState('');
  const [show_extra, setShowExtra] = useState(false); // 12/10 채채: 특징 칸은 '맞는 후보가 없습니다'를 누른 뒤에만
  const [opinion, setOpinion] = useState<{ hsk10: string; reason: string } | null>(null);
  const [pending, start] = useTransition();

  const q = (attrs: boolean, m = material, p = purpose, a = answers): HsQuery => ({ name, ...(attrs ? { material: m, purpose: p } : {}), ...(a.length ? { answers: a } : {}) });
  const fetch_opinion = (query: HsQuery, more = '') => {
    const n = ++opinion_seq.current;
    setOpinionBusy(true); setOpinionMsg('');
    account_access_token().catch(() => undefined)
      .then((token) => accessory_hs_ai_opinion(query, more, token))
      .then((r) => { if (n !== opinion_seq.current) return; if (r.ok) setOpinion({ hsk10: r.hsk10, reason: r.reason }); else { setOpinion(null); setOpinionMsg(r.message); } })
      .catch(() => { if (n === opinion_seq.current) setOpinionMsg('AI 의견을 받지 못함. 후보는 그대로이니 근거를 보고 고르기.'); })
      .finally(() => { if (n === opinion_seq.current) setOpinionBusy(false); });
  };
  const search = (attrs: boolean, m = material, p = purpose, a = answers) => start(async () => {
    setMessage(''); setOpinion(null); setOpinionMsg(''); setOpinionBusy(false); setExtra(''); opinion_seq.current += 1;
    try {
      const r = await preview_accessory_hs(q(attrs, m, p, a), await account_access_token().catch(() => undefined));
      if (r.blocked) { setHits([]); setMessage(r.blocked); return; }
      // 12/14: 같은 코드가 두 번 오면(검색 경로가 달라 겹침) 앞의 것만 둔다 — 화면 중복·React key 경고 방지
      const found = (r.hits ?? []).filter((h, i, all) => all.findIndex((o) => o.hs6 === h.hs6 && o.hsk10 === h.hsk10) === i);
      setHits(found); setMeta({ question: r.question ?? null, broker: r.broker ?? null, material_used: r.material_used ?? null, use_used: r.use_used ?? null, ai_ready: !!r.ai_ready });
      // 먼저 답해야 하는 질문이 있으면 후보를 미리 고르지 않는다 (PR #12 리뷰 4)
      setSel(r.question?.required ? -1 : 0); setShowExtra(false); setByAttr(attrs);
      setStep(found.length || r.question ? 'results' : attrs ? 'ai' : 'attr');
      if (r.ai_ready && !r.question?.required && found.filter((h) => h.hsk10).length >= 2) fetch_opinion(q(attrs, m, p, a));
    } catch { setMessage('후보를 찾지 못함. 공식 HS 코드표가 들어 있는지 확인 필요.'); }
  });
  // 처음 [HS 찾기]로 들어온 옵션은 바로 찾는다
  useEffect(() => { if (target) search(!!(target.material || target.purpose)); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const finish = (pick: Pick) => start(async () => {
    setMessage('');
    if (pick && meta.question?.required) {
      setMessage('필수 질문에 답한 뒤 HS를 확정 필요. 답을 모르면 HS를 보류할 수 있음.');
      return;
    }
    try {
      // 질문에 답해서 정해진 재질 · 용도도 옵션에 남긴다 (PR #12 리뷰 4)
      const base = q(by_attr || step === 'ai');
      const qq: HsQuery = answers.length ? { ...base, material: base.material || material || picked_material || meta.material_used || '', purpose: base.purpose || purpose || meta.use_used || '' } : base;
      const token = await account_access_token().catch(() => undefined);
      const result = await save_accessory_hs(qq, pick, target ? { id: target.id, option_id: target.optionId, base: { material: target.material, purpose: target.purpose, name: target.name, hs6: target.hs6 ?? null, hsk10: target.hsk10 ?? null, state: target.state } } : undefined, token);
      if (!result.ok) { setMessage(result.message); return; }
      // 12/7 채채: HS를 고른 뒤 중량도 받는다 (PL이 가져감). 12/13: 개당 순중량 · 원산지
      router.push(`/products/accessories/${result.id}?weights=1#weights`);
    } catch { setMessage('저장됐는지 확인 못 함, 부속물품 목록에서 확인 필요'); }
  });

  const cur: HsHit | undefined = sel >= 0 ? hits[sel] : undefined;
  // 엔진이 물품 종류를 알아보면 그 물품에 쓰이는 재질만 보여 준다 (예: 에코백 → 면 · 폴리에스테르 · 부직포…)
  const choices = hits.find((h) => h.choices?.length)?.choices ?? null;
  const material_items = choices ? (material && !choices.includes(material) ? [...choices, material] : choices) : MATERIALS;
  const engine = hits.find((h) => h.source === 'engine' && (h.why?.length || h.item_cases?.length));
  // 품목마다 결정 질문 하나 (12/1 채채): 버튼으로 고르고, 없으면 직접 입력. 고른 답은 차례로 쌓여 다시 찾는다
  const question = meta.question;
  const can_extra = meta.ai_ready && !question?.required && hits.filter((h) => h.hsk10).length >= 2;
  const broker = meta.broker;
  const answer = (v: string) => { const a = [...answers.filter((x) => x !== '모르겠음'), v.trim()]; setAnswers(a); if (/재질/.test(meta.question?.text ?? '') && v.trim() && v.trim() !== '모르겠음') setPickedMaterial(v.trim()); setFree(''); search(by_attr, material, purpose, a); };
  const why = cur ? reasons_of(cur, q(by_attr), by_attr) : null;
  const trusted = cur?.source === 'hyeyum_library';
  const ask_opinion = () => fetch_opinion(q(by_attr), extra);
  // 확정 기록에 AI 의견이 고른 코드와 같았는지 남긴다
  const opinion_note = !opinion || !cur ? [] : [cur.hsk10 === opinion.hsk10 ? 'AI 의견도 이 코드' : `AI 의견은 다른 코드(${format_hs_code(opinion.hsk10)})`];
  const hold_label = target ? 'HS 보류' : 'HS 보류하고 등록';

  return (
    <div className={cx("mt-4")}>
      {/* 물품 이름 (새 등록일 때만 고칠 수 있음) */}
      <div className={cx(ui.card)}>
        <div className={cx("flex flex-wrap items-end gap-3")}>
          <label className={cx("block min-w-0 flex-1")}>
            <span className={cx(`block ${ui.label}`)}>물품 이름</span>
            <input className={cx(ui.input)} value={name} disabled={!!target} placeholder="예: 제품 카탈로그, 에코백, 키링"
              onChange={(e) => { setName(e.target.value); setStep('name'); setAnswers([]); setPickedMaterial(''); }} onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) search(false); }} />
          </label>
          {!target && <button className={cx(ui.btnPrimary)} disabled={pending || !name.trim()} onClick={() => search(false)}>HS 찾기</button>}
          {pending && step === 'name' && <span style={{ marginBottom: 10 }}><AiBusy text="HS 후보 찾는 중" /></span>}
        </div>
      </div>

      {step === 'attr' && (
        <div className={cx(`mt-4 ${ui.card}`)}>
          <h2 className={cx("text-base font-bold")}>코드표에서 못 찾음: &ldquo;{name}&rdquo;</h2>
          <p className={cx("mt-1 text-sm text-slate-600")}>코드표에는 다른 말로 적혀 있을 수 있음. 재질과 용도를 고르면 그걸로 다시 찾음.</p>
          <Pills label="재질" items={material_items} value={material} onChange={setMaterial} />
          <Pills label="용도" items={PURPOSES} value={purpose} onChange={setPurpose} />
          <div className={cx("mt-4 flex justify-end gap-2")}>
            {pending && <span style={{ alignSelf: 'center', marginRight: 4 }}><AiBusy text="HS 후보 찾는 중" /></span>}
            <button className={cx(ui.btnSecondary)} disabled={pending} onClick={() => finish(null)}>{hold_label}</button>
            <button className={cx(ui.btnPrimary)} disabled={pending || (!material && !purpose)} onClick={() => search(true)}>다시 찾기</button>
          </div>
        </div>
      )}

      {step === 'ai' && (
        <div className={cx(`mt-4 ${ui.card}`)}>
          <h2 className={cx("text-base font-bold")}>재질과 용도로도 맞는 후보가 없음</h2>
          <p className={cx("mt-1 text-sm text-slate-600")}>아래 내용을 AI에게 보내 후보 받기 (보내기 전에 고쳐도 됨)</p>
          <div className={cx("mt-4 grid gap-x-6 gap-y-3 lg:grid-cols-2")}>
            {([['물품 이름', name, setName], ['재질', material, setMaterial], ['용도', purpose, setPurpose]] as const).map(([l, v, set]) => (
              <label key={l} className={cx("block")}><span className={cx(`block ${ui.label}`)}>{l}</span><input className={cx(ui.input)} value={v} onChange={(e) => set(e.target.value)} /></label>
            ))}
            <label className={cx("block")}><span className={cx(`block ${ui.label}`)}>모양 · 크기 <span className={cx("font-normal text-slate-400")}>(선택)</span></span>
              <input className={cx(ui.input)} value={ai.shape} placeholder="예: 지름 4cm 원형, 고리 달림" onChange={(e) => setAi({ ...ai, shape: e.target.value })} /></label>
            <label className={cx("block lg:col-span-2")}><span className={cx(`block ${ui.label}`)}>더 알릴 것 <span className={cx("font-normal text-slate-400")}>(선택)</span></span>
              <textarea rows={2} className={cx(ui.input)} value={ai.description} placeholder="예: 제품 로고 인쇄, 판매하지 않고 무료로 나눠 줌" onChange={(e) => setAi({ ...ai, description: e.target.value })} /></label>
          </div>
          <div className={cx("mt-4 flex justify-end gap-2")}>
            <button className={cx(ui.btnSecondary)} disabled={pending} onClick={() => finish(null)}>{hold_label}</button>
            <button className={cx(ui.btnPrimary)} disabled={pending || !name.trim()}
              onClick={() => start(async () => { const r = await ask_ai_hs({ item_name: name, material, purpose, shape: ai.shape, description: ai.description }); setMessage(r.message); })}>AI 후보 받기</button>
          </div>
        </div>
      )}

      {step === 'results' && (
        <div className={cx("mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]")}>
          <div className={cx(ui.card)}>
            <h2 className={cx("text-base font-bold")}>HS 후보 {hits.length}개 <span className={cx("ml-1 text-sm font-normal text-slate-500")}>{by_attr ? `재질 · 용도(${[material, purpose].filter(Boolean).join(' · ')})로 찾음` : '이름으로 찾음'}</span></h2>
            {(question || answers.length > 0) && (
              <div className={cx(`mt-2 rounded-md px-3 py-2 text-sm ${question?.required ? 'bg-amber-50 text-amber-900' : 'bg-slate-50 text-slate-700 ring-1 ring-slate-200'}`)}>
                {answers.length > 0 && (
                  <div className={cx("mb-1 flex flex-wrap items-center gap-2 text-xs")}>
                    <span className={cx("text-slate-500")}>고른 답</span>
                    {answers.map((a, i) => <span key={`${i}${a}`} className={cx("rounded-full bg-primary_tint px-2.5 py-0.5 font-semibold text-primary")}>{a}</span>)}
                    <button type="button" className={cx(ui.btnSmallSecondary)} disabled={pending} onClick={() => { setAnswers([]); setPickedMaterial(''); search(by_attr, material, purpose, []); }}>다시 고르기</button>
                  </div>
                )}
                {question && (<>
                  <p><b>{question.required ? '먼저 답하기' : '더 정확하게'}</b> · {question.text}</p>
                  {question.unknown
                    ? <p className={cx("mt-1")}><b>&lsquo;모르겠음&rsquo;을 고름.</b> 이 답에 따라 코드가 달라져서 1위를 정하지 않았음. 지금은 HS를 보류해 두고, 제조사나 수출신고를 맡기는 포워더, 관세사에게 확인한 뒤 다시 찾아 답을 고르기.</p>
                    : question.required && <p className={cx("mt-1")}>답을 고른 뒤 HS를 확정할 수 있음. 답을 모르면 &lsquo;모르겠음&rsquo;을 누르기.</p>}
                  {question.options.length > 0 && (
                    <div className={cx("mt-2 flex flex-wrap gap-2")}>
                      {question.options.map((o) => (
                        <button key={o} type="button" disabled={pending} onClick={() => answer(o)}
                          className={cx("rounded-full border border-slate-300 bg-white px-3 py-1 text-sm text-slate-700 hover:border-primary hover:text-primary")}>{o}</button>
                      ))}
                    </div>
                  )}
                  {question.free && (
                    <div className={cx("mt-2 flex flex-wrap items-center gap-2")}>
                      <input className={cx(`${ui.input} max-w-xs`)} value={free} placeholder={question.options.length ? '해당하는 게 없으면 직접 적기' : /크기|용량|수치/.test(question.text) ? '예: 32×40×12' : /재질/.test(question.text) ? '예: 종이, 플라스틱, 면' : '예: 손에 들고 쓰는 선풍기 · 나눠 주는 판촉물'}
                        onChange={(e) => setFree(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && free.trim()) answer(free); }} />
                      <button type="button" className={cx(ui.btnSecondary)} disabled={pending || !free.trim()} onClick={() => answer(free)}>이 답으로 다시 찾기</button>
                    </div>
                  )}
                </>)}
              </div>
            )}
            {engine && (
              <div className={cx("mt-2 rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-700 ring-1 ring-slate-200")}>
                <b className={cx("block text-slate-800")}>고른 근거</b>
                <ul className={cx("mt-1 list-disc pl-5 text-xs leading-relaxed")}>{(engine.why ?? []).map((l) => <li key={l} className={cx(l.startsWith('주의') ? 'font-semibold text-amber-700' : '')}>{l}</li>)}</ul>
                {!!engine.item_cases?.length && (
                  <div className={cx("mt-2")}>
                    <b className={cx("block text-xs text-slate-800")}>관세청 결정 사례: {engine.item_word}</b>
                    {/* 12/14 22차: 표 머리 줄 추가, 줄 높이 줄임, 코드는 본문 글씨체(숫자 폭 고정) */}
                    <table className={cx("mt-1 w-full text-xs")} style={{ borderCollapse: 'collapse', background: '#fff', borderRadius: 10, overflow: 'hidden' }}>
                      <thead><tr style={{ background: '#f1f2f1', color: '#5d6461', textAlign: 'left' }}>
                        <th scope="col" style={{ padding: '6px 12px', fontWeight: 600, whiteSpace: 'nowrap' }}>HS 코드</th>
                        <th scope="col" style={{ padding: '6px 12px', fontWeight: 600, whiteSpace: 'nowrap' }}>사례 수</th>
                        <th scope="col" style={{ padding: '6px 12px', fontWeight: 600 }}>결정 사례 품명</th>
                      </tr></thead><tbody>
                      {engine.item_cases.map((g) => {
                        const at = hits.findIndex((h) => h.hsk10 === g.hsk10);
                        return (
                          <tr key={g.hsk10} className={cx("border-t border-slate-200 align-top")}>
                            <td className={cx("whitespace-nowrap")} style={{ padding: '7px 12px', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{at >= 0
                              ? <button type="button" disabled={question?.required} className={cx("text-primary hover:underline")} onClick={() => setSel(at)}>{format_hs_code(g.hsk10)}</button>
                              : format_hs_code(g.hsk10)}</td>
                            <td className={cx("whitespace-nowrap text-slate-500")} style={{ padding: '7px 12px' }}>{g.count}건</td>
                            <td className={cx("text-slate-600")} style={{ padding: '7px 12px' }}>{g.examples.map((e) => e.name).join(' · ')}{at < 0 && <span className={cx("ml-1 text-slate-400")}>{g.active === false ? '(지금 코드표에 없는 옛 코드)' : '(후보에 없음)'}</span>}</td>
                          </tr>
                        );
                      })}
                    </tbody></table>
                  </div>
                )}
              </div>
            )}
            {/* 12/8 채채: AI가 맨 위 후보와 다른 코드를 고르면 후보 위에 알린다. 순서는 바꾸지 않는다 */}
            {(() => {
              const at = opinion ? hits.findIndex((h) => h.hsk10 === opinion.hsk10) : -1;
              if (!opinion || at <= 0 || question?.required) return null;
              const pick = split_label(hits[at].label);
              return (
                <div className={cx("mt-3 flex flex-wrap items-center gap-2 rounded-md bg-sky-50 px-3 py-2 text-sm text-sky-900 ring-1 ring-slate-200")}>
                  <span style={{ flex: '1 1 18rem', minWidth: 0 }}><b>AI는 맨 위 후보와 다른 코드를 고름.</b> {format_hs_code(opinion.hsk10)} {pick.leaf}{pick.of ? ` (${pick.of})` : ''} · {opinion.reason} 두 후보의 근거를 비교 필요.</span>
                  {sel !== at && <button type="button" className={cx(ui.btnSmallSecondary)} onClick={() => setSel(at)}>그 후보 보기</button>}
                </div>
              );
            })()}
            <ul className={cx("mt-3 space-y-2")}>
              {hits.slice(0, 8).map((h, i) => {
                // 처음엔 위 3개만 보여 준다. 고른 후보 · AI 의견 후보는 접혀 있어도 보인다 (12/8 채채: 후보가 많으면 고르기 어려움)
                if (!all_hits && i >= 3 && i !== sel && !(opinion && h.hsk10 === opinion.hsk10)) return null;
                const r = reasons_of(h, q(by_attr), by_attr);
                const name = split_label(h.label);
                return (
                  <li key={`${h.hs6}-${h.hsk10}`}>
                    <label className={cx(`flex cursor-pointer gap-3 rounded-md border px-4 py-3 ${i === sel ? 'border-primary bg-primary_tint' : 'border-slate-200 hover:border-slate-300'}`)}>
                      <input type="radio" name="hs" checked={i === sel} disabled={question?.required} onChange={() => setSel(i)} className={cx("mt-1")} />
                      <span className={cx("min-w-0 flex-1")}>
                        <span className={cx("flex flex-wrap items-center gap-2")}>
                          <b className={cx("font-mono")}>{format_hs_code(h.hsk10 ?? h.hs6)}</b><b>{name.leaf}</b>{name.of && <span className={cx("text-slate-600")}>({name.of})</span>}
                          <span className={cx("rounded-full bg-white px-2.5 py-0.5 text-sm font-semibold text-slate-600 ring-1 ring-slate-200")}>{question?.required ? '비교 후보' : r.chip}</span>
                          {opinion && h.hsk10 === opinion.hsk10 && <span className={cx("rounded-full bg-sky-50 px-2.5 py-0.5 text-sm font-semibold text-sky-700 ring-1 ring-slate-200")}>AI 의견</span>}
                        </span>
                        {name.parent && <span className={cx("mt-1 block text-xs text-slate-400")}>{name.parent}</span>}
                        <span className={cx("mt-1 block text-xs leading-relaxed text-slate-600")}>
                          {r.lines.map((l) => <span key={l} className={cx("block")}>{l}</span>)}
                          {opinion && h.hsk10 === opinion.hsk10 && <span className={cx("block")}>AI: {opinion.reason}</span>}
                        </span>
                        {/* 12/14 반응형: 좁은 화면에선 오른쪽 근거 칸이 등록 단추 아래로 밀려서, 고른 후보 안에 근거 링크를 같이 보인다 */}
                        {i === sel && (
                          <span className="m_show hs_inline_links">
                            {evidence_links(h.hs6, h.hsk10).map((l) => <a key={l.title} href={l.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{l.title} ↗</a>)}
                          </span>
                        )}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
            {Math.min(hits.length, 8) > 3 && (
              <button type="button" style={{ display: 'block', marginTop: 8 }} className={cx("mt-2 text-sm font-semibold text-primary hover:underline")} onClick={() => setAllHits(!all_hits)}>
                {all_hits ? '위 3개만 보기' : `다른 후보 ${Math.min(hits.length, 8) - 3}개 더 보기`}
              </button>
            )}
            {hits.length === 0 && <p className={cx("mt-3 text-sm text-slate-600")}>아직 후보가 없음. 위 질문에 답하면 다시 찾음.</p>}
            {can_extra && show_extra && (
              <div className={cx("mt-3 flex flex-wrap items-center gap-2 text-sm text-slate-600")}>
                <input className={cx(ui.input)} style={{ flex: '1 1 16rem', maxWidth: '26rem' }} value={extra} maxLength={200} placeholder="AI에게 더 알려 줄 특징 (예: 뚜껑 있음, 손잡이 달림)" aria-label="AI에게 더 알려 줄 특징"
                  onChange={(e) => setExtra(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && extra.trim() && !opinion_busy) ask_opinion(); }} />
                <button type="button" className={cx(ui.btnSecondary)} disabled={pending || opinion_busy || !extra.trim()} onClick={ask_opinion}>{opinion_busy ? 'AI 의견 받는 중…' : 'AI 의견 다시 받기'}</button>
                <span style={{ flexBasis: '100%' }}>{opinion_msg || '특징을 적으면 AI 의견만 다시 받음. 후보 순서는 바뀌지 않음.'}</span>
              </div>
            )}
            {/* 12/10 채채: '다른 후보 더 보기'와 붙어 보여 줄을 나눈다 (cx는 팀 css에 없는 여백 이름을 무시해 인라인으로) */}
            <div style={{ marginTop: 12 }}>{can_extra && !show_extra
              ? <button type="button" className={cx("mt-3 text-sm text-slate-500 hover:underline")} onClick={() => setShowExtra(true)}>맞는 후보가 없음 →</button>
              : <button type="button" className={cx("mt-3 text-sm text-slate-500 hover:underline")} onClick={() => setStep(by_attr ? 'ai' : 'attr')}>{can_extra ? '그래도 없으면 재질·용도로 다시 찾기 →' : '맞는 후보가 없음 →'}</button>}</div>
            {broker && !trusted && (
              <p className={cx("mt-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200")}>
                <b>한 번 더 확인 권장</b> · {broker.reason} 수출신고를 맡기는 포워더나 관세사, 관세청 고객지원센터(125)에 이 코드가 맞는지 문의 권장.
              </p>
            )}
            <div className={cx("mt-4 flex flex-wrap items-end justify-end gap-2 border-t border-slate-100 pt-4")}>
              <label className={cx("mr-auto block")}>
                <span className={cx(`block ${ui.label}`)}>확인한 사람</span>
                <input className={cx(`${ui.input} max-w-xs`)} value={by} placeholder="이름" onChange={(e) => setBy(e.target.value)} />
              </label>
              <button className={cx(ui.btnSecondary)} disabled={pending} onClick={() => finish(null)}>{hold_label}</button>
              <button className={cx(ui.btnPrimary)} disabled={pending || question?.required || !by.trim() || !cur || !why}
                onClick={() => cur && why && finish({ hs6: cur.hs6, hsk10: cur.hsk10, by, why: [why.chip, ...why.lines, ...(answers.length ? [`고른 답: ${answers.join(' → ')}`] : []), ...(broker && !trusted ? ['한 번 더 확인 권장 품목'] : []), ...opinion_note].join(' / ') })}>
                {pending ? '저장 중…' : target ? '이 HS로 확정' : '이 HS로 등록'}
              </button>
            </div>
            <p className={cx(ui.hint)}>한국 수출신고용 10자리라 수입국 코드와 관세율은 현지 바이어나 통관사에 확인 필요</p>
          </div>
          {cur && <aside className={!cur.cases.length && !cur.clip?.length ? 'm_hide' : undefined} style={{ position: 'sticky', top: '1rem', alignSelf: 'start' }}>
            <div className={cx("mb-2 text-sm font-semibold text-slate-700")}>근거 확인 <span className={cx("font-normal text-slate-400")}>(누르면 새 창)</span></div>
            {cur.cases.length > 0 && (
              <div className={cx("mb-2 rounded-md bg-white px-4 py-3 text-sm ring-1 ring-slate-200")}>
                <b className={cx("block")}>우리가 확정한 사례</b>
                <span className={cx("text-slate-600")}>{cur.cases.slice(0, 5).join(', ')}</span>
              </div>
            )}
            {!!cur.clip?.length && (
              <div className={cx("mb-2 rounded-md bg-white px-4 py-3 text-sm ring-1 ring-slate-200")}>
                <b className={cx("block")}>이 코드로 결정된 비슷한 물품</b>
                <ul className={cx("mt-1 space-y-1 text-slate-600")}>{cur.clip.map((c) => <li key={c.rrdc}>{c.name} <span className={cx("text-xs text-slate-400")}>{c.date.slice(0, 4)} · 결정번호 {c.rrdc}</span></li>)}</ul>
              </div>
            )}
            {evidence_links(cur.hs6, cur.hsk10).map((l) => (
              <a key={l.title} href={l.url} target="_blank" rel="noreferrer"
                className={`${cx("mb-2 block rounded-md bg-white px-4 py-3 text-sm ring-1 ring-slate-200 hover:ring-primary")} m_hide`}>
                <b className={cx("block")}>{l.title} ↗</b><span className={cx("text-slate-600")}>{l.body}</span>
              </a>
            ))}
          </aside>}
        </div>
      )}

      {message && <p className={cx("mt-4 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800")}>{message}</p>}
    </div>
  );
}
