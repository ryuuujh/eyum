"""혜윰 확정 목록 넣기 · 보기 (Claude, 12/1).
사용:
  python scripts/hs_engine/hyeyum_library.py setup                                        # 처음 한 번: 목록 표 만들기 (db reset 없이)
  python scripts/hs_engine/hyeyum_library.py import scripts/hs_engine/hyeyum_items.csv   # 표를 DB에 넣기 (같은 줄은 고쳐 씀)
  python scripts/hs_engine/hyeyum_library.py list                                         # 지금 쌓인 목록 보기
DB 주소는 HS_REFRESH_DATABASE_URL (로컬 Supabase만. 팀 DB에 쓰지 말 것).
표 칸: 품목 종류, 물품 이름, 다른 이름(; 로 구분), 재질, 용도, 크기, HSK10, 출처, 확인한 사람, 확인일, 메모
HSK10은 4911.10-0000 / 4911100000 둘 다 됨. 지금 코드표에 없는 코드는 넣지 않고 알려 준다."""
import csv, os, re, sys

COLS = ["품목 종류", "물품 이름", "다른 이름", "재질", "용도", "크기", "HSK10", "출처", "확인한 사람", "확인일", "메모"]


def connect():
    import psycopg
    url = os.environ.get("HS_REFRESH_DATABASE_URL")
    if not url:
        sys.exit("HS_REFRESH_DATABASE_URL이 없어요 (.env.local의 로컬 DB 주소)")
    if re.search(r"supabase\.co|pooler\.supabase", url):
        sys.exit("팀 DB 주소로 보여요. 로컬 DB에서만 넣어 주세요.")
    return psycopg.connect(url)


def read_rows(path):
    for enc in ("utf-8-sig", "cp949"):  # 엑셀에서 CSV로 저장하면 cp949일 때가 많다
        try:
            with open(path, encoding=enc, newline="") as f:
                return list(csv.DictReader(f))
        except UnicodeDecodeError:
            continue
    sys.exit("파일 글자 인코딩을 읽지 못했어요 (UTF-8 또는 CP949로 저장해 주세요)")


def clean(v):
    return (v or "").strip() or None


def do_import(path):
    rows = read_rows(path)
    missing = [c for c in ("물품 이름", "HSK10", "출처") if rows and c not in rows[0]]
    if missing:
        sys.exit(f"칸이 없어요: {', '.join(missing)} (첫 줄에 {', '.join(COLS)})")
    ok, skipped = 0, []
    with connect() as conn:
        version = conn.execute("select id from public.hs_data_versions where is_active").fetchone()
        if not version:
            sys.exit("지금 쓰는 HS 코드표 판이 없어요")
        for i, r in enumerate(rows, start=2):
            name, code = clean(r.get("물품 이름")), re.sub(r"\D", "", r.get("HSK10") or "")
            if not name and not code:
                continue  # 빈 줄
            if not name or len(code) not in (6, 10):
                skipped.append(f"{i}번째 줄: 물품 이름 또는 HSK10(6자리나 10자리)이 비었어요"); continue
            if not conn.execute("select public.is_official_hs_candidate(%s,%s,%s)", (version[0], code[:6], code if len(code) == 10 else None)).fetchone()[0]:
                skipped.append(f"{i}번째 줄 {name}: {code}는 지금 코드표에 없어요"); continue
            if not clean(r.get("출처")):
                skipped.append(f"{i}번째 줄 {name}: 출처가 비었어요 (예: 가상 예시)"); continue
            aliases = [a.strip() for a in re.split(r"[;,/]", r.get("다른 이름") or "") if a.strip()]
            conn.execute("""
              insert into public.accessory_hs_library(kind,item_name,aliases,material,purpose,size,hs6,hsk10,source,confirmed_by,confirmed_on,note)
              values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
              on conflict on constraint accessory_hs_library_one_line do update set
                hs6=excluded.hs6, hsk10=excluded.hsk10, option_id=null, kind=excluded.kind, aliases=excluded.aliases, purpose=excluded.purpose, size=excluded.size, source=excluded.source,
                confirmed_by=excluded.confirmed_by, confirmed_on=excluded.confirmed_on, note=excluded.note, updated_at=now()""",
              (clean(r.get("품목 종류")), name, aliases, clean(r.get("재질")), clean(r.get("용도")), clean(r.get("크기")),
               code[:6], code if len(code) == 10 else None, clean(r.get("출처")), clean(r.get("확인한 사람")),
               clean(r.get("확인일")), clean(r.get("메모"))))
            ok += 1
    print(f"넣음 {ok}줄, 건너뜀 {len(skipped)}줄")
    for s in skipped:
        print("  -", s)


def do_setup():
    sql_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "supabase", "migrations", "20261201000100_accessory_hs_library.sql")
    with connect() as conn:
        if conn.execute("select to_regclass('public.accessory_hs_library')").fetchone()[0]:
            # 12/2 한 줄 기준을 (이름 · 재질 · 코드) → (이름 · 재질)로 바꿨다. 예전 판으로 만든 표면 함수와 기준만 새로 맞춘다
            body = open(sql_path, encoding="utf-8").read()
            fn = body[body.index("-- 짧은 이름 · 다른 이름"):body.rindex("commit;")]
            conn.execute("""
              delete from public.accessory_hs_library a using public.accessory_hs_library b
                where a.item_name = b.item_name and a.material is not distinct from b.material
                  and (coalesce(a.confirmed_on, date '1900-01-01'), a.updated_at, a.id::text) < (coalesce(b.confirmed_on, date '1900-01-01'), b.updated_at, b.id::text);
              alter table public.accessory_hs_library drop constraint if exists accessory_hs_library_one_line;
              alter table public.accessory_hs_library add constraint accessory_hs_library_one_line unique nulls not distinct (item_name, material);""")
            conn.execute(fn.replace("create function public.accessory_library_hits", "create or replace function public.accessory_library_hits"))
            print("이미 만들어져 있어 한 줄 기준과 함수만 새로 맞췄어요"); return
        conn.execute(open(sql_path, encoding="utf-8").read())
    print("혜윰 확정 목록 표를 만들었어요")


def do_list():
    with connect() as conn:
        rows = conn.execute("""select coalesce(kind,''), item_name, coalesce(material,''), coalesce(hsk10,hs6), source,
                                      coalesce(confirmed_by,''), coalesce(confirmed_on::text,''), array_to_string(aliases,'; ')
                               from public.accessory_hs_library order by kind nulls last, item_name, created_at""").fetchall()
    print(f"혜윰 확정 목록 {len(rows)}줄")
    for k, n, m, c, src, by, on, al in rows:
        code = f"{c[:4]}.{c[4:6]}-{c[6:]}" if len(c) == 10 else c
        print(f"  [{k or '-'}] {n} ({m or '재질 없음'}) {code} · {src}{' · ' + by if by else ''}{' · ' + on if on else ''}{'  다른 이름: ' + al if al else ''}")


if __name__ == "__main__":
    if len(sys.argv) >= 3 and sys.argv[1] == "import":
        do_import(sys.argv[2])
    elif len(sys.argv) >= 2 and sys.argv[1] == "setup":
        do_setup()
    elif len(sys.argv) >= 2 and sys.argv[1] == "list":
        do_list()
    else:
        print(__doc__)
