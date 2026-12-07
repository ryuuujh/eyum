"use client";

// 환율: [통화 추가] 목록의 [+ 통화 추가] 창과 [✎ 목록 편집] 창 (현지 시각의 [국가 추가]와 같은 방식).
// - 목록에는 처음에 주요 통화 10개(listed_currencies_default)가 있고, 띠에 있는 통화는 목록에서 빠진다.
// - [+ 통화 추가]: 한국수출입은행 고시 통화 22개 중 이름·코드로 찾아 여러 개를 골라 두고(✓, 다시 누르면 빼기) [추가]로 한 번에 목록과 환율 띠에 넣는다(넘치면 [+N]). 국가 추가 창처럼 위 ×는 없고 아래 [닫기]·[추가].
//   목록 편집으로 뺀 기본 통화를 고르면 목록에 되살린다. 이미 띠·목록에 있는 통화를 고르면 창 아래에 알림(국가 추가 창과 같은 모양).
// - [✎ 목록 편집]: 목록 항목마다 ✕. 기본 통화는 숨기고, [+ 통화 추가]로 넣은 통화는 목록에서 지운다. 띠에서 빼는 것은 띠의 ×.
// 저장은 HOME 화면 설정(브라우저 저장)이다. DB는 쓰지 않는다.
import { useMemo, useRef, useState, type RefObject } from "react";
import styles from "../../app/home.module.css";
import { HomeDialog } from "./home_dialog";
import { currencies, currency_of, listed_currencies_default } from "./home_constants";
import { HomeStoreError, save_prefs, useHomePrefs } from "./home_store";
import { focus_first_option, PickAlert, PickList } from "./pick_list";

/** 통화 이름 (예: 미국 달러). 엔·루피아는 100 단위 */
export function currency_label(code: string) {
  const currency = currency_of(code);
  return currency ? `${currency.name} (${currency.unit === 1 ? code : `${currency.unit} ${code}`})` : code;
}

/** [통화 추가] 목록에 보이는 통화: 기본 10개(뺀 것 제외) → [+ 통화 추가]로 넣은 통화. 띠에 있는 통화는 뺀다 */
export function listed_currencies(selected: string[], hidden: string[], extra: string[]) {
  return [...listed_currencies_default.filter((code) => !hidden.includes(code)), ...extra].filter((code) => !selected.includes(code));
}

function save_or_message(patch: Parameters<typeof save_prefs>[0]) {
  try {
    save_prefs(patch);
    return "";
  } catch (caught) {
    return caught instanceof HomeStoreError ? caught.message : "목록을 저장하지 못했습니다.";
  }
}

export function CurrencyDialog({ selected, on_close, anchor }: { selected: string[]; on_close: () => void; anchor?: RefObject<HTMLElement | null> }) {
  const prefs = useHomePrefs().value;
  const hidden = prefs.hidden_currencies;
  const extra = prefs.extra_currencies;
  const [query, set_query] = useState("");
  const [error, set_error] = useState("");
  // 여러 통화를 골라 두었다가 [추가]로 한 번에 넣는다 (다시 누르면 빼기)
  const [picked, set_picked] = useState<string[]>([]);
  const input_ref = useRef<HTMLInputElement>(null);
  const list_ref = useRef<HTMLUListElement>(null);
  const listed = listed_currencies(selected, hidden, extra);
  const matches = useMemo(() => {
    const text = query.replace(/\s+/g, "").toLowerCase();
    return currencies.filter((currency) => !text || currency.name.replace(/\s+/g, "").toLowerCase().includes(text) || currency.code.toLowerCase().includes(text));
  }, [query]);

  /** 이미 띠·목록에 있으면 알림 문구 (국가 추가 창의 '기본 목록에 같은 시각이 있습니다'와 같은 모양). 없으면 null */
  const already = (code: string) => {
    const name = currency_of(code)?.name ?? code;
    // 명사형으로 끝낸다 (2026-12-07 담당자 요청)
    if (selected.includes(code)) return `${name}: 이미 화면에 표시 중`;
    if (listed.includes(code)) return `${name}: 이미 [통화 추가] 목록에 있음 · 목록에서 바로 선택 가능`;
    return null;
  };

  /** 줄을 누르면 골라 두기·빼기. 이미 화면·목록에 있는 통화는 고르지 않고 알림 */
  function toggle(code: string) {
    const exists = already(code);
    if (exists) return set_error(exists);
    set_error("");
    set_picked((current) => (current.includes(code) ? current.filter((item) => item !== code) : [...current, code]));
  }

  /** [추가]: 골라 둔 통화를 한 번에 목록과 화면(환율 띠)에 넣는다. 목록 편집으로 뺀 기본 통화는 되살리고, 그 밖의 통화는 목록 끝에 */
  function submit() {
    if (picked.length === 0) return set_error("추가할 통화 선택 필요");
    // 목록에 넣고 화면(환율 띠)에도 바로 넣는다 (넘치면 [+N]). 띠에서 ×로 빼면 목록에 남아 다시 고를 수 있다 (2026-12-07)
    const message = save_or_message({
      hidden_currencies: hidden.filter((item) => !picked.includes(item)),
      extra_currencies: [...extra, ...picked.filter((code) => !listed_currencies_default.includes(code))],
      currencies: [...selected, ...picked],
    });
    if (message) return set_error(message);
    on_close();
  }

  return (
    <HomeDialog
      title="통화 추가"
      on_close={on_close}
      anchor={anchor}
      compact
      class_name={styles.pick_dialog}
      hide_close
      footer={
        <>
          <button type="button" className={styles.button_small} onClick={on_close}>닫기</button>
          <button type="button" className={styles.button_primary_small} onClick={submit}>
            {picked.length > 1 ? `${picked.length}개 추가` : "추가"}
          </button>
        </>
      }
    >
      <div className={styles.city_form}>
        <input
          ref={input_ref}
          type="search"
          className={`${styles.input} ${styles.city_country_search}`}
          value={query}
          placeholder="통화 검색 (예: 엔, CHF)"
          aria-label="통화 검색"
          autoComplete="off"
          onChange={(e) => {
            set_query(e.target.value);
            set_error("");
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              focus_first_option(list_ref.current);
            } else if (e.key === "Enter") {
              e.preventDefault();
              // 골라 둔 것이 있으면 [추가], 없으면 첫 결과를 골라 둔다
              if (picked.length) submit();
              else if (matches[0]) toggle(matches[0].code);
            }
          }}
          data-autofocus
        />
        {/* 주요 통화 10개가 앞, 나머지가 뒤 (묶음 제목은 두지 않음: 첫 제목만 보여 전부 주요 통화로 읽힘, 2026-12-07) */}
        <PickList
          compact
          list_ref={list_ref}
          input_ref={input_ref}
          label="통화 검색 결과"
          on_pick={toggle}
          checked={picked}
          items={matches.map((currency) => ({
            key: currency.code,
            code: currency.code,
            name: currency.name,
            sub: currency.unit !== 1 ? `${currency.unit} 단위` : undefined,
          }))}
        />
        {error && <PickAlert message={error} />}
      </div>
    </HomeDialog>
  );
}

/** [✎ 목록 편집] 창 (popover). 여는 것은 open_list_editor(panel_ref.current, 선택 칸) */
export function CurrencyListEditor({ panel_ref, selected }: { panel_ref: RefObject<HTMLDivElement | null>; selected: string[] }) {
  const prefs = useHomePrefs().value;
  const hidden = prefs.hidden_currencies;
  const extra = prefs.extra_currencies;
  const [error, set_error] = useState("");
  const rows = listed_currencies(selected, hidden, extra);

  function remove(code: string) {
    set_error(
      listed_currencies_default.includes(code)
        ? save_or_message({ hidden_currencies: [...hidden, code] })
        : save_or_message({ extra_currencies: extra.filter((item) => item !== code) }),
    );
  }

  return (
    <div ref={panel_ref} popover="auto" className={`${styles.country_panel} ${styles.country_panel_edit}`} role="dialog" aria-label="통화 추가 목록 편집">
      <p className={styles.type_panel_title}>목록 편집</p>
      <ul className={styles.type_rows}>
        {rows.map((code) => (
          <li key={code} className={styles.type_row}>
            <span>{currency_label(code)}</span>
            <button
              type="button"
              className={styles.type_remove}
              onClick={() => remove(code)}
              aria-label={`${currency_label(code)} 목록에서 빼기`}
              title="목록에서 빼기 (+ 통화 추가에서 다시 넣을 수 있음)"
            >
              ✕
            </button>
          </li>
        ))}
        {rows.length === 0 && <li className={styles.country_none}>목록에 남은 통화가 없습니다.</li>}
      </ul>
      {error && <p className={styles.field_error} role="alert">{error}</p>}
    </div>
  );
}
