"""Idempotent seed from data/*.json. Usage: python -m scripts.seed"""
import hashlib
import json
from pathlib import Path

from psycopg.types.json import Jsonb

from app.db import connect

DATA = Path(__file__).resolve().parent.parent / "data"


def seed_sport(cur, d: dict) -> None:
    s = d["sport"]
    sport_id = cur.execute(
        """INSERT INTO sports(slug,name,description) VALUES (%(slug)s,%(name)s,%(description)s)
           ON CONFLICT (slug) DO UPDATE SET name=EXCLUDED.name, description=EXCLUDED.description
           RETURNING id""", s).fetchone()["id"]

    src = {}
    for x in d["sources"]:
        src[x["key"]] = cur.execute(
            """INSERT INTO rule_sources(sport_id,title,publisher,url,version,last_verified_date,license_note)
               VALUES (%s,%s,%s,%s,%s,%s,%s)
               ON CONFLICT (sport_id,title,version) DO UPDATE
               SET publisher=EXCLUDED.publisher, url=EXCLUDED.url,
                   last_verified_date=EXCLUDED.last_verified_date, license_note=EXCLUDED.license_note
               RETURNING id""",
            (sport_id, x["title"], x["publisher"], x.get("url"), x.get("version", "unspecified"),
             x.get("last_verified_date"), x.get("license_note"))).fetchone()["id"]

    rule_ids = {}
    for r in d["rules"]:
        rule_ids[r["code"]] = cur.execute(
            """INSERT INTO rules(sport_id,source_id,code,title,category,summary,explanation,conditions,exceptions,example,reference)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
               ON CONFLICT (sport_id,code) DO UPDATE SET source_id=EXCLUDED.source_id, title=EXCLUDED.title,
                 category=EXCLUDED.category, summary=EXCLUDED.summary, explanation=EXCLUDED.explanation,
                 conditions=EXCLUDED.conditions, exceptions=EXCLUDED.exceptions, example=EXCLUDED.example,
                 reference=EXCLUDED.reference RETURNING id""",
            (sport_id, src[r["source"]], r["code"], r["title"], r["category"], r["summary"], r["explanation"],
             r.get("conditions"), r.get("exceptions"), r.get("example"), r.get("reference"))).fetchone()["id"]

    for c in d["concepts"]:
        cur.execute(
            """INSERT INTO concepts(sport_id,source_id,term,definition,example) VALUES (%s,%s,%s,%s,%s)
               ON CONFLICT (sport_id,term) DO UPDATE SET source_id=EXCLUDED.source_id,
                 definition=EXCLUDED.definition, example=EXCLUDED.example""",
            (sport_id, src.get(c.get("source")), c["term"], c["definition"], c.get("example")))

    for p in d["positions"]:
        cur.execute(
            """INSERT INTO positions(sport_id,name,field_location,responsibilities,strategic_purpose)
               VALUES (%s,%s,%s,%s,%s)
               ON CONFLICT (sport_id,name) DO UPDATE SET field_location=EXCLUDED.field_location,
                 responsibilities=EXCLUDED.responsibilities, strategic_purpose=EXCLUDED.strategic_purpose""",
            (sport_id, p["name"], p["field_location"], p["responsibilities"], p["strategic_purpose"]))

    topic_ids = {}
    for i, m in enumerate(d["modules"], start=1):
        mid = cur.execute(
            """INSERT INTO learning_modules(sport_id,title,level,order_index,description)
               VALUES (%s,%s,%s,%s,%s)
               ON CONFLICT (sport_id,order_index) DO UPDATE SET title=EXCLUDED.title, level=EXCLUDED.level,
                 description=EXCLUDED.description RETURNING id""",
            (sport_id, m["title"], m["level"], i, m["description"])).fetchone()["id"]
        for j, t in enumerate(m["topics"], start=1):
            topic_ids[t["title"]] = cur.execute(
                """INSERT INTO learning_topics(module_id,title,content,order_index) VALUES (%s,%s,%s,%s)
                   ON CONFLICT (module_id,order_index) DO UPDATE SET title=EXCLUDED.title, content=EXCLUDED.content
                   RETURNING id""", (mid, t["title"], t["content"], j)).fetchone()["id"]

    for a in d["animations"]:
        cur.execute(
            """INSERT INTO animations(sport_id,topic_id,rule_id,title,description,scenes,labels,duration_seconds,asset_url)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
               ON CONFLICT (sport_id,title) DO UPDATE SET topic_id=EXCLUDED.topic_id, rule_id=EXCLUDED.rule_id,
                 description=EXCLUDED.description, scenes=EXCLUDED.scenes, labels=EXCLUDED.labels,
                 duration_seconds=EXCLUDED.duration_seconds, asset_url=EXCLUDED.asset_url""",
            (sport_id, topic_ids.get(a.get("topic")), rule_ids.get(a.get("rule")), a["title"], a["description"],
             Jsonb(a["scenes"]), Jsonb(a["labels"]), a["duration_seconds"], a["asset_url"]))


def validate(cur) -> None:
    checks = {
        "rules without source": "SELECT count(*) n FROM rules WHERE source_id IS NULL",
        "topics without module": "SELECT count(*) n FROM learning_topics WHERE module_id IS NULL",
        "sports without rules": "SELECT count(*) n FROM sports s WHERE NOT EXISTS (SELECT 1 FROM rules r WHERE r.sport_id=s.id)",
        "sources never verified": "SELECT count(*) n FROM rule_sources WHERE last_verified_date IS NULL",
    }
    for name, q in checks.items():
        print(f"  {name}: {cur.execute(q).fetchone()['n']}")


def seed_data_documents(cur) -> None:
    files = sorted(DATA.rglob("*.json"))
    active_paths = []
    for path in files:
        relative_path = path.relative_to(DATA).as_posix()
        payload = json.loads(path.read_text(encoding="utf-8"))
        if path.parent == DATA:
            sport_meta = payload.get("sport", {}) if isinstance(payload, dict) else {}
            sport_slug = sport_meta.get("slug") if isinstance(sport_meta, dict) else sport_meta
            sport_slug = sport_slug or path.stem
        else:
            sport_slug = path.parent.name
        sport_slug = "kabaddi" if sport_slug.lower() == "kabbadi" else sport_slug.lower()

        sport_row = cur.execute(
            "SELECT id FROM sports WHERE slug = %s", (sport_slug,)
        ).fetchone()
        if not sport_row:
            raise ValueError(f"No seeded sport row for {relative_path} ({sport_slug})")

        stem = path.stem.lower()
        document_type = {
            "commentry": "commentary",
            "commentary": "commentary",
            "event": "events",
            "events": "events",
            "tactic": "tactics",
            "tactics": "tactics",
            "tactical": "tactics",
        }.get(stem, "sport_guide")
        content_hash = hashlib.sha256(path.read_bytes()).hexdigest()
        cur.execute(
            """INSERT INTO data_documents
                 (sport_id, source_path, file_name, document_type, content_hash, raw_data)
               VALUES (%s,%s,%s,%s,%s,%s)
               ON CONFLICT (sport_id, source_path) DO UPDATE SET
                 file_name=EXCLUDED.file_name,
                 document_type=EXCLUDED.document_type,
                 content_hash=EXCLUDED.content_hash,
                 raw_data=EXCLUDED.raw_data""",
            (
                sport_row["id"], relative_path, path.name, document_type,
                content_hash, Jsonb(payload),
            ),
        )
        active_paths.append(relative_path)

    if active_paths:
        cur.execute("DELETE FROM data_documents WHERE NOT (source_path = ANY(%s))", (active_paths,))
    print(f"  archived {len(active_paths)} complete JSON data files")


def main() -> None:
    with connect(vector=False) as conn:
        for f in sorted(DATA.glob("*.json")):
            print(f"seeding {f.name}")
            seed_sport(conn, json.loads(f.read_text(encoding="utf-8")))
        seed_data_documents(conn)
        validate(conn)
        conn.commit()


if __name__ == "__main__":
    main()
