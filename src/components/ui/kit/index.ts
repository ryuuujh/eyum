// [공용] E:YUM 화면 규격 부품 (12/11 UI 통일). 규격 문서: https://claude.ai/artifact/AicdEjSjZkgE9boDkDjSAv
// 사용: import { Button, StatusChip, PageHead } from '@/components/ui/kit';
// 기존 @/components/ui(index.tsx, modal.tsx, ui.module.css)는 그대로 둔다. 탭을 규격에 맞출 때 이쪽으로 옮긴다.
// 'use client' 부품(MenuButton, KitModal, ConfirmDialog, Toast)은 각 파일에 표시돼 있다.
export * from './tokens';
export { Button, ButtonLink, Caret, kit_button_class, type ButtonKind } from './button';
export { StatusChip, CountPill } from './status_chip';
export { Field, TextInput, Select, TextArea, kit_input_class } from './field';
export { MenuButton, type MenuItem } from './menu';
export { KitModal, ConfirmDialog } from './modal';
export { PageHead, kit_picker_class } from './page_head';
export { Card, Empty, Skeleton, AiBusy } from './card';
export { kit_table, Blank } from './table';
export { UnderlineTabs, Segmented, type TabItem } from './tabs';
export { Toast } from './toast';
import s from './kit.module.css';
/** 값을 한 화면에서 한꺼번에 바꿔 볼 때 감싸는 틀 (글꼴 Noto Sans KR 포함). 없어도 부품은 규격 값으로 보인다. */
export const kit_scope_class = s.scope;
