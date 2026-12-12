-- 12/11 채채: 조리방법 · 주의 문구의 한국어 값을 DB에 저장 (라벨 탭이 한국어에서 바로 외국어로 번역).
-- 모양: { "cooking": { "from": "원문", "text": "한국어", "ai": true }, "caution": { ... } }
-- from이 지금 cooking_en · caution_en과 다르면 옛 번역이라 쓰지 않는다 (저장 함수 save_product는 이 칸을 건드리지 않음)
alter table public.products add column if not exists ko_texts jsonb;
comment on column public.products.ko_texts is '조리방법 · 주의 문구 한국어 값 (원문이 한국어면 그대로, 영어면 AI 번역). from = 번역한 원문';
