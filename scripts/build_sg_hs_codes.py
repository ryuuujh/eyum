"""싱가포르 'HS codes only' 엑셀 → 규제 탭 후보 조회용 JSON 만들기 (Claude, 12/01)

사용법 (결과는 Git 제외 폴더 private_data/에만 둔다):
  pip install xlrd==2.0.1
  python scripts/build_sg_hs_codes.py AllHSCode20261201091125.xls --checked-on 2026-12-01

- 원본: GoBusiness HS/CA Product Code Checker(https://hscodechecker.gobusiness.gov.sg/)
  → Download Resources → 'HS codes only'. 구형 Excel(.xls), 시트 'All HS Code',
  열 = S/N · HS Code · HS Description · HS UOM · ReferenceId
- 출력: private_data/sg_hs/sg_hs_codes.json (출처·원본 파일명·SHA-256·확인일 + 8자리 코드 행)
- 코드는 점 없는 8자리 숫자만 받는다. 형식이 다르거나 중복이면 멈춘다(부분 결과를 만들지 않음).
- 싱가포르 관세청 이용약관상 상업적 재사용은 사전 허가가 필요하다. 파일과 결과를 Git에 올리지 않는다.
"""
import argparse
import datetime
import hashlib
import json
import pathlib
import re
import sys

import xlrd

SOURCE_URL = 'https://hscodechecker.gobusiness.gov.sg/'
SOURCE_NAME = 'GoBusiness HS/CA Product Code Checker · HS codes only'
HEADER = ['S/N', 'HS Code', 'HS Description', 'HS UOM', 'ReferenceId']
DEFAULT_OUT = pathlib.Path(__file__).resolve().parent.parent / 'private_data' / 'sg_hs' / 'sg_hs_codes.json'


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('xls')
    parser.add_argument('--checked-on', required=True, help='파일을 내려받아 확인한 날 (YYYY-MM-DD)')
    parser.add_argument('--out', default=str(DEFAULT_OUT))
    args = parser.parse_args()
    datetime.date.fromisoformat(args.checked_on)

    path = pathlib.Path(args.xls)
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    sheet = xlrd.open_workbook(str(path)).sheet_by_index(0)
    header = [str(v).strip() for v in sheet.row_values(0)]
    if header != HEADER:
        sys.exit(f'열 구성이 예상과 다릅니다: {header}')

    rows, seen = [], set()
    for r in range(1, sheet.nrows):
        code, description, unit = (str(sheet.cell_value(r, c)).strip() for c in (1, 2, 3))
        if not re.fullmatch(r'\d{8}', code):
            sys.exit(f'{r + 1}행 HS Code가 8자리 숫자가 아닙니다: {code!r}')
        if code in seen:
            sys.exit(f'{r + 1}행 HS Code가 중복입니다: {code}')
        seen.add(code)
        rows.append({'code': code, 'description': description, 'unit': unit})

    out = pathlib.Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    data = {
        'source_name': SOURCE_NAME, 'source_url': SOURCE_URL, 'file_name': path.name, 'sha256': digest,
        'checked_on': args.checked_on, 'row_count': len(rows), 'rows': rows,
    }
    out.write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
    print(f'{len(rows)}행 → {out}')


if __name__ == '__main__':
    main()
