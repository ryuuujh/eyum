// 자료에서 읽은 값 한 칸 (저장 전 확인 화면 · 적용에 같이 쓴다)
import type { Answer } from './form';

export type Change = {
  extra_nutrient?: import('./extra_nutrition').ExtraNutrient;
  material_source?: string;
  material_group?: number;
  material_nutrition_bases?: ('g' | 'mL')[];
  key: string; scope: string; label: string;
  current: string | null;     // 지금 값
  value: string | null;       // 기업이 적은 값 (없으면 null)
  answer: Answer;             // 값이 없을 때의 답변
  evidence?: string;          // AI가 읽은 근거 (자료 속 문장)
  restored?: true;            // 가린 값([주소1] 등)을 서버에서 원래 값으로 되돌림
  hold?: string;              // 12/9 채채: 서버가 붙인 '미리 체크하지 않을' 이유 (사진 영양값 숫자가 원문에 없음 · %와 안 맞음)
};
