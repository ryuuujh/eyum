"use client";

// 특이사항 메모 저장소.
//
// 메모는 HOME과 각 탭(제품 관리·식품 규제·라벨링·CI/PL·수출신고서·CoA 번역)의 메모 아이콘에서 쓰고, HOME은 모든 탭의 메모를 모아 보여 준다.
// 팀 DB(home_notes, home_db.ts)에 저장해 팀원 모두에게 보인다 (2026-12-10 연결). 로그인하지 않으면 읽지도 쓰지도 않는다.
// 팀 DB 연결 설정이 없는 개발 PC에서는 전처럼 이 브라우저 localStorage에 저장한다 (home_store.ts team_mode).
// 저장 함수는 모두 Promise를 돌려주고, 실패하면 HomeStoreError(화면에 보일 안내)로 끝난다.
//
// 메모의 관련 업무(work_category)는 메모 성격 분류다 (바이어 요청·클레임·이슈 등, home_constants.ts note_categories).
// 각 탭의 메모 아이콘(tab_note_button.tsx)으로 쓴 메모는 작성 탭(source_tab, 예: products)을 함께 저장하고,
// HOME은 관련 업무 자리에 탭 이름을 보여 준다 (그 메모의 관련 업무는 'other'로 두고 쓰지 않음). HOME에서 쓴 메모는 source_tab = null.
import { useMemo } from "react";
import { is_note_category } from "./home_constants";
import type { NoteInput, StoredNote } from "./home_db";
import { is_note_tab } from "./note_tabs";
import { author_text, HomeStoreError, keys, new_id, nullable_text, parse_json, read_raw, team, team_mode, text, useStored, useTeamData, write, type StoreState } from "./home_store";

export type { NoteInput, StoredNote };

function parse_notes(raw: unknown): StoredNote[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item): StoredNote[] => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (!text(row.id) || !text(row.content)) return [];
    // 기본 업무이거나 직접 만든 업무(custom:…)면 그대로, 모르는 값이면 '기타'
    const work_category = is_note_category(row.work_category) ? row.work_category : "other";
    const resolved = row.status === "resolved";
    return [
      {
        id: text(row.id),
        content: text(row.content),
        country_code: nullable_text(row.country_code),
        work_category,
        source_tab: is_note_tab(row.source_tab) ? row.source_tab : null,
        source_country: nullable_text(row.source_country),
        status: resolved ? "resolved" : "open",
        resolved_by: resolved ? author_text(row.resolved_by) || null : null,
        resolved_at: resolved ? nullable_text(row.resolved_at) : null,
        created_by: author_text(row.created_by),
        created_at: text(row.created_at),
        updated_at: text(row.updated_at),
      },
    ];
  });
}

function read_notes() {
  return parse_notes(parse_json(read_raw(keys.notes)));
}

/** 모든 탭의 메모 (팀 DB. 연결 설정이 없으면 이 브라우저에 저장된 메모) */
export function useHomeNotes(): StoreState<StoredNote[]> {
  // team_mode는 화면이 떠 있는 동안 바뀌지 않으므로 훅 순서가 늘 같다
  if (team_mode) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    const data = useTeamData();
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return useMemo(() => ({ status: data.status, value: data.notes, message: data.message }), [data]);
  }
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return useStored(keys.notes, parse_notes);
}

/** source_tab: 각 탭의 메모 아이콘으로 쓸 때 그 탭, source_country: 그때 화면의 수출국 (HOME에서 쓰면 생략).
 *  작성자는 팀 DB가 로그인한 사람으로 정한다 (author는 이 브라우저에 저장할 때만 쓴다) */
export async function create_note(input: NoteInput, author: string, source_tab: string | null = null, source_country: string | null = null): Promise<void> {
  if (team_mode) return team.create_note(input, source_tab, source_country);
  const now = new Date().toISOString();
  const note: StoredNote = {
    content: input.content.trim(),
    country_code: input.country_code || null,
    work_category: source_tab ? "other" : input.work_category,
    source_tab,
    source_country: source_tab ? source_country : null,
    id: new_id(),
    status: "open",
    resolved_by: null,
    resolved_at: null,
    created_by: author,
    created_at: now,
    updated_at: now,
  };
  write(keys.notes, [note, ...read_notes()]);
}

function change_note(id: string, change: (note: StoredNote) => StoredNote) {
  const list = read_notes();
  if (!list.some((note) => note.id === id)) throw new HomeStoreError("이미 삭제된 메모입니다.");
  write(keys.notes, list.map((note) => (note.id === id ? { ...change(note), updated_at: new Date().toISOString() } : note)));
}

/**
 * 메모 수정: 수정 창을 연 때의 값(before)과 비교해 그 창에서 실제로 바꾼 항목만 저장한다 (2026-12-05 PR #31 PM 검토).
 * HOME과 탭에서(또는 팀원 둘이) 같은 메모를 따로 열어 둔 채 한쪽은 본문, 다른 쪽은 국가만 고쳐 저장해도 서로의 변경을 되돌리지 않는다.
 * 바꾸지 않은 항목은 저장소에 있는 지금 값을 그대로 둔다. 탭에서 쓴 메모는 관련 업무가 탭 이름으로 고정이라 바꾸지 않는다
 */
export async function update_note(id: string, before: NoteInput, after: NoteInput): Promise<void> {
  const changed = {
    content: after.content.trim() !== before.content.trim(),
    country_code: (after.country_code || null) !== (before.country_code || null),
    work_category: after.work_category !== before.work_category,
  };
  if (team_mode) {
    return team.update_note(id, {
      ...(changed.content ? { content: after.content } : {}),
      ...(changed.country_code ? { country_code: after.country_code || null } : {}),
      ...(changed.work_category ? { work_category: after.work_category } : {}),
    });
  }
  change_note(id, (note) => ({
    ...note,
    ...(changed.content ? { content: after.content.trim() } : {}),
    ...(changed.country_code ? { country_code: after.country_code || null } : {}),
    ...(changed.work_category && !note.source_tab ? { work_category: after.work_category } : {}),
  }));
}

/** 해결한 사람·시각은 팀 DB가 로그인한 사람·지금 시각으로 정한다 (by는 이 브라우저에 저장할 때만 쓴다) */
export async function set_note_resolved(id: string, resolved: boolean, by: string): Promise<void> {
  if (team_mode) return team.set_note_resolved(id, resolved);
  change_note(id, (note) =>
    resolved
      ? { ...note, status: "resolved", resolved_by: by, resolved_at: new Date().toISOString() }
      : { ...note, status: "open", resolved_by: null, resolved_at: null },
  );
}

export async function delete_note(id: string): Promise<void> {
  if (team_mode) return team.delete_note(id);
  const list = read_notes();
  if (!list.some((note) => note.id === id)) throw new HomeStoreError("이미 삭제된 메모입니다.");
  write(keys.notes, list.filter((note) => note.id !== id));
}
