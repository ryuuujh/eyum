-- 이관 전 점검 (읽기 전용): 구성품 단위와 저장된 영양 기준이 다른 줄 찾기
-- 예: 소스를 45mL로 쓰는데 영양값은 100g당으로 저장된 경우. 결과가 있으면 영양성분 탭에서 새 기준 값으로 다시 입력해야 한다.
select p.code, p.name_ko, c.name as component, pc.amount, pc.unit, c.nutrition_basis, c.nutrition_source
from product_components pc
join products p on p.id = pc.product_id
join components c on c.id = pc.component_id
join component_nutrition n on n.component_id = c.id
where (pc.unit = 'mL' and c.nutrition_basis <> '100mL')
   or (pc.unit = 'g' and c.nutrition_basis <> '100g')
order by p.code, c.name;
