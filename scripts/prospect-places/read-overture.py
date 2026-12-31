"""Reads Egypt's health places from Overture Maps (free, CDLA-Permissive-2.0) into one JSON file.

    python scripts/prospect-places/read-overture.py <release> <out.json>
    python scripts/prospect-places/read-overture.py 2026-12-16.0 places.json

Needs `pip install duckdb`. It reads only the columns and the box it asks for, about two minutes. It writes no
database: `load.ts` beside it sorts the file and loads it. The file is never committed: it holds clinics' phones.
"""
import json
import sys

import duckdb

if len(sys.argv) != 3 or sys.argv[1].startswith("-"):
    sys.exit(__doc__)
release, out = sys.argv[1:]

db = duckdb.connect()
db.execute("install httpfs; load httpfs; set s3_region='us-west-2'")
rows = db.execute(
    f"""
    select id, names."primary", taxonomy."primary", confidence, bbox.ymin, bbox.xmin, phones,
           addresses[1].freeform, addresses[1].locality,
           emails, websites
    from read_parquet('s3://overturemaps-us-west-2/release/{release}/theme=places/type=place/*', hive_partitioning=1)
    where bbox.xmin between 24.5 and 37 and bbox.ymin between 21.9 and 31.8 and addresses[1].country = 'EG'
      and coalesce(operating_status, 'open') = 'open'
      and list_contains(taxonomy.hierarchy, 'health_care')
    order by id
    """
).fetchall()
keys = ["id", "name", "category", "confidence", "lat", "lon", "phones", "address", "town", "emails", "websites"]
with open(out, "w", encoding="utf-8") as file:
    json.dump([dict(zip(keys, row)) for row in rows], file, ensure_ascii=False)
print(f"{len(rows)} health places written to {out}")
