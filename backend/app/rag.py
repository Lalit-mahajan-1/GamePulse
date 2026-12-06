"""Question -> sport detection -> retrieval -> prompt for the LLM."""
import re
from functools import lru_cache

from sentence_transformers import SentenceTransformer

from app.config import EMBED_MODEL
from app.db import connect

SPORT_KEYWORDS = {
    "cricket": r"cricket|lbw|wicket|bowler|batsman|batter|innings|over\b|stumps|t20|odi|test match|umpire|no.?ball|wide",
    "football": r"football|soccer|offside|penalty|goalkeeper|striker|midfield|corner kick|free kick|yellow card|red card|var\b",
    "kabaddi": r"kabaddi|kabbadi|raider|raid\b|bonus line|do.or.die|super tackle|all.out|lobby|pro kabaddi|pkl",
}


@lru_cache(maxsize=1)
def _model() -> SentenceTransformer:
    return SentenceTransformer(EMBED_MODEL)


def detect_sport(question: str) -> str | None:
    scores = {s: len(re.findall(p, question, re.I)) for s, p in SPORT_KEYWORDS.items()}
    best, n = max(scores.items(), key=lambda kv: kv[1])
    return best if n > 0 else None


def retrieve(question: str, sport: str | None = None, k: int = 5) -> list[dict]:
    sport = sport or detect_sport(question)
    vec = _model().encode(question, normalize_embeddings=True)
    sql = """WITH searchable_chunks AS (
               SELECT k.entity_type, k.content, s.slug AS sport, rs.title AS source_title,
                      rs.url AS source_url, rs.last_verified_date, k.embedding
               FROM knowledge_chunks k
               JOIN sports s ON s.id = k.sport_id
               LEFT JOIN rule_sources rs ON rs.id = k.source_id
               UNION ALL
               SELECT dc.entity_type, dc.content, s.slug AS sport, d.file_name AS source_title,
                      NULL::text AS source_url, NULL::date AS last_verified_date, dc.embedding
               FROM document_chunks dc
               JOIN data_documents d ON d.id = dc.document_id
               JOIN sports s ON s.id = dc.sport_id
             )
             SELECT entity_type, content, sport, source_title, source_url, last_verified_date,
                    1 - (embedding <=> %(v)s) AS score
             FROM searchable_chunks
             WHERE (%(sport)s::text IS NULL OR sport = %(sport)s)
             ORDER BY embedding <=> %(v)s LIMIT %(k)s"""
    with connect() as conn:
        return list(conn.execute(sql, {"v": vec, "sport": sport, "k": k}))


def build_prompt(question: str, chunks: list[dict]) -> str:
    context = "\n\n".join(f"[{i+1}] ({c['entity_type']}, source: {c['source_title']})\n{c['content']}"
                          for i, c in enumerate(chunks))
    return ("You are a friendly sports coach for beginners. Answer ONLY from the context below, in simple words "
            "with a short example. If the context is insufficient, say so.\n\n"
            f"Context:\n{context}\n\nQuestion: {question}\nAnswer:")
