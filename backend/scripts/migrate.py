"""Apply SQL migrations in order. Usage: python -m scripts.migrate"""
from pathlib import Path

from app.db import connect

MIGRATIONS = Path(__file__).resolve().parent.parent / "migrations"


def main() -> None:
    with connect(vector=False) as conn:
        conn.execute("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ DEFAULT now())")
        done = {r["name"] for r in conn.execute("SELECT name FROM schema_migrations")}
        for f in sorted(MIGRATIONS.glob("*.sql")):
            if f.name in done:
                continue
            print(f"applying {f.name}")
            conn.execute(f.read_text(encoding="utf-8"))
            conn.execute("INSERT INTO schema_migrations(name) VALUES (%s)", (f.name,))
        conn.commit()
    print("migrations up to date")


if __name__ == "__main__":
    main()
