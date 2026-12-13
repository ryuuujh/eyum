"use client";

// 환율: [+ 통화 추가] 창. 편집 중인 환율 카드의 [+ 통화 추가] 버튼을 누르면 바로 열린다 (2026-12-09, 그 전에는 드롭다운 목록을 거침).
// 창을 열면 검색 칸만 보이고, 치면 그 아래에 결과가 나온다. 한국수출입은행 고시 통화 22개 중 이름·코드로 찾아 여러 개를 골라 두고(✓, 다시 누르면 빼기) [추가]로 한 번에 화면에 넣는다.
// 화면에는 최대 개수(strip_max)까지만 둘 수 있어, 남은 자리보다 많이 고르면 알림. 이미 화면에 있는 통화를 골라도 알림.
// 드롭다운 목록과 [✎ 목록 편집]은 없앴다 (예전 설정 hidden_currencies·extra_currencies는 더 쓰지 않음).
// 저장은 HOME 화면 설정(브라우저 저장)이다. DB는 쓰지 않는다.
import { useMemo, useRef, useState, type RefObject } from "react";
import styles from "../../app/home.module.css";
import { HomeDialog } from "./home_dialog";
import { currencies, currency_of } from "./home_constants";
import { HomeStoreError, save_prefs } from "./home_store";
import { focus_first_option, PickAlert, PickList } from "./pick_list";

function save_or_message(patch: Parameters<typeof save_prefs>[0]) {
  try {
    save_prefs(patch);
    return "";
  } catch (caught) {
    return caught instanceof HomeStoreError ? caught.message : "목록을 저장하지 못했습니다.";
  }
}

// on_pick: 주면 바로 저장하지 않고 새 목록만 넘긴다 (환율·현지 시각 설정 창: [저장]에서 한 번에 저장, PR #63 검토 2)
export function CurrencyDialog({ selected, max, on_close, anchor, on_pick }: { selected: string[]; max: number; on_close: () => void; anchor?: RefObject<HTMLElement | null>; on_pick?: (next: string[]) => void }) {
  const [query, set_query] = useState("");
  const [error, set_error] = useState("");
  // 여러 통화를 골라 두었다가 [추가]로 한 번에 넣는다 (다시 누르면 빼기)
  const [picked, set_picked] = useState<string[]>([]);
  const input_ref = useRef<HTMLInputElement>(null);
  const list_ref = useRef<HTMLUListElement>(null);
  // 검색어를 쳐야 결과가 나온다 (처음에는 검색 칸만, 2026-12-09)
  const text = query.replace(/\s+/g, "").toLowerCase();
  const matches = useMemo(
    () => (text ? currencies.filter((currency) => currency.name.replace(/\s+/g, "").toLowerCase().includes(text) || currency.code.toLowerCase().includes(text)) : []),
    [text],
  );
  // 검색어를 지워도 골라 둔 통화는 칸 아래에 남겨 보인다 (다시 누르면 빼기)
  const rows = text ? matches : currencies.filter((currency) => picked.includes(currency.code));

  /** 이미 화면에 있으면 알림 문구. 없으면 null */
  const already = (code: string) => {
    const name = currency_of(code)?.name ?? code;
    // 명사형으로 끝낸다 (2026-12-07 담당자 요청)
    return selected.includes(code) ? `${name}: 이미 화면에 표시 중` : null;
  };

  /** 줄을 누르면 골라 두기·빼기. 이미 화면·목록에 있는 통화는 고르지 않고 알림 */
  function toggle(code: string) {
    const exists = already(code);
    if (exists) return set_error(exists);
    // 남은 자리보다 많이 고를 수 없다 (고른 것을 다시 눌러 빼는 것은 됨)
    if (!picked.includes(code) && selected.length + picked.length >= max) return set_error(`최대 ${max}개까지 표시 가능 (남은 자리 ${max - selected.length}개)`);
    set_error("");
    set_picked((current) => (current.includes(code) ? current.filter((item) => item !== code) : [...current, code]));
  }

  /** [추가]: 골라 둔 통화를 한 번에 화면(환율 칸)에 넣는다 */
  function submit() {
    if (picked.length === 0) return set_error("추가할 통화 선택 필요");
    if (on_pick) on_pick([...selected, ...picked]);
    else {
      const message = save_or_message({ currencies: [...selected, ...picked] });
      if (message) return set_error(message);
    }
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
        {/* 검색 칸의 안내 글자와 같은 말이라 아래 안내 줄은 뺌 (2026-12-10 담당자 요청: 창을 최대한 작게) */}
        {(rows.length > 0 || text) && (
        <PickList
          compact
          list_ref={list_ref}
          input_ref={input_ref}
          label="통화 검색 결과"
          on_pick={toggle}
          checked={picked}
          items={rows.map((currency) => ({
            key: currency.code,
            code: currency.code,
            name: currency.name,
            sub: currency.unit !== 1 ? `${currency.unit} 단위` : undefined,
          }))}
        />
        )}
        {error && <PickAlert message={error} />}
      </div>
    </HomeDialog>
  );
}
