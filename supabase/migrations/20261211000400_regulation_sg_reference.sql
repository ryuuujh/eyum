-- Reviewed public rule metadata. The separately licensed HS catalogue is imported privately.
insert into public.regulation_reference_data (country_code, reference_key, payload)
values ('sg', 'rules', $sg_rules${
  "guides": {
    "classification": {
      "name": "싱가포르 세관 · HS/CA 품목 분류",
      "url": "https://www.customs.gov.sg/doing-business/business-resources/hs-classification-of-goods/find-my-harmonised-system-code/",
      "checked_on": "2026-11-30"
    },
    "permit": {
      "name": "싱가포르 세관 · 수입허가",
      "url": "https://www.customs.gov.sg/doing-business/import-operations/import-procedures/obtain-a-customs-import-permit/",
      "checked_on": "2026-11-30"
    },
    "food": {
      "name": "싱가포르 식품청 · 식품별 수입 요건",
      "url": "https://www.sfa.gov.sg/food-import-export/commercial-imports/import-requirements-for-food-food-products",
      "checked_on": "2026-11-30"
    },
    "clearance": {
      "name": "싱가포르 세관 · 통관 서류",
      "url": "https://www.customs.gov.sg/doing-business/import-operations/import-procedures/documents-for-clearance-of-goods/",
      "checked_on": "2026-11-30"
    },
    "licence": {
      "name": "싱가포르 식품청 · 수입자 등록·면허",
      "url": "https://www.sfa.gov.sg/food-import-export/licence-permit-registration/requirements-for-licence-permit-registration-for-import-export",
      "checked_on": "2026-11-30"
    }
  },
  "feedback_url": "https://csp.sfa.gov.sg/feedback",
  "version": "2026-12-08.1",
  "sources": {
    "sg_food_reg_35": {
      "id": "sg_food_reg_35",
      "title": "싱가포르 식품규정 제35조 · 즉석섭취식품의 정의와 미생물 기준",
      "url": "https://sso.agc.gov.sg/SL/SFA1973-RG1?ProvIds=P1III-P4_29-#pr35-",
      "section": "Regulation 35(1), (1A) and (2) — Microbiological standards",
      "quote": [
        "without the need for cooking or any other form of processing to eliminate, or reduce"
      ],
      "checked_on": "2026-12-08"
    },
    "sg_food_schedule_11": {
      "id": "sg_food_schedule_11",
      "title": "싱가포르 식품규정 부속표 11 · 식품별 미생물 기준",
      "url": "https://sso.agc.gov.sg/SL/SFA1973-RG1?ProvIds=Sc11-",
      "section": "Eleventh Schedule — Microbiological standards for food",
      "quote": [
        "Microbiological standards for food"
      ],
      "checked_on": "2026-12-08"
    },
    "sfa_classification_faq": {
      "id": "sfa_classification_faq",
      "title": "싱가포르 식품청(SFA) · 일반 식품 분류 FAQ",
      "url": "https://www.sfa.gov.sg/food-import-export/general-classification-of-food-food-products/classification-of-general-food-food-products",
      "section": "FAQ: What are some common mistakes made by importers, exporters or transhippers when classifying their products?",
      "quote": [
        "Another common mistake is the incorrect classification of products that contain a small amount of meat or animal fat/oil (e.g. instant noodles that contain chicken oil) must be assessed and approved by SFA.",
        "You should submit all the following information with supporting documents to SFA via the Online Feedback Form: country of origin of final product; country of origin of raw meat and/or animal fat used; processing flow chart including the heat treatment process (i.e. heat temperature and duration); composition of ingredients (with percentage of meat/animal fat in the final product); importer details (UEN and SFA licence number)"
      ],
      "checked_on": "2026-12-05",
      "page_updated_on": "2026-10-12",
      "document": "일반 식품 분류(FAQ·분류표)"
    },
    "sfa_classification_table": {
      "id": "sfa_classification_table",
      "title": "싱가포르 식품청(SFA) · 일반 식품 분류표(Processed Eggs)",
      "url": "https://www.sfa.gov.sg/food-import-export/general-classification-of-food-food-products/classification-of-general-food-food-products",
      "section": "Classification table: Eggs / Processed Eggs",
      "quote": [
        "Processed Eggs: salted and preserved eggs; liquid and powdered eggs; cooked eggs (e.g. hard-boiled eggs and omelette)",
        "Meat: They include products containing meat, animal oil, and fat such as chicken meat powder and lard."
      ],
      "checked_on": "2026-12-05",
      "page_updated_on": "2026-10-12",
      "document": "일반 식품 분류(FAQ·분류표)",
      "note": "달걀이 다른 원료에 섞인 가공식품(면·반죽 등)을 어느 분류로 보는지는 이 표에 적혀 있지 않다."
    },
    "sfa_import_eggs": {
      "id": "sfa_import_eggs",
      "title": "싱가포르 식품청(SFA) · 품목별 수입 요건(Eggs & Egg Products)",
      "url": "https://www.sfa.gov.sg/food-import-export/commercial-imports/import-requirements-for-food-food-products",
      "section": "Eggs and Egg Products: What food or food products must meet the import requirements …? · Step 1·Step 2·Step 3",
      "quote": [
        "Food or food products classified as ‘Eggs & Egg Products’ such as shell eggs, salted eggs, liquid eggs, and omelettes must meet the import requirements imposed on this category of food or food products.",
        "To check if your food or food product falls under ‘Eggs & Egg Products’, use the Food and Related Products Classification Tool.",
        "Processed eggs may only be imported from SFA-approved sources.",
        "If your products meet SFA’s veterinary conditions, please obtain the required health certificates from your supplier. Each import consignment must be accompanied by a health certificate issued by the Competent Authority of the exporting country or region.",
        "You must comply with these requirements before you apply for an import permit to bring Eggs & Egg Products into Singapore.",
        "Processed eggs: Your supplier must comply with the labelling requirements for processed eggs."
      ],
      "checked_on": "2026-12-05",
      "page_updated_on": "2026-11-27",
      "note": "2026-12-05 페이지 HTML을 직접 받아 Eggs 절 Step 1~3을 끝까지 대조했다. 요건은 ‘Eggs & Egg Products’로 분류되는 수입 품목에 적용되고, 분류는 SFA 분류 도구로 확인하라고 안내한다. 조리된 식사의 구성품인 달걀에 대한 문장은 이 절에 없다."
    },
    "sfa_product_codes": {
      "id": "sfa_product_codes",
      "title": "SFA TradeNet 가공식품 제품 코드표(PDF) · 1224 MEALS CONTAINING COOKED EGGS",
      "url": "https://www.sfa.gov.sg/docs/default-source/tools-and-resources/product-codes-for-tradenet/product-code-for-processed-food-and-food-appliances.pdf#page=32",
      "section": "Product code for processed food and food appliances, p.32, code 1224",
      "quote": [
        "1224 MEALS CONTAINING COOKED EGGS"
      ],
      "checked_on": "2026-12-05",
      "note": "담당자가 검토 중 제시한 행(32쪽 1224번)이다. 2026-12-05 이 주소가 404를 돌려줘 앱 작업자가 원본 PDF를 직접 대조하지 못했다. 조리된 식사의 분류를 확정하는 근거로 쓰지 않고, 분류를 현지 수입자/SFA에 확인하라는 안내에만 쓴다."
    },
    "sfa_overseas_accreditation": {
      "id": "sfa_overseas_accreditation",
      "title": "싱가포르 식품청(SFA) · 해외 시설 승인(Overseas Accreditation)",
      "url": "https://www.sfa.gov.sg/food-import-export/accreditation-of-overseas-farms-establishments/overseas-accreditation-of-food-food-products",
      "section": "Food products that require overseas accreditation (Processed Eggs; Meat & Meat Products)",
      "quote": [
        "All overseas sources of the following specific food products must be accredited by SFA before they can be imported into Singapore.",
        "Processed Eggs (e.g. powdered, pasteurised, and whole egg forms)",
        "Accreditation must be submitted directly to SFA by the Competent Authority of the exporting country or region.",
        "Overseas egg processing establishments from approved countries/regions can apply for accreditation to export processed eggs."
      ],
      "checked_on": "2026-12-05",
      "page_updated_on": "2026-11-23",
      "note": "같은 페이지의 육류 함량 5% 미만 문구(시설 승인 대신 제품 승인)는 이 앱이 수치 기준으로 쓰지 않는다. 소량 함유 여부는 사용자 답과 SFA 확인으로 정한다. 가공란 시설 승인은 승인 수출국·지역의 시설만 신청할 수 있다(2026-12-05 HTML 대조)."
    },
    "sfa_approved_countries": {
      "id": "sfa_approved_countries",
      "title": "SFA 승인 수출국 목록(PDF) · 육류·달걀·달걀 제품",
      "url": "https://www.sfa.gov.sg/api/assets/fad4b1a6-6a31-4526-953a-22d81b46135a",
      "section": "List of countries/regions approved to export meat and meat products, table eggs and egg products … (Last updated 14 July 2026), row 41 SOUTH KOREA, Egg columns",
      "quote": [
        "41 SOUTH KOREA (s) o o A1 o …",
        "A1 Minimum heat treatment required (as per SFA veterinary import conditions) for all products",
        "o Not approved"
      ],
      "checked_on": "2026-12-05",
      "page_updated_on": "2026-07-14",
      "note": "PDF 글자 추출로 읽었다. 달걀 열을 Shell(비방사)·Shell(방사)·Shell(살균)·Processed·Salted/Preserved 순으로 읽으면 한국은 가공란 ‘A1’(최소 열처리 조건), 염장·보존란 ‘o’(미승인)이다. 표의 열 정렬은 원본 PDF에서 사람이 대조해야 한다."
    },
    "sfa_import_overview": {
      "id": "sfa_import_overview",
      "title": "싱가포르 식품청(SFA) · 상업용 식품 수입 절차",
      "url": "https://www.sfa.gov.sg/food-import-export/commercial-imports/what-you-need-to-know-for-import-of-food",
      "section": "Licence/registration · Import permit · Fees",
      "quote": [
        "For every consignment of imports, you must apply for an import permit using TradeNet.",
        "Certain types of food or food products (e.g. eggs) can only be imported from overseas establishments accredited by SFA.",
        "Fees: Processed eggs (salted/preserved eggs) $62; Other processed egg products $22; Processed food: no fees"
      ],
      "checked_on": "2026-12-05",
      "page_updated_on": "2026-10-28"
    }
  },
  "facts": {
    "sg_heating_purpose": {
      "id": "sg_heating_purpose",
      "scope": "product",
      "label": "섭취 전 가열 목적",
      "why": "안전 확보를 위한 조리가 필요한지에 따라 싱가포르에서 확인할 미생물 기준이 달라집니다.",
      "ask": "판매되는 완제품을 먹기 전에 식품 안전을 위해 미생물을 제거하거나 줄이는 가열 조리가 필요한지",
      "evidence": "제조사 제품 규격서·섭취 방법·가열 목적에 관한 제조사 회신",
      "question_kind": "sg_heating_purpose",
      "default_question": "제조사 기준으로 이 완제품은 먹기 전에 식품 안전을 위한 가열 조리가 필요한가요?",
      "help": "‘뜨거운 물을 붓는다’나 가열 시간만으로는 목적을 알 수 없습니다. 단순히 데우거나 물에 불리는 과정인지, 안전을 위해 익히는 과정인지 제조사 자료에서 확인하세요.",
      "options": [
        {
          "value": "yes",
          "label": "안전을 위해 먹기 전에 익혀야 해요"
        },
        {
          "value": "no",
          "label": "그대로 먹거나 데우기·물에 불리기만 하면 돼요"
        },
        {
          "value": "unknown",
          "label": "가열 목적을 제조사에 확인할게요"
        }
      ],
      "wording": {
        "mode": "reviewed"
      },
      "source_ids": [
        "sg_food_reg_35",
        "sg_food_schedule_11"
      ],
      "affects": [
        "sg_rte_criteria_check"
      ]
    },
    "animal_ingredient": {
      "id": "animal_ingredient",
      "scope": "component",
      "label": "구성품의 동물성 원료 유무",
      "why": "동물성 원료가 들어가면 원료 종류에 따라 육류·유지 또는 가공란 관련 서류를 검토해요.",
      "ask": "이 구성품에 동물에서 온 원료(육류·유지·달걀·우유·수산물 등)가 들어가는지",
      "evidence": "원료 명세서·원재료 표시·공급처 회신",
      "question_kind": "animal",
      "default_question": "{대상}에 동물성 원료가 들어가나요?",
      "help": "원료 명세서나 공급처 회신에서 확인한 내용을 선택하세요. ‘있어요’이면 육류·유지인지, 달걀인지 이어서 확인해요.",
      "options": [
        {
          "value": "yes",
          "label": "동물성 원료가 있어요"
        },
        {
          "value": "no",
          "label": "동물성 원료가 없어요"
        },
        {
          "value": "unknown",
          "label": "공급처에 확인할게요"
        }
      ],
      "wording": {
        "mode": "checked",
        "topic": [
          [
            "동물성"
          ],
          [
            "원료",
            "성분"
          ]
        ],
        "exclude": [
          "육류",
          "고기",
          "유지",
          "지방",
          "기름",
          "달걀",
          "계란",
          "염장",
          "절인",
          "절이",
          "절여",
          "소금",
          "보존",
          "피단",
          "소량"
        ],
        "ask_verbs": [
          "들어가나요",
          "들어 있나요",
          "들어있나요",
          "포함되나요",
          "포함돼 있나요",
          "포함되어 있나요",
          "있나요",
          "쓰이나요",
          "쓰였나요",
          "사용되나요",
          "사용됐나요",
          "함유되나요",
          "적혀 있나요",
          "원료인가요"
        ]
      },
      "source_ids": [
        "sfa_classification_faq",
        "sfa_classification_table"
      ],
      "affects": [
        "meat_fat_origin_final",
        "meat_fat_origin_raw",
        "meat_fat_flow_chart",
        "meat_fat_composition",
        "meat_fat_importer",
        "egg_health_certificate",
        "egg_accredited_source",
        "egg_label"
      ],
      "known_from": "component.animal_ingredient (확인됨: 있음/없음) 또는 원재료의 알류 알레르기 표시(있음으로만 사용)"
    },
    "meat_or_animal_fat": {
      "id": "meat_or_animal_fat",
      "scope": "component",
      "label": "동물성 원료 종류 · 육류·동물성 유지",
      "why": "육류나 동물성 유지가 있으면 완제품이 SFA 평가 대상인지 이어서 확인해요.",
      "ask": "동물성 원료가 있는 구성품에 육류나 동물성 유지(지방·기름)가 들어가는지(우유·달걀·꿀만 있으면 아님)",
      "evidence": "원료 명세서·원재료 표시",
      "requires": {
        "fact": "animal_ingredient",
        "value": "yes"
      },
      "question_kind": "sg_meat_fat",
      "default_question": "{대상}의 동물성 원료에 육류나 동물성 지방·기름 중 하나라도 들어가나요?",
      "help": "닭기름·라드·소기름·고기 분말처럼 육류나 동물성 지방·기름이 하나라도 있으면 양이 적어도 ‘들어가요’입니다. 식물성 기름(대두유·참기름 등)과 우유·달걀·꿀은 육류·동물성 유지가 아니에요. 주원료인지, 완제품이 소량 함유 사례인지는 이 질문에서 정하지 않고 마지막에 완제품 기준으로 한 번 확인해요.",
      "options": [
        {
          "value": "yes",
          "label": "육류나 동물성 지방·기름 중 하나라도 들어가요"
        },
        {
          "value": "no",
          "label": "둘 다 들어가지 않아요 (식물성 기름·우유·달걀 등만)"
        },
        {
          "value": "unknown",
          "label": "공급처에 확인할게요"
        }
      ],
      "wording": {
        "mode": "reviewed"
      },
      "source_ids": [
        "sfa_classification_faq",
        "sfa_classification_table"
      ],
      "affects": [
        "meat_fat_origin_final",
        "meat_fat_origin_raw",
        "meat_fat_flow_chart",
        "meat_fat_composition",
        "meat_fat_importer"
      ]
    },
    "small_amount_case": {
      "id": "small_amount_case",
      "scope": "product",
      "label": "완제품의 SFA 소량 함유 사례 여부",
      "why": "완제품이 소량 함유 사례에 해당하는지에 따라 SFA 평가용 자료를 준비할지 달라져요.",
      "ask": "육류·유지가 든 구성품이 있을 때, 완제품이 FAQ의 ‘소량 함유’ 사례(예: 닭기름이 든 즉석면)에 해당하는지. 원문에 수치 기준은 없다",
      "evidence": "완제품 배합표(육류·유지 비율)와 FAQ 예시 비교, 판단이 어려우면 현지 수입자를 통한 SFA 확인",
      "requires": {
        "fact": "meat_or_animal_fat",
        "value": "yes",
        "any": true
      },
      "question_kind": "sg_small_amount",
      "default_question": "이 완제품({제품})이 SFA FAQ의 ‘소량 함유’ 사례에 해당하나요?",
      "help": "완제품 배합표에서 육류·유지 원료가 차지하는 비율을 확인하고, 공식 FAQ의 예시(닭기름이 든 즉석면)와 비교해 답하세요. 원문에는 수치 기준이 없습니다. 판단이 어려우면 ‘아직 판단하지 못했어요’를 고르고 현지 수입자를 통해 SFA에 확인하세요.",
      "options": [
        {
          "value": "yes",
          "label": "소량 함유 사례에 해당해요"
        },
        {
          "value": "no",
          "label": "해당하지 않아요 (육류·유지가 주원료)"
        },
        {
          "value": "unknown",
          "label": "아직 판단하지 못했어요"
        }
      ],
      "wording": {
        "mode": "reviewed"
      },
      "source_ids": [
        "sfa_classification_faq"
      ],
      "affects": [
        "meat_fat_origin_final",
        "meat_fat_origin_raw",
        "meat_fat_flow_chart",
        "meat_fat_composition",
        "meat_fat_importer"
      ]
    },
    "egg_ingredient": {
      "id": "egg_ingredient",
      "scope": "component",
      "label": "구성품의 달걀 원료 유무",
      "why": "달걀이 들어가면 그 형태와 수입 단위를 확인해 가공란 서류를 검토해요.",
      "ask": "동물성 원료가 있는 구성품에 달걀(가금류의 알)이 원료로 들어가는지",
      "evidence": "원재료 표시의 알류(난류) 알레르기 표시·원료 명세서",
      "requires": {
        "fact": "animal_ingredient",
        "value": "yes"
      },
      "question_kind": "sg_egg",
      "default_question": "{대상}에 달걀(계란·메추리알 등 가금류의 알)이 원료로 들어가나요?",
      "help": "원재료 표시의 알류(난류) 알레르기 표시나 원료 명세서에서 확인하세요. 제품 관리의 원재료가 ‘확인됨’이고 알류 표시가 있으면 묻지 않아요. 생선알은 이 질문의 달걀이 아니에요.",
      "options": [
        {
          "value": "yes",
          "label": "달걀이 들어가요"
        },
        {
          "value": "no",
          "label": "달걀이 들어가지 않아요"
        },
        {
          "value": "unknown",
          "label": "공급처에 확인할게요"
        }
      ],
      "wording": {
        "mode": "checked",
        "topic": [
          [
            "달걀",
            "계란"
          ]
        ],
        "exclude": [
          "형태",
          "삶은",
          "지단",
          "분말",
          "액상",
          "그대로",
          "자체",
          "오믈렛",
          "염장",
          "절인",
          "절이",
          "절여",
          "소금",
          "보존",
          "피단",
          "섞",
          "육류",
          "고기",
          "유지",
          "지방",
          "기름",
          "소량",
          "생선알"
        ],
        "ask_verbs": [
          "들어가나요",
          "들어 있나요",
          "들어있나요",
          "포함되나요",
          "포함돼 있나요",
          "포함되어 있나요",
          "있나요",
          "쓰이나요",
          "쓰였나요",
          "사용되나요",
          "사용됐나요",
          "함유되나요",
          "적혀 있나요",
          "원료인가요"
        ]
      },
      "source_ids": [
        "sfa_classification_table",
        "sfa_import_eggs"
      ],
      "affects": [
        "egg_health_certificate",
        "egg_accredited_source",
        "egg_label"
      ],
      "known_from": "component.ingredients (확인됨) 원재료 트리의 알류·난류 알레르기 표시(있음으로만 사용)"
    },
    "egg_item_form": {
      "id": "egg_item_form",
      "scope": "component",
      "label": "달걀의 형태 · 달걀 자체인지",
      "why": "달걀 자체로 들어가는지, 반죽이나 소스에 섞이는지에 따라 가공란 서류 검토가 달라져요.",
      "ask": "달걀이 삶은 달걀·지단(오믈렛)·액상·분말 달걀·염장 달걀처럼 달걀 자체의 형태로 들어가는지, 아니면 면·반죽·소스에 섞여 형태가 남지 않는지",
      "evidence": "제조 공정표·원료 명세서·제품 사진",
      "requires": {
        "fact": "egg_ingredient",
        "value": "yes"
      },
      "question_kind": "sg_egg_item",
      "default_question": "{대상}에 달걀이 삶은 달걀·지단·달걀 분말처럼 달걀 자체의 형태로 들어가나요?",
      "help": "SFA 분류표는 삶은 달걀·오믈렛, 액상·분말 달걀, 염장·보존 달걀을 가공란으로 듭니다. 달걀 분말을 반죽에 섞어 형태가 남지 않으면 ‘섞여 있어요’를 고르세요. 이 경우의 분류는 원문에 없어 현지 수입자 확인으로 남겨요.",
      "options": [
        {
          "value": "yes",
          "label": "달걀 자체 형태로 들어가요 (삶은 달걀·지단·액상·분말·염장 달걀 등)"
        },
        {
          "value": "no",
          "label": "다른 원료에 섞여 달걀 형태가 남지 않아요 (면·반죽·소스의 원료)"
        },
        {
          "value": "unknown",
          "label": "제조사에 확인할게요"
        }
      ],
      "wording": {
        "mode": "checked",
        "topic": [
          [
            "달걀",
            "계란"
          ],
          [
            "형태",
            "삶은",
            "지단",
            "분말",
            "액상",
            "그대로",
            "자체",
            "오믈렛"
          ]
        ],
        "exclude": [
          "염장",
          "절인",
          "절이",
          "절여",
          "소금",
          "보존",
          "피단",
          "섞",
          "육류",
          "고기",
          "소량",
          "수입",
          "식사",
          "도시락"
        ],
        "ask_verbs": [
          "들어가나요",
          "들어 있나요",
          "들어있나요",
          "포함되나요",
          "쓰이나요",
          "사용되나요"
        ]
      },
      "source_ids": [
        "sfa_classification_table",
        "sfa_overseas_accreditation"
      ],
      "affects": [
        "egg_health_certificate",
        "egg_accredited_source",
        "egg_label"
      ]
    },
    "egg_salted_preserved": {
      "id": "egg_salted_preserved",
      "scope": "component",
      "label": "달걀의 가공 · 염장·보존 달걀인지",
      "why": "염장·보존 처리한 달걀은 현지 수입자를 통해 적용할 요건을 따로 확인해요.",
      "ask": "달걀 자체 형태로 든 달걀이 소금에 절이거나 보존 처리한 달걀(염장 달걀·피단 등)인지",
      "evidence": "제조 공정표·원료 명세서",
      "requires": {
        "fact": "egg_item_form",
        "value": "yes"
      },
      "question_kind": "sg_egg_preserved",
      "default_question": "{대상}의 달걀이 소금에 절이거나 보존 처리한 달걀(예: 염장 달걀, 피단)인가요?",
      "help": "SFA 승인 수출국 목록은 가공란과 염장·보존 달걀을 다른 열로 나눕니다. 삶은 달걀·지단·액상·분말 달걀이면 ‘아니에요’를 고르세요.",
      "options": [
        {
          "value": "yes",
          "label": "염장·보존 달걀이에요"
        },
        {
          "value": "no",
          "label": "아니에요 (삶은 달걀·지단·액상·분말 등)"
        },
        {
          "value": "unknown",
          "label": "제조사에 확인할게요"
        }
      ],
      "wording": {
        "mode": "checked",
        "topic": [
          [
            "달걀",
            "계란"
          ],
          [
            "염장",
            "절인",
            "절이",
            "절여",
            "소금",
            "보존",
            "피단"
          ]
        ],
        "exclude": [
          "삶은",
          "지단",
          "분말",
          "액상",
          "오믈렛",
          "섞",
          "육류",
          "고기",
          "소량",
          "수입",
          "식사"
        ],
        "ask_verbs": [
          "달걀인가요",
          "계란인가요",
          "들어가나요",
          "쓰이나요",
          "사용되나요",
          "처리했나요",
          "처리한 것인가요"
        ]
      },
      "source_ids": [
        "sfa_classification_table",
        "sfa_approved_countries"
      ],
      "affects": [
        "egg_health_certificate",
        "egg_accredited_source",
        "egg_label"
      ]
    },
    "egg_import_unit": {
      "id": "egg_import_unit",
      "scope": "product",
      "label": "달걀 제품의 수입 단위 · 독립 품목인지",
      "why": "달걀을 독립 품목으로 수입하는지에 따라 가공란 위생증명서와 승인 시설 확인 여부가 달라져요.",
      "ask": "달걀 자체 형태의 달걀 제품을 그 자체로 독립 품목(단독 포장·거래 단위)으로 수입하는지, 아니면 조리된 식사(도시락·간편식 등)의 구성품으로 함께 들어가는지",
      "evidence": "포장 단위·상업송장의 품명·거래 계약서(판매 단위)",
      "requires": {
        "fact": "egg_item_form",
        "value": "yes",
        "any": true
      },
      "question_kind": "sg_egg_unit",
      "default_question": "이 완제품({제품})에서 달걀 제품을 독립 품목으로 수입하나요, 아니면 조리된 식사의 구성품으로 들어가나요?",
      "help": "포장 단위와 상업송장 품명을 보고 답하세요. 삶은 달걀·지단·달걀 분말처럼 달걀 제품만 단독으로 포장·거래하면 ‘독립 품목’, 도시락·볶음밥처럼 조리된 식사 안에 고명·재료로 들어가면 ‘조리된 식사의 구성품’입니다. 별도 포장 세트처럼 어느 쪽인지 정하기 어려우면 ‘정하지 못했어요’를 고르세요. 이 경우 현지 수입자를 통해 SFA에 분류를 확인해요.",
      "options": [
        {
          "value": "yes",
          "label": "달걀 제품을 독립 품목으로 수입해요 (달걀 제품만 단독 포장·거래)"
        },
        {
          "value": "no",
          "label": "조리된 식사의 구성품으로 들어가요 (도시락·간편식의 고명·재료)"
        },
        {
          "value": "unknown",
          "label": "정하지 못했어요 (별도 포장 세트 등 · 현지 수입자/SFA 확인)"
        }
      ],
      "wording": {
        "mode": "reviewed"
      },
      "source_ids": [
        "sfa_import_eggs",
        "sfa_product_codes"
      ],
      "affects": [
        "egg_health_certificate",
        "egg_accredited_source",
        "egg_label"
      ]
    }
  },
  "rules": [
    {
      "id": "sg_meat_fat_small_amount",
      "version": "2",
      "title": "소량 육류·동물성 유지 함유 식품의 SFA 평가·승인",
      "summary": "SFA 분류 FAQ는 소량의 육류나 동물성 유지·기름이 든 제품(예: 닭기름이 든 즉석면)을 잘못 분류하는 일이 흔하며 이런 제품은 SFA의 평가·승인을 받아야 한다고 안내한다. 평가 요청 때 완제품 원산지, 원료 육류·유지 원산지, 열처리 온도·시간이 담긴 공정도, 완제품 내 육류·유지 비율이 담긴 배합, 수입자 UEN·SFA 면허번호를 제출한다. ‘소량’의 수치 기준은 원문에 없다. 우유·달걀처럼 육류·유지가 아닌 동물성 원료만 있으면 대상이 아니다.",
      "applies": {
        "country": "SG",
        "scope": "싱가포르로 상업 수입하는 식품 중 육류·동물성 유지가 소량 들어간 제품",
        "origin": "원산국 제한 문구 없음(모든 수출국)"
      },
      "exceptions": [
        "우유·달걀·꿀처럼 육류·동물성 유지가 아닌 동물성 원료만 있으면 이 규칙의 대상이 아니다(분류표의 Meat 정의).",
        "육류·유지가 주원료인 제품은 이 FAQ 항목이 아니라 Meat & Meat Products 요건으로 따로 확인한다(이 규칙에서 판단하지 않음)."
      ],
      "facts": [
        "animal_ingredient",
        "meat_or_animal_fat",
        "small_amount_case"
      ],
      "documents": [
        {
          "id": "meat_fat_origin_final",
          "name": "완제품 원산지",
          "owner": "수출자",
          "timing": "수입 전 · SFA 평가 요청 때",
          "required_when": "육류·유지 포함 구성품이 있고 완제품이 소량 함유 사례에 해당",
          "source_ids": [
            "sfa_classification_faq"
          ]
        },
        {
          "id": "meat_fat_origin_raw",
          "name": "육류·동물성 유지 원료의 원산지",
          "owner": "원료 공급처·수출자",
          "timing": "수입 전 · SFA 평가 요청 때",
          "required_when": "같음",
          "source_ids": [
            "sfa_classification_faq"
          ]
        },
        {
          "id": "meat_fat_flow_chart",
          "name": "열처리 온도와 시간이 담긴 제조 공정도",
          "owner": "제조사",
          "timing": "수입 전 · SFA 평가 요청 때",
          "required_when": "같음",
          "source_ids": [
            "sfa_classification_faq"
          ]
        },
        {
          "id": "meat_fat_composition",
          "name": "완제품 내 육류·동물성 유지 비율이 포함된 원료 배합 자료",
          "owner": "제조사",
          "timing": "수입 전 · SFA 평가 요청 때",
          "required_when": "같음",
          "source_ids": [
            "sfa_classification_faq"
          ]
        },
        {
          "id": "meat_fat_importer",
          "name": "수입자 UEN과 SFA 면허번호",
          "owner": "현지 수입자",
          "timing": "수입 전 · SFA 평가 요청 때",
          "required_when": "같음",
          "source_ids": [
            "sfa_classification_faq"
          ]
        }
      ],
      "sources": [
        "sfa_classification_faq",
        "sfa_classification_table",
        "sfa_overseas_accreditation"
      ],
      "expected": {
        "questions": "동물성 원료 유무가 미확인인 구성품 → 동물성 원료 유무. ‘있음’인 구성품 → 육류·유지 포함 여부. 하나라도 포함 → 완제품의 소량 함유 사례 여부(한 번).",
        "documents": "소량 함유 사례 ‘해당’일 때만 5종(완제품 원산지, 원료 육류·유지 원산지, 열처리 공정도, 육류·유지 비율 배합, 수입자 UEN·SFA 면허번호)과 SFA Online Feedback Form 제출. 승인 여부는 SFA 회신 전까지 미확인.",
        "exceptions": "육류·유지가 없거나 우유·달걀만 → 해당 없음. 주원료(소량 아님) → 이 항목 해당 없음 + 육류 제품 요건 별도 확인. 모름·미답 → 판정 대기."
      }
    },
    {
      "id": "sg_processed_egg",
      "version": "2",
      "title": "가공란(Processed Eggs)의 승인 출처·위생증명서",
      "summary": "SFA 품목별 수입 요건은 ‘Eggs & Egg Products’로 분류되는 수입 품목(예: 껍질째 달걀, 염장 달걀, 액상 달걀, 오믈렛)에 적용되며, 해당 여부는 SFA 분류 도구로 확인하라고 안내한다. 가공란은 SFA가 승인한 출처에서만 수입할 수 있고(해외 시설 승인은 승인 수출국·지역의 시설이 수출국 관할 당국을 통해 신청), SFA 수의 조건을 충족하는 제품은 선적마다 수출국 관할 당국이 발급한 위생증명서를 동봉하며, 이 요건을 갖춘 뒤 수입허가를 신청한다. 공급처는 가공란 표시 요건을 지켜야 한다. 조리된 식사의 구성품으로 든 달걀에 대한 문장은 이 절에 없다. 승인 수출국 목록은 가공란과 염장·보존 달걀을 다른 열로 나눈다.",
      "applies": {
        "country": "SG",
        "scope": "‘Eggs & Egg Products’로 분류되는 상업 수입 품목 중 가공란(삶은 달걀·오믈렛, 액상·분말 달걀, 염장·보존 달걀)",
        "origin": "SFA 승인 수출국·승인 시설(생산국 행을 승인 수출국 목록에서 대조)"
      },
      "exceptions": [
        "달걀이 면·반죽·소스에 섞여 달걀 형태가 남지 않으면 원문의 가공란 사례가 아니다. 그 제품의 분류는 원문에 없어 현지 수입자 확인으로 남긴다.",
        "달걀 제품이 조리된 식사(도시락 등)의 구성품이면 완제품의 분류를 이 규칙으로 정하지 않는다. 수입 품목의 분류를 SFA 분류 도구·현지 수입자로 확인한다(가공식품 코드표에 조리된 달걀이 든 식사 코드가 따로 있다는 안내는 원본 대조 전).",
        "생선알은 분류표상 Fish & Fish Products에 속해 이 규칙의 달걀이 아니다.",
        "염장·보존 달걀은 승인 수출국 목록의 별도 열이라 생산국 행의 수입 가능 여부부터 현지 수입자/SFA 확인이 필요하다."
      ],
      "facts": [
        "animal_ingredient",
        "egg_ingredient",
        "egg_item_form",
        "egg_salted_preserved",
        "egg_import_unit"
      ],
      "documents": [
        {
          "id": "egg_health_certificate",
          "kind": "submit",
          "name": "수출국 관할 당국 발급 위생증명서(Health Certificate)",
          "owner": "제조사·수출국 관할 당국",
          "timing": "선적별 · 수입허가 신청 전",
          "required_when": "달걀 제품을 독립 품목으로 수입하고, 달걀 자체 형태이며 염장·보존 달걀이 아님(SFA 수의 조건 충족 제품)",
          "source_ids": [
            "sfa_import_eggs"
          ]
        },
        {
          "id": "egg_accredited_source",
          "kind": "prep",
          "name": "SFA 승인 해외 시설(가공란) 등록 확인",
          "owner": "수출국 관할 당국·제조사",
          "timing": "첫 수입 전",
          "required_when": "같음",
          "source_ids": [
            "sfa_overseas_accreditation",
            "sfa_import_overview",
            "sfa_approved_countries"
          ]
        },
        {
          "id": "egg_label",
          "kind": "prep",
          "name": "가공란 표시 요건 준수 확인",
          "owner": "제조사(공급처)",
          "timing": "선적 전",
          "required_when": "같음",
          "source_ids": [
            "sfa_import_eggs"
          ]
        }
      ],
      "sources": [
        "sfa_classification_table",
        "sfa_import_eggs",
        "sfa_overseas_accreditation",
        "sfa_approved_countries",
        "sfa_import_overview",
        "sfa_product_codes"
      ],
      "expected": {
        "questions": "동물성 원료 ‘있음’인 구성품 → 달걀 원료 유무(원재료 알류 표시가 확인돼 있으면 묻지 않음). 달걀 있음 → 달걀 자체 형태인지. 자체 형태 → 염장·보존 달걀인지. 자체 형태가 하나라도 있으면 → 완제품 기준으로 달걀 제품의 수입 단위(독립 품목 / 조리된 식사의 구성품 / 정하지 못함)를 한 번.",
        "documents": "독립 품목 + 달걀 자체 형태 + 염장·보존 아님일 때: 제출 서류 위생증명서(선적별), 준비 업무 SFA 승인 시설 확인(첫 수입 전)·가공란 표시 요건(선적 전). 한국 승인표의 A1 안내는 완제품 제조국이 대한민국으로 확인된 경우에만 참고로 붙인다.",
        "exceptions": "달걀 없음·섞여 형태 없음 → 해당 없음(섞인 경우 분류는 현지 수입자 확인 안내). 조리된 식사의 구성품 → 이 규칙으로 서류를 정하지 않고 판정 대기 · 현지 수입자/SFA 분류 확인. 수입 단위 ‘정하지 못함’ → 판정 대기 · 현지 수입자/SFA 확인. 염장·보존 달걀(독립 품목) → 판정 대기 · 현지 수입자/SFA 확인. 모름·미답 → 판정 대기."
      }
    },
    {
      "id": "sg_rte_heating",
      "version": "1",
      "title": "섭취 전 가열 목적과 미생물 기준",
      "summary": "싱가포르 식품규정 제35조는 안전을 위해 조리할 필요 없이 판매되는 식품을 즉석섭취식품으로 정의하며, 물을 부어 먹는 컵라면 등도 포함한다. 즉석섭취식품에는 부속표 11의 관련 기준이, 그 밖의 식품에는 해당 품목에 정해진 기준이 있으면 그 기준이 적용된다.",
      "applies": {
        "country": "SG",
        "scope": "제품 관리에서 구성품 식품유형을 떡류로 확인한 완제품부터 검토",
        "origin": "원산국 무관"
      },
      "exceptions": [
        "가열 목적 미확인 시 제조사에 확인한다. 포장 형태나 가열 시간만으로 완제품 분류를 확정할 수 없다."
      ],
      "facts": [
        "sg_heating_purpose"
      ],
      "documents": [
        {
          "id": "sg_rte_criteria_check",
          "kind": "prep",
          "name": "섭취 방법에 따른 미생물 기준 확인",
          "owner": "제조사·현지 수입자",
          "timing": "수입 전",
          "required_when": "제조사가 확인한 섭취 전 가열 목적에 따라 부속표 11의 해당 품목·기준 대조",
          "source_ids": [
            "sg_food_reg_35",
            "sg_food_schedule_11"
          ]
        }
      ],
      "sources": [
        "sg_food_reg_35",
        "sg_food_schedule_11"
      ],
      "expected": {
        "questions": "제품 관리에서 떡류로 확인된 구성품이 있으면 완제품의 섭취 전 가열 목적을 한 번 확인한다.",
        "documents": "안전 조리가 필요하면 수입자가 명시 품목과 비즉석섭취식품의 해당 기준 유무를 확인한다. 바로 섭취하거나 단순히 데우면 즉석섭취식품 기준을 검토한다. 시험성적서를 일괄 요구하지 않는다.",
        "exceptions": "미답·제조사 확인 중이면 판정 대기."
      }
    }
  ]
}$sg_rules$::jsonb)
on conflict (country_code, reference_key) do nothing;
