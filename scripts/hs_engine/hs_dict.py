"""경로 B·C 사전. 개발용 정답을 보지 않고 일반 HS 지식으로 작성 (2026-11-30).
NOUNS: 직원이 쓰는 물품 낱말 → (물품 종류, 코드표에서 찾을 공식 낱말들)
MATERIALS: 직원이 쓰는 재질 말 → 재질 그룹
KIND_HEADING: (물품 종류, 재질 그룹) → 호 후보 (앞이 우선). 재질 '*'는 재질과 무관.
"""
CLASSIFICATION_QUESTIONS = {
    "bag_body": (
        "가방 본체는 어떤 형태인가요?",
        {"handbag": "외출할 때 지갑·휴대폰을 직접 넣어 메는 가방",
         "special_container": "입구를 접어 밀봉하는 방수팩이나 특정 물건 전용 수납 파우치"},
    ),
    "food_container_use": (
        "이 용기는 어떤 용도로 만들어졌나요?",
        {"table_service": "식탁에서 음식을 바로 담아 제공하는 접시·공기",
         "transport_packaging": "판매·배달·유통할 음식을 담아 운반하는 포장 용기"},
    ),
    "porcelain_vessel_form": (
        "뚜껑을 빼면 본체가 어떤 식기인가요?",
        {"bowl_or_dish": "밥·반찬·국을 담는 공기·대접·접시·찬기",
         "other_tableware": "개별 찻잔·머그·주전자"},
    ),
}

NOUNS = {
 # 12/1 시식·포장 소모품 (채채 요청: 23종 밖이지만 같이 보낼 가능성 높은 것)
 "위생모":("headwear",["모자"]), "위생캡":("headwear",["모자"]), "일회용 모자":("headwear",["모자"]), "모자":("headwear",["모자"]), "밀짚모자":("headwear",["모자"]),
 "캡모자":("headwear",["모자"]), "야구모자":("headwear",["모자"]), "비니":("headwear",["모자"]), "두건":("headwear",["모자"]),
 "아이스팩":("ice_pack",[]), "보냉팩":("ice_pack",[]), "냉매팩":("ice_pack",[]), "젤팩":("ice_pack",[]), "얼음팩":("ice_pack",[]),
 "완충재":("cushioning",[]), "에어캡":("cushioning",[]), "뽁뽁이":("cushioning",[]), "버블랩":("cushioning",[]), "에어쿠션":("cushioning",[]), "에어 쿠션":("cushioning",[]),
 # 가방
 # 관세청 결정 관행: '핸드백'이라고 부르는 것만 4202.2, 크로스백·숄더백·에코백·백팩 등은 4202.9(기타)
 "가방":("bag",[]), "백팩":("bag",[]), "배낭":("bag",[]), "보스턴백":("bag",[]), "쇼퍼백":("bag",[]),
 "크로스백":("bag",[]), "숄더백":("bag",[]), "토트백":("bag",[]), "핸드백":("bag",["핸드백"]),
 "에코백":("bag",[]), "클러치":("bag",["핸드백"]), "힙색":("bag",[]), "슬링백":("bag",[]),
 "여행가방":("bag",["여행가방"]), "캐리어":("bag",["슈트 케이스","트렁크"]), "서류가방":("bag",["서류가방"]),
 "지갑":("bag",["지갑","포켓이나 핸드백에 넣어"]), "카드지갑":("bag",["지갑","포켓이나 핸드백에 넣어"]),
 "동전지갑":("bag",["돈주머니","포켓이나 핸드백에 넣어"]), "파우치":("pouch",["포켓이나 핸드백에 넣어"]),
 "필통":("bag",["필통"]), "화장품 파우치":("pouch",["화장품 케이스"]), "보냉백":("bag",["단열가방"]), "쿨러백":("bag",["단열가방"]),
 "보냉가방":("bag",["단열가방"]), "단열백":("bag",["단열가방"]), "보온백":("bag",["단열가방"]), "쿨백":("bag",["단열가방"]), "단열가방":("bag",["단열가방"]), "부직포백":("bag",[]), "부직포 가방":("bag",[]), "도시락가방":("bag",["단열가방"]), "장바구니":("bag",["쇼핑백"]),
 "쇼핑백":("shopping_bag",["쇼핑백","포장대"]), "종이가방":("shopping_bag",["포장대"]), "종이 가방":("shopping_bag",["포장대"]),
 # 식기·음료
 "컵":("tableware",["식탁용품","컵"]), "머그":("tableware",["식탁용품"]), "머그컵":("tableware",["식탁용품"]),
 "텀블러":("tumbler",["진공 플라스크","식탁용품"]), "보온병":("vacuum",["진공 플라스크"]), "보냉병":("vacuum",["진공 플라스크"]),
 "보온 도시락":("vacuum",["보온 도시락"]), "보온도시락":("vacuum",["보온 도시락"]), "죽통":("vacuum",["보온 도시락"]),
 "물병":("tableware",["가정용품"]), "물주머니":("tableware",["가정용품"]), "물통":("tableware",["가정용품"]), "워터백":("tableware",["가정용품"]), "보틀":("tableware",["가정용품"]), "접시":("tableware",["식탁용품","접시"]),
 "그릇":("tableware",["식탁용품","공기","대접"]), "볼":("tableware",["식탁용품","공기","대접"]), "공기":("tableware",["식탁용품","공기"]),
 "보울":("tableware",["식탁용품","공기","대접"]), "대접":("tableware",["식탁용품","대접"]),
 "코스터":("tableware",["식탁용품"]), "컵받침":("tableware",["식탁용품"]), "쟁반":("tableware",["식탁용품","쟁반"]),
 "도시락":("tableware",["주방용품","식탁용품"]), "밀폐용기":("kitchen",["주방용품"]), "보관용기":("kitchen",["주방용품"]),
 "조리 용기":("kitchen",["주방용품"]), "조리용기":("kitchen",["주방용품"]), "지퍼백":("poly_bag",["포장대"]), "비닐봉투":("poly_bag",["포장대"]), "비닐봉지":("poly_bag",["포장대"]), "폴리백":("poly_bag",["포장대"]),
 "빨대":("tableware",["식탁용품"]), "수저":("cutlery",["스푼","포크"]), "숟가락":("cutlery",["스푼"]), "스푼":("cutlery",["스푼"]),
 "포크":("cutlery",["포크"]), "젓가락":("cutlery",["젓가락"]), "국자":("cutlery",["국자"]), "집게":("cutlery",["집게"]),
 # 12/8 새 사례 반영: 칼(8211), 티셔츠(6109), 마우스패드
 "나이프":("knife",["칼"]), "칼":("knife",["칼"]), "과도":("knife",["칼"]), "식칼":("knife",["칼"]), "커터칼":("knife",["칼"]),
 # 12/8 박람회 · 상담회 판촉물 추가: 뱃지, 자석, 스마트폰 링, 수세미, 양말
 "뱃지":("badge",["브로치"]), "배지":("badge",["브로치"]), "핀버튼":("badge",["브로치"]), "브로치":("badge",["브로치"]),
 "마그넷":("magnet",["영구자석"]), "자석":("magnet",["영구자석"]),
 "그립톡":("misc",[]), "스마트톡":("misc",[]), "스마트폰 링":("misc",[]), "핑거링":("misc",[]), "핸드폰 링":("misc",[]), "휴대폰 링":("misc",[]),
 "수세미":("scrubber",["청소용 포"]), "양말":("socks",["양말"]),
 "티셔츠":("tshirt",["티셔츠"]), "반팔티":("tshirt",["티셔츠"]), "긴팔티":("tshirt",["티셔츠"]), "단체티":("tshirt",["티셔츠"]),
 "마우스패드":("misc",[]), "마우스 패드":("misc",[]),
 "주걱":("kitchen",["주방용품"]), "도마":("kitchen",["도마"]), "냄비":("kitchen",["주방용품"]), "프라이팬":("kitchen",["주방용품"]),
 # 인쇄·문구
 "카탈로그":("print",["카탈로그","광고 선전물"]), "브로슈어":("print",["광고 선전물"]), "리플렛":("print",["광고 선전물"]),
 "리플릿":("print",["광고 선전물"]), "전단":("print",["광고 선전물"]), "전단지":("print",["광고 선전물"]), "팸플릿":("print",["광고 선전물"]),
 "광고":("print",["광고 선전물"]), "포스터":("print",["그림ㆍ디자인","사진"]), "프린트":("print",["그림ㆍ디자인","사진"]),
 "카드":("print",["인쇄물"]), "포토카드":("print",["사진","인쇄물"]), "트레이딩 카드":("print",["인쇄물"]),
 "엽서":("postcard",["그림엽서"]), "달력":("calendar",["캘린더"]), "캘린더":("calendar",["캘린더"]), "보증서":("print",["인쇄물"]),
 "설명서":("print",["인쇄물"]), "안내서":("print",["인쇄물"]), "메뉴판":("print",["인쇄물"]), "스티커북":("print",["그림책","인쇄물"]),
 "책자":("print",["인쇄물"]), "스탠드 보드":("print",["광고 선전물"]), "판촉물":("print",["광고 선전물"]),
 "스티커":("label",["레이블","스티커"]), "라벨":("label",["레이블"]), "레이블":("label",["레이블"]),
 "노트":("stationery",["노트북","연습장"]), "수첩":("stationery",["메모철","메모장","노트북"]), "다이어리":("stationery",["다이어리","노트북"]),
 "메모지":("stationery",["메모철","메모장"]), "포스트잇":("stationery",["메모철"]), "메모 패드":("stationery",["메모철"]), "메모패드":("stationery",["메모철"]), "바인더":("stationery",["바인더"]), "파일":("stationery",["폴더","파일"]),
 "볼펜":("pen",["볼펜"]), "펜":("pen",["볼펜","펜"]), "마커":("pen",["마커","포러스팁"]), "마커펜":("pen",["마커","포러스팁"]),
 "형광펜":("pen",["마커","포러스팁"]), "사인펜":("pen",["마커","포러스팁"]),
 "이쑤시개":("toothpick",["이쑤시개"]), "종이컵":("paper_tw",["컵","식탁용품"]), "시식컵":("paper_tw",["컵","식탁용품"]), "슬리브":("paper_tw",["컵"]),
 "컵홀더":("paper_tw",["컵"]), "컵 홀더":("paper_tw",["컵"]), "네임택":("tag",["태그","레이블"]), "태그":("tag",["태그","레이블"]),
 "이름표":("tag",["태그","레이블"]), "택":("tag",["태그","레이블"]),
 # 직물
 "앞치마":("apron",["앞치마"]), "스카프":("scarf",["스카프"]), "손수건":("textile",["손수건"]), "행주":("textile",["행주","청소용"]),
 "테이블보":("table_linen",["테이블린넨","탁상보","책상보"]), "식탁보":("table_linen",["테이블린넨","탁상보","책상보"]),
 "테이블 매트":("table_linen",["테이블린넨","탁상보"]), "테이블매트":("table_linen",["테이블린넨","탁상보"]),
 "식탁 매트":("table_linen",["테이블린넨","탁상보"]), "식탁매트":("table_linen",["테이블린넨","탁상보"]), "플레이스매트":("table_linen",["테이블린넨","탁상보"]),
 "냅킨":("table_linen",["테이블린넨","서비에트","책상보"]), "타월":("table_linen",["타월"]), "키친타월":("table_linen",["타월"]), "블랭킷":("blanket",["담요"]), "담요":("blanket",["담요"]), "쿠션":("cushion",["쿠션"]),
 "스트랩":("textile",["방직용 섬유"]), "끈":("textile",["방직용 섬유"]), "리본":("textile",["리본"]), "밴드":("textile",["방직용 섬유"]),
 "보호대":("textile",["방직용 섬유"]), "커버":("textile",["커버"]), "덮개":("textile",["커버"]), "패드":("textile",["패드"]),
 "흡음":("textile",["방직용 섬유"]), "현수막":("banner",["방직용 섬유"]), "배너":("banner",["방직용 섬유"]), "깃발":("banner",["깃발"]),
 "마스크":("textile",["마스크"]), "장난감":("pet_or_toy",["완구"]),
 # 플라스틱·생활 잡화
 "케이스":("case",["케이스"]), "홀더":("misc",["홀더"]), "정리함":("misc",["정리함"]), "보관함":("misc",["보관함"]),
 "클립":("misc",["클립"]), "고리":("misc",["고리"]), "후크":("misc",["후크"]), "키링":("keyring",["열쇠고리"]),
 "열쇠고리":("keyring",["열쇠고리"]), "브러시":("brush",["브러시"]), "브러쉬":("brush",["브러시"]), "빗":("misc",["빗"]),
 "거치대":("misc",["거치대"]), "받침대":("misc",["받침대"]), "옷걸이":("hanger",["옷걸이"]), "행거":("hanger",["옷걸이"]), "바지걸이":("hanger",["옷걸이"]), "치마걸이":("hanger",["옷걸이"]),
 "피규어":("ornament",["작은 조각상"]), "장식":("ornament",["장식용품"]), "오너먼트":("ornament",["장식용품"]),
 "비누받침":("misc",["위생용품"]), "칫솔":("brush",["칫솔"]),
 # 진열·가구
 "선반":("furniture",["가구"]), "랙":("furniture",["가구"]), "수납장":("furniture",["가구"]), "책장":("furniture",["가구"]),
 "진열대":("furniture",["가구"]), "진열장":("furniture",["가구"]), "진열 선반":("furniture",["가구"]), "선반대":("furniture",["가구"]), "테이블":("furniture",["가구"]), "탁자":("furniture",["가구"]), "책상":("furniture",["가구"]),
 "캐비닛":("furniture",["가구"]), "서랍장":("furniture",["가구"]), "화장대":("furniture",["가구"]), "사물함":("furniture",["가구"]),
 "의자":("chair",["의자"]), "스툴":("chair",["의자"]), "카트":("furniture",["가구"]), "트롤리":("furniture",["가구"]),
 # 포장
 "상자":("box",["상자","포장용기"]), "박스":("box",["상자","포장용기"]), "선물상자":("box",["상자","포장용기"]), "포장상자":("box",["상자","포장용기"]),
 "포장용기":("pack",["포장용기","상자","케이스"]), "포장재":("pack",["포장용기"]), "봉투":("envelope",["봉투","포장대"]), "포대":("shopping_bag",["포대"]),
 "마개":("closure",["마개","캡"]), "뚜껑":("closure",["뚜껑","캡"]), "캡":("closure",["캡","마개"]),
 "병":("bottle_pack",["병"]), "용기":("pack",["용기","상자","케이스"]), "트레이":("tray",["쟁반","트레이"]), "펄프 성형품":("tray",["트레이"]), "펄프 몰드":("tray",["트레이"]), "몰드 펄프":("tray",["트레이"]), "받침 트레이":("tray",["쟁반","트레이"]), "아이스박스":("pack",["상자"]),
 # 기타 행사 물품
 "우산":("umbrella",["우산"]), "양산":("umbrella",["양산"]), "파라솔":("umbrella",["파라솔"]), "텐트":("tent",["텐트"]),
 "조명":("lamp",["조명"]), "램프":("lamp",["램프"]), "마네킹":("mannequin",["마네킹"]), "부채":("fan",["부채"]),
 "명함":("print",["인쇄물"]), "포토북":("print",["사진","인쇄물"]), "사진집":("print",["사진","인쇄물"]), "그림책":("print",["그림책"]),
 "수납통":("misc",["보관함"]), "수납함":("misc",["보관함"]), "수납 박스":("misc",["보관함"]), "주전자":("kitchen",["주방용품"]),
 "인형":("pet_or_toy",["인형"]), "봉제":("pet_or_toy",["인형","완구"]), "장갑":("glove",["장갑"]), "주방장갑":("textile",["방직용 섬유"]),
 "패치":("textile",["방직용 섬유"]), "테이프":("tape",["테이프"]), "액자":("frame",["액자","그림틀","사진틀"]), "사진틀":("frame",["사진틀"]), "그림틀":("frame",["그림틀"]),
 "도장":("stamp",["스탬프"]), "스탬프":("stamp",["스탬프"]), "화이트보드":("board",["보드"]),
}

MATERIALS = [  # (직원 말, 재질 그룹, 코드표에서 맞출 말)
 ("냉매제","chemical",["조제품"]), ("냉매","chemical",["조제품"]), ("젤","chemical",["조제품"]), ("고흡수성 수지","chemical",["조제품"]),
 ("스테인리스","steel",["스테인리스강","철강","금속"]), ("스텐","steel",["스테인리스강","철강"]), ("철제","steel",["철강","금속"]),
 ("철강","steel",["철강","금속"]), ("강철","steel",["철강"]), ("스틸","steel",["철강","금속"]), ("금속","metal",["금속","철강","비금속"]),
 ("알루미늄","aluminium",["알루미늄"]), ("황동","copper",["구리"]), ("구리","copper",["구리"]), ("아연합금","zinc",["아연"]), ("아연","zinc",["아연"]),
 ("합성피혁","plastic_sheet",["플라스틱 시트","플라스틱"]), ("인조가죽","plastic_sheet",["플라스틱 시트","플라스틱"]),
 ("PVC","plastic",["플라스틱","폴리염화비닐","염화비닐"]), ("폴리염화비닐","plastic",["플라스틱","폴리염화비닐","염화비닐"]),
 ("PU","plastic",["플라스틱","폴리우레탄"]), ("폴리우레탄","plastic",["플라스틱","폴리우레탄"]),
 ("PET","plastic",["플라스틱","에틸렌테레프탈레이트"]), ("PP","plastic",["플라스틱","프로필렌"]), ("폴리프로필렌","plastic",["플라스틱","프로필렌"]), ("PS","plastic",["플라스틱","스티렌"]),
 ("폴리스티렌","plastic",["플라스틱","스티렌"]), ("PE","plastic",["플라스틱","에틸렌의중합체","에틸렌중합체"]), ("폴리에틸렌","plastic",["플라스틱","에틸렌의중합체","에틸렌중합체"]), ("ABS","plastic",["플라스틱"]),
 ("아크릴","plastic",["플라스틱","아크릴"]), ("합성수지","plastic",["플라스틱"]), ("수지","plastic",["플라스틱"]), ("생분해","plastic",["플라스틱"]), ("EVA","plastic",["플라스틱"]), ("EPP","plastic",["플라스틱"]), ("실리콘","plastic",["플라스틱"]),
 ("플라스틱","plastic",["플라스틱"]), ("비닐","plastic",["플라스틱"]), ("타포린","plastic_sheet",["플라스틱 시트","플라스틱"]),
 ("페이턴트","leather",["페이턴트 레더"]), ("천연가죽","leather",["가죽"]), ("소가죽","leather",["가죽"]), ("가죽","leather",["가죽"]),
 ("부직포","textile",["부직포","방직용 섬유"]), ("펠트","textile",["펠트","방직용 섬유"]), ("면","cotton",["면","방직용 섬유"]),
 ("코튼","cotton",["면","방직용 섬유"]), ("린넨","textile",["아마","방직용 섬유"]), ("마","textile",["아마","방직용 섬유"]),
 ("레이온","textile",["재생섬유","인조섬유","방직용 섬유"]), ("비스코스","textile",["재생섬유","인조섬유","방직용 섬유"]),
 ("폴리에스테르","synthetic",["합성섬유","인조섬유","방직용 섬유"]), ("폴리에스터","synthetic",["합성섬유","인조섬유","방직용 섬유"]),
 ("나일론","synthetic",["합성섬유","인조섬유","방직용 섬유"]), ("합성섬유","synthetic",["합성섬유","인조섬유","방직용 섬유"]),
 ("극세사","synthetic",["합성섬유","인조섬유","방직용 섬유"]), ("캔버스","cotton",["면","방직용 섬유"]), ("직물","textile",["방직용 섬유"]),
 ("섬유","textile",["방직용 섬유"]), ("메쉬","textile",["방직용 섬유"]), ("니트","knit",["편물","방직용 섬유"]), ("편물","knit",["편물"]),
 ("골판지","corrugated",["골판지","판지"]), ("판지","paperboard",["판지","종이"]), ("마분지","paperboard",["판지"]),
 ("펄프","pulp",["제지용펄프","펄프"]), ("종이","paper",["종이"]), ("크라프트","paper",["종이"]), ("지제","paper",["종이"]),
 ("대나무","bamboo",["대나무","목재"]), ("목재","wood",["목재","목제"]), ("나무","wood",["목재","목제"]), ("원목","wood",["목재","목제"]),
 ("MDF","wood",["섬유판","목재"]), ("합판","wood",["합판","목재"]),
 ("유리","glass",["유리"]), ("도자기","porcelain",["자기","도자"]), ("자기","porcelain",["자기"]), ("세라믹","ceramic",["도자"]),
 ("도기","ceramic",["도자"]), ("석기","ceramic",["도자"]), ("고무","rubber",["고무"]),
]
TEXTILES={"textile","cotton","synthetic","knit"}
PLASTICS={"plastic","plastic_sheet"}

# (kind, material group) -> headings.  '*' = any material.  pseudo-groups: textile_any, plastic_any, metal_any
KIND_HEADING = {
 ("bag","*"):["4202"], ("pouch","plastic_any"):["4202","3923","3926"], ("pouch","textile_any"):["4202","6307"],
 ("pouch","leather"):["4202"], ("pouch","*"):["4202"],
 ("shopping_bag","paper"):["4819"], ("shopping_bag","paperboard"):["4819"], ("shopping_bag","plastic_any"):["3923","4202"],
 ("shopping_bag","textile_any"):["4202"],
 ("tableware","plastic_any"):["3924","3923"], ("tableware","steel"):["7323","9617"], ("tableware","aluminium"):["7615"],
 ("tableware","porcelain"):["6911"], ("tableware","ceramic"):["6912"], ("tableware","glass"):["7013"],
 ("tableware","wood"):["4419"], ("tableware","bamboo"):["4419"], ("tableware","paper"):["4823"], ("tableware","paperboard"):["4823"], ("tableware","pulp"):["4823"],
 ("tableware","textile_any"):["6302"], ("tableware","copper"):["7418"],
 ("kitchen","plastic_any"):["3924"], ("kitchen","steel"):["7323"], ("kitchen","aluminium"):["7615"],
 ("kitchen","porcelain"):["6911"], ("kitchen","ceramic"):["6912"], ("kitchen","glass"):["7013"], ("kitchen","wood"):["4419"],
 ("kitchen","bamboo"):["4419"],
 ("tumbler","steel"):["9617","7323"], ("tumbler","plastic_any"):["3924","9617"], ("tumbler","glass"):["7013"],
 ("tumbler","porcelain"):["6911"], ("tumbler","ceramic"):["6912"],
 ("vacuum","*"):["9617"],
 ("cutlery","steel"):["8215"], ("cutlery","metal_any"):["8215"], ("cutlery","plastic_any"):["3924"],
 ("cutlery","wood"):["4419"], ("cutlery","bamboo"):["4419"],
 ("print","*"):["4911"], ("print","plastic_any"):["4911","3926"], ("postcard","*"):["4909"], ("calendar","*"):["4910"],
 ("label","paper"):["4821"], ("label","paperboard"):["4821"], ("label","plastic_any"):["3919"], ("label","*"):["4821","3919"],
 ("stationery","*"):["4820"], ("stationery","plastic_any"):["3926"], ("pen","*"):["9608"],
 ("apron","knit"):["6114"], ("apron","coated_textile"):["6210"], ("apron","textile_any"):["6211"], ("apron","plastic_any"):["3926"], ("scarf","knit"):["6117"], ("scarf","textile_any"):["6214"],
 ("table_linen","textile_any"):["6302"], ("table_linen","paper"):["4818"], ("table_linen","pulp"):["4818"], ("table_linen","plastic_any"):["3924"],
 ("blanket","textile_any"):["6301"], ("cushion","*"):["9404"],
 ("textile","textile_any"):["6307"], ("textile","plastic_any"):["3926"], ("textile","*"):["6307"],
 ("banner","textile_any"):["6307"], ("banner","plastic_any"):["3926"], ("banner","paper"):["4911"],
 ("pet_or_toy","*"):["9503","6307","3926"],
 ("case","plastic_any"):["3926","4202","3923"], ("case","textile_any"):["4202"], ("case","leather"):["4202"],
 ("case","paperboard"):["4819","4202"], ("case","paper"):["4819"], ("case","*"):["4202","3926"],
 ("headwear","*"):["6505"], ("headwear","paper"):["6504","6506"],
 ("knife","metal_any"):["8211"], ("knife","plastic_any"):["3924"], ("knife","wood"):["4419"], ("knife","bamboo"):["4419"], ("knife","*"):["8211"],
 ("tshirt","*"):["6109"],
 ("badge","*"):["7117"], ("magnet","*"):["8505"], ("socks","*"):["6115"],
 ("scrubber","textile_any"):["6307"], ("scrubber","steel"):["7323"], ("scrubber","plastic_any"):["3924"], ("scrubber","*"):["6307"],
 ("poly_bag","plastic_any"):["3923"], ("poly_bag","paper"):["4819"], ("poly_bag","*"):["3923"],
 ("headwear","plastic_any"):["6506"], ("ice_pack","chemical"):["3824"], ("ice_pack","plastic_any"):["3926"], ("ice_pack","*"):["3824","3926"],
 ("cushioning","*"):["3921","3923"], ("cushioning","plastic_any"):["3921","3923"],
 ("misc","plastic_any"):["3926"], ("misc","steel"):["7326"], ("misc","metal_any"):["7326","8302"], ("misc","wood"):["4421"],
 ("misc","aluminium"):["7616"], ("misc","zinc"):["7907"], ("misc","rubber"):["4016"], ("misc","textile_any"):["6307"], ("misc","paperboard"):["4823"],
 ("misc","paper"):["4823"], ("misc","glass"):["7020"], ("misc","porcelain"):["6914"], ("misc","ceramic"):["6914"],
 ("keyring","zinc"):["7907"], ("keyring","aluminium"):["7616"], ("keyring","metal_any"):["7326","8308"], ("keyring","plastic_any"):["3926"], ("keyring","leather"):["4205"],
 ("brush","*"):["9603"], ("hanger","plastic_any"):["3924"], ("hanger","steel"):["7326"], ("hanger","wood"):["4421"],
 ("ornament","plastic_any"):["3926"], ("ornament","metal_any"):["8306"], ("ornament","porcelain"):["6913"],
 ("ornament","ceramic"):["6913"], ("ornament","glass"):["7018","7020"], ("ornament","wood"):["4420"],
 ("furniture","*"):["9403"], ("chair","*"):["9401"],
 ("box","corrugated"):["4819"], ("box","paperboard"):["4819"], ("box","paper"):["4819"], ("box","plastic_any"):["3923"],
 ("box","wood"):["4415","4420"], ("box","steel"):["7310"], ("box","aluminium"):["7612"],
 ("pack","plastic_any"):["3923"], ("pack","pulp"):["4823"], ("pack","paper"):["4819"], ("pack","paperboard"):["4819"], ("pack","corrugated"):["4819"],
 ("pack","steel"):["7310"], ("pack","aluminium"):["7612"], ("pack","glass"):["7010"],
 ("envelope","paper"):["4819","4817"], ("envelope","plastic_any"):["3923"],
 ("closure","plastic_any"):["3923"], ("closure","metal_any"):["8309"], ("closure","rubber"):["4016"],
 ("bottle_pack","plastic_any"):["3923"], ("bottle_pack","glass"):["7010"], ("bottle_pack","aluminium"):["7612"],
 ("glove","knit"):["6116"], ("glove","textile_any"):["6216","6307"], ("glove","plastic_any"):["3926"], ("glove","rubber"):["4015"],
 ("tape","plastic_any"):["3919"], ("tape","paper"):["4823","4811"], ("tape","*"):["3919","4823"],
 ("frame","wood"):["4414"], ("frame","plastic_any"):["3926"], ("frame","metal_any"):["8306"],
 ("toothpick","wood"):["4421"], ("toothpick","bamboo"):["4421"], ("toothpick","plastic_any"):["3926"], ("toothpick","metal_any"):["7326"],
 ("paper_tw","paper"):["4823"], ("paper_tw","paperboard"):["4823"], ("paper_tw","pulp"):["4823"], ("paper_tw","plastic_any"):["3924"], ("paper_tw","*"):["4823"],
 ("tray","paper"):["4823"], ("tray","paperboard"):["4823"], ("tray","pulp"):["4823"], ("tray","plastic_any"):["3924","3923"],
 ("tray","wood"):["4419"], ("tray","bamboo"):["4419"], ("tray","steel"):["7323"], ("tray","aluminium"):["7615"],
 ("tag","paper"):["4821"], ("tag","paperboard"):["4821"], ("tag","plastic_any"):["3926"], ("tag","textile_any"):["5807"], ("tag","leather"):["4205"],
 ("clip","plastic_any"):["3926"], ("clip","metal_any"):["7326"], ("clip","wood"):["4421"], ("clip_office","metal_any"):["8305"], ("clip_office","plastic_any"):["3926"],
 ("sheet","plastic_any"):["3920"], ("sheet_layered","plastic_any"):["3921"],
 ("umbrella","*"):["6601"], ("tent","*"):["6306"], ("lamp","*"):["9405"], ("mannequin","*"):["9618"],
 ("fan","plastic_any"):["3926"], ("fan","paper"):["4823"], ("fan","paperboard"):["4823"], ("fan","textile_any"):["6307"],
 ("fan","wood"):["4421"], ("fan","bamboo"):["4421","4602"], ("fan","feather"):["6701"], ("stamp","*"):["9611"], ("board","*"):["9610"],
}
# 재질 없이도 호가 하나로 정해지는 종류 (보류 안 함)
def headings_for(kind, group):
    pseudo=[group]
    if group in TEXTILES: pseudo.append("textile_any")
    if group in PLASTICS or group=="coated_textile": pseudo.append("plastic_any")
    if group in {"steel","aluminium","copper","base_metal","metal","zinc"}: pseudo.append("metal_any")
    for g in pseudo:
        if (kind,g) in KIND_HEADING: return KIND_HEADING[(kind,g)]
    return KIND_HEADING.get((kind,"*"))
def all_headings(kind):
    return sorted({h for (k,g),hs in KIND_HEADING.items() if k==kind for h in hs})
