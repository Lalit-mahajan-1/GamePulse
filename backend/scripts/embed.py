"""Build knowledge_chunks + embeddings (only new/changed). Usage: python -m scripts.embed"""
import hashlib
import json
import textwrap

from sentence_transformers import SentenceTransformer

from app.config import EMBED_MODEL
from app.db import connect

CHUNK_QUERIES = {
    "rule": """SELECT r.id, r.sport_id, r.source_id,
                 concat_ws(E'\n', s.name || ' rule: ' || r.title, r.summary, r.explanation,
                   'Conditions: ' || r.conditions, 'Exceptions: ' || r.exceptions, 'Example: ' || r.example) AS content
               FROM rules r JOIN sports s ON s.id = r.sport_id""",
    "concept": """SELECT c.id, c.sport_id,
                    COALESCE(c.source_id, (SELECT min(id) FROM rule_sources WHERE sport_id = c.sport_id)) AS source_id,
                    concat_ws(E'\n', s.name || ' term: ' || c.term, c.definition, 'Example: ' || c.example) AS content
                  FROM concepts c JOIN sports s ON s.id = c.sport_id""",
    "position": """SELECT p.id, p.sport_id,
                     (SELECT min(id) FROM rule_sources WHERE sport_id = p.sport_id) AS source_id,
                     concat_ws(E'\n', s.name || ' position: ' || p.name, 'Where: ' || p.field_location,
                       'Responsibilities: ' || p.responsibilities, 'Strategy: ' || p.strategic_purpose) AS content
                   FROM positions p JOIN sports s ON s.id = p.sport_id""",
    "topic": """SELECT t.id, m.sport_id,
                  (SELECT min(id) FROM rule_sources WHERE sport_id = m.sport_id) AS source_id,
                  concat_ws(E'\n', s.name || ' lesson (' || m.level || '): ' || t.title, t.content) AS content
                FROM learning_topics t JOIN learning_modules m ON m.id = t.module_id
                JOIN sports s ON s.id = m.sport_id""",
}

MAX_CHUNK_CHARS = 700
NORMALIZED_SPORT_SECTIONS = {"rules", "concepts", "positions", "modules"}
DOCUMENT_ENTITY_TYPES = {
    "commentary": "commentary",
    "events": "match_event",
    "tactics": "tactic",
    "sport_guide": "document",
}


def _flatten(value, prefix=""):
    if isinstance(value, dict):
        for key, child in value.items():
            path = f"{prefix}.{key}" if prefix else str(key)
            yield from _flatten(child, path)
    elif isinstance(value, list):
        for index, child in enumerate(value):
            path = f"{prefix}[{index}]"
            yield from _flatten(child, path)
    elif value is not None:
        text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
        if text.strip():
            yield f"{prefix}: {text.strip()}" if prefix else text.strip()


def _record_label(value, fallback):
    if isinstance(value, dict):
        for key in ("title", "event_summary", "term", "name", "segment_id", "event_id", "module"):
            if value.get(key):
                return str(value[key])
    return fallback


def _split_record(header, value):
    lines = []
    line_width = max(100, MAX_CHUNK_CHARS - len(header) - 2)
    for line in _flatten(value):
        lines.extend(textwrap.wrap(line, width=line_width, break_long_words=True, break_on_hyphens=False) or [line])

    chunks = []
    current = header
    for line in lines:
        if len(current) + len(line) + 1 > MAX_CHUNK_CHARS and current != header:
            chunks.append(current)
            current = header
        current = f"{current}\n{line}"
    if current != header:
        chunks.append(current)
    return chunks


def _document_chunks(document):
    raw = document["raw_data"]
    if not isinstance(raw, dict):
        return []

    document_type = document["document_type"]
    entity_type = DOCUMENT_ENTITY_TYPES.get(document_type, "document")
    chunks = []
    for section, value in raw.items():
        # These guide sections already have normalized, independently embedded
        # rows. Their complete original JSON remains archived in data_documents.
        if document_type == "sport_guide" and section in NORMALIZED_SPORT_SECTIONS:
            continue
        if isinstance(value, list):
            records = [(_record_label(item, f"{section} item {i + 1}"), item) for i, item in enumerate(value)]
        else:
            records = [(section, value)]

        for label, record in records:
            header = f"{document['sport_name']} {document_type} | {document['file_name']} | {label}"
            for content in _split_record(header, record):
                digest = hashlib.sha256(content.encode("utf-8")).hexdigest()
                chunks.append((entity_type, label[:240], content, digest))
    return chunks


def main() -> None:
    model = SentenceTransformer(EMBED_MODEL)
    with connect() as conn:
        existing = {(r["entity_type"], r["entity_id"]): r["content_hash"]
                    for r in conn.execute("SELECT entity_type, entity_id, content_hash FROM knowledge_chunks")}
        pending = []
        for etype, q in CHUNK_QUERIES.items():
            for row in conn.execute(q):
                h = hashlib.sha256(row["content"].encode()).hexdigest()
                if existing.get((etype, row["id"])) != h:
                    pending.append((etype, row, h))
        documents = list(conn.execute(
            """SELECT d.id, d.sport_id, d.source_path, d.file_name, d.document_type,
                      d.raw_data, s.name AS sport_name
               FROM data_documents d JOIN sports s ON s.id = d.sport_id
               ORDER BY d.source_path"""
        ))
        existing_documents = {
            (row["document_id"], row["chunk_index"]): row["content_hash"]
            for row in conn.execute("SELECT document_id, chunk_index, content_hash FROM document_chunks")
        }
        all_document_chunks = {}
        pending_documents = []
        for document in documents:
            chunks = _document_chunks(document)
            all_document_chunks[document["id"]] = chunks
            for index, (entity_type, title, content, digest) in enumerate(chunks):
                if existing_documents.get((document["id"], index)) != digest:
                    pending_documents.append(
                        (document["id"], document["sport_id"], entity_type, index, title, content, digest)
                    )

        print(f"{len(pending)} normalized chunks and {len(pending_documents)} file chunks to embed")
        if pending or pending_documents:
            texts = [p[1]["content"] for p in pending] + [p[5] for p in pending_documents]
            vectors = model.encode(texts, batch_size=32, normalize_embeddings=True, show_progress_bar=True)
        else:
            vectors = []
        for (etype, row, h), vec in zip(pending, vectors):
            conn.execute(
                """INSERT INTO knowledge_chunks(sport_id,source_id,entity_type,entity_id,content,content_hash,embedding)
                   VALUES (%s,%s,%s,%s,%s,%s,%s)
                   ON CONFLICT (entity_type,entity_id) DO UPDATE SET content=EXCLUDED.content,
                     content_hash=EXCLUDED.content_hash, embedding=EXCLUDED.embedding,
                     sport_id=EXCLUDED.sport_id, source_id=EXCLUDED.source_id""",
                (row["sport_id"], row["source_id"], etype, row["id"], row["content"], h, vec))
        offset = len(pending)
        for (document_id, sport_id, entity_type, index, title, content, digest), vec in zip(
            pending_documents, vectors[offset:]
        ):
            conn.execute(
                """INSERT INTO document_chunks
                     (document_id,sport_id,entity_type,chunk_index,title,content,content_hash,embedding)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s)
                   ON CONFLICT (document_id,chunk_index) DO UPDATE SET
                     entity_type=EXCLUDED.entity_type, title=EXCLUDED.title,
                     content=EXCLUDED.content, content_hash=EXCLUDED.content_hash,
                     embedding=EXCLUDED.embedding, sport_id=EXCLUDED.sport_id""",
                (document_id, sport_id, entity_type, index, title, content, digest, vec),
            )
        for document_id, chunks in all_document_chunks.items():
            conn.execute(
                "DELETE FROM document_chunks WHERE document_id=%s AND chunk_index >= %s",
                (document_id, len(chunks)),
            )
        conn.commit()
    print("done")


if __name__ == "__main__":
    main()
