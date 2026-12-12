"use client";

// HOME 선택 칸 중 목록을 직접 고칠 수 있는 것: 일정 유형, 메모의 관련 업무.
// 줄의 ×·[+ 추가] 창 동작은 editable_list_select.tsx 하나를 같이 쓰고, 여기서는 각 목록의 기본 항목과 저장 위치만 정한다.
import { EditableListSelect, ListEditButton, type EditableList } from "./editable_list_select";
import { event_type_keys, event_types, note_categories, note_category_keys, note_tab_categories, types_with_remaining_events, type EventType, type EventTypeId, type NoteCategory, type NoteCategoryId } from "./home_constants";
import { add_custom_type, purge_custom_type, save_prefs, set_custom_type_deleted, set_event_type_color, set_event_type_hidden, set_event_type_order, team_mode, useEventTypeColors, useHomeEvents, useHomePrefs, usePurgeReady } from "./home_store";
import { today_key } from "./home_time";
import type { CustomKind } from "./home_db";

/** 팀 DB 연결 시 직접 만든 항목의 저장 함수 (연결 설정이 없으면 undefined → 브라우저 설정에 저장) */
const team_ops = (kind: CustomKind) =>
  team_mode ? { add: (label: string, new_id: Parameters<typeof add_custom_type>[2]) => add_custom_type(kind, label, new_id), set_deleted: set_custom_type_deleted } : undefined;
// 일정 유형은 기본 유형 빼기도 팀 공용 (2026-12-11 담당자 요청: 기본·직접 만든 유형 구분 없음). 메모 관련 업무는 그대로 각자 브라우저
const event_team = team_mode ? { ...team_ops("event")!, set_builtin_hidden: set_event_type_hidden } : undefined;
const note_team = team_ops("note");

const event_builtins = event_type_keys.map((key) => ({ key, label: event_types[key] as string }));
const note_builtins = note_category_keys.map((key) => ({ key, label: note_categories[key] as string }));

/** 일정 유형 목록과 편집 설정 (선택 칸·등록 창의 ⋯ 편집 목록이 같이 쓴다) */
function useEventTypeEditor(value: EventTypeId, on_change: (value: EventTypeId) => void) {
  const prefs = useHomePrefs().value;
  const list: EditableList = { hidden: prefs.hidden_event_types, deleted: prefs.deleted_event_types, custom: prefs.custom_event_types, order: prefs.event_type_order };
  // 유형 색 (2026-12-11): 목록 줄 앞 색 점, [+ 유형 추가] 창에서 새 유형 색·[색 바꾸기] (팀 DB 연결 시 팀 공용)
  const type_colors = useEventTypeColors();
  // 목록에서 뺀 유형이라도 아직 안 끝난 일정이 남아 있으면 그 색은 새 유형에 주지 않는다 (2026-12-11 담당자 요청)
  const keep = types_with_remaining_events(useHomeEvents().value, today_key());
  return {
    value,
    on_change: (next: string) => on_change(next as EventTypeId),
    builtins: event_builtins,
    other_key: "other",
    list,
    save_list: (patch: Partial<EditableList>) =>
      save_prefs({
        ...(patch.hidden ? { hidden_event_types: patch.hidden as EventType[] } : {}),
        ...(patch.deleted ? { deleted_event_types: patch.deleted as EventType[] } : {}),
        ...(patch.custom ? { custom_event_types: patch.custom } : {}),
      }),
    team: event_team,
    reorder: { save: set_event_type_order, can: type_colors.can_pick, why: type_colors.why },
    colors: { of: type_colors.color_of, set: set_event_type_color, can_pick: type_colors.can_pick, why: type_colors.why, keep },
    title: "일정 유형 추가",
    noun: "유형",
    placeholder: "새 유형 (예: 샘플 발송)",
  };
}

/** 일정 유형 (HOME 화면 설정의 hidden_event_types·deleted_event_types·custom_event_types) */
export function EventTypeSelect({ id, value, on_change, className }: { id?: string; value: EventTypeId; on_change: (value: EventTypeId) => void; className?: string }) {
  return <EditableListSelect id={id} className={className} {...useEventTypeEditor(value, on_change)} />;
}

/** 일정 등록 창 '업무 유형' 줄 오른쪽 ⋯: 유형 편집 목록 (빼기·다시 넣기·순서·추가, 2026-12-12 채채 시안) */
/** 직접 만든 유형 [삭제]: 브라우저 저장 모드는 목록에서 지움(save_list), 팀 DB는 팀 목록에서 완전히 지움(20261212000900).
 *  팀 DB에 그 마이그레이션이 아직 없으면 전처럼 이 브라우저에서만 숨긴다(prefs.removed_custom_types, '내 목록에서 지우기') */
export function EventTypeEditButton({ value, on_change }: { value: EventTypeId; on_change: (value: EventTypeId) => void }) {
  const removed = useHomePrefs().value.removed_custom_types;
  const purge_ready = usePurgeReady();
  const local_only = team_mode && !purge_ready;
  return (
    <ListEditButton
      label="업무 유형 편집"
      removed={removed}
      on_remove={team_mode ? (id) => (purge_ready ? purge_custom_type(id) : save_prefs({ removed_custom_types: [...new Set([...removed, id])] })) : undefined}
      local_only={local_only}
      {...useEventTypeEditor(value, on_change)}
    />
  );
}

/** 메모의 관련 업무 (HOME 화면 설정의 hidden_note_categories·deleted_note_categories·custom_note_categories) */
/** empty_label을 주면 필터로 쓴다 (맨 위 '모든 업무' = 값 '') */
export function NoteCategorySelect<V extends NoteCategoryId | "" = NoteCategoryId>({
  id,
  value,
  on_change,
  className,
  empty_label,
  aria_label,
}: {
  id?: string;
  value: V;
  on_change: (value: V) => void;
  className?: string;
  empty_label?: string;
  aria_label?: string;
}) {
  // 메모 작성 칸: '일'(고칠 수 있는 업무) · '탭'(사이드바 탭, 값 tab:<slug>) 두 묶음 (2026-12-12 채채 시안).
  // 필터(empty_label)는 [탭 메모 ›]로 따로 거르므로 묶음 없음. 팀 DB에 20261212000900이 없으면 '탭' 값을 저장할 수 없어 감춘다
  const purge_ready = usePurgeReady();
  const extra = empty_label === undefined && purge_ready ? { main_label: "일", label: "탭", items: note_tab_categories } : undefined;
  return <EditableListSelect id={id} className={className} value={value} on_change={(next) => on_change(next as V)} {...useNoteCategoryList()} empty_label={empty_label} aria_label={aria_label} extra={extra} />;
}

/** 메모 관련 업무 목록과 편집 창 설정 (메모 작성 칸·전체 보기 필터가 같이 쓴다) */
export function useNoteCategoryList() {
  const prefs = useHomePrefs().value;
  const list: EditableList = { hidden: prefs.hidden_note_categories, deleted: prefs.deleted_note_categories, custom: prefs.custom_note_categories };
  return {
    builtins: note_builtins,
    other_key: "other",
    list,
    save_list: (patch: Partial<EditableList>) =>
      save_prefs({
        ...(patch.hidden ? { hidden_note_categories: patch.hidden as NoteCategory[] } : {}),
        ...(patch.deleted ? { deleted_note_categories: patch.deleted as NoteCategory[] } : {}),
        ...(patch.custom ? { custom_note_categories: patch.custom } : {}),
      }),
    team: note_team,
    title: "관련 업무 추가",
    noun: "업무",
    placeholder: "새 업무 (예: 샘플 요청)",
  };
}
