from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app import rag
from app.db import connect

router = APIRouter(prefix="/api/sports", tags=["sports"])


class AskIn(BaseModel):
    question: str = Field(min_length=3, max_length=500)
    sport: str | None = None
    k: int = Field(5, ge=1, le=15)


@router.get("")
def list_sports():
    with connect(vector=False) as conn:
        return list(conn.execute("SELECT slug, name, description FROM sports ORDER BY name"))


@router.get("/{slug}/roadmap")
def roadmap(slug: str):
    with connect(vector=False) as conn:
        rows = list(conn.execute(
            """SELECT m.order_index, m.title AS module, m.level, t.order_index AS topic_order, t.title AS topic, t.content
               FROM learning_modules m JOIN sports s ON s.id = m.sport_id
               LEFT JOIN learning_topics t ON t.module_id = m.id
               WHERE s.slug = %s ORDER BY m.order_index, t.order_index""", (slug,)))
    if not rows:
        raise HTTPException(404, "sport not found")
    return rows


@router.get("/{slug}/rules")
def rules(slug: str):
    with connect(vector=False) as conn:
        return list(conn.execute(
            """SELECT r.code, r.title, r.category, r.summary, r.explanation, r.conditions, r.exceptions, r.example,
                      rs.title AS source_title, rs.url AS source_url
               FROM rules r JOIN sports s ON s.id = r.sport_id JOIN rule_sources rs ON rs.id = r.source_id
               WHERE s.slug = %s ORDER BY r.category, r.title""", (slug,)))


@router.get("/{slug}/animations")
def animations(slug: str):
    with connect(vector=False) as conn:
        return list(conn.execute(
            """SELECT a.title, a.description, a.scenes, a.labels, a.duration_seconds, a.asset_url, a.status
               FROM animations a JOIN sports s ON s.id = a.sport_id WHERE s.slug = %s ORDER BY a.title""", (slug,)))


@router.post("/ask")
def ask(body: AskIn):
    sport = body.sport or rag.detect_sport(body.question)
    chunks = rag.retrieve(body.question, sport, body.k)
    # Plug your LLM here: llm(rag.build_prompt(body.question, chunks))
    return {"sport": sport, "chunks": chunks, "prompt": rag.build_prompt(body.question, chunks)}

@router.get("/{slug}/positions")
def positions(slug: str):
    with connect(vector=False) as conn:
        return list(conn.execute(
            """SELECT p.name, p.field_location, p.responsibilities, p.strategic_purpose
               FROM positions p JOIN sports s ON s.id = p.sport_id WHERE s.slug = %s ORDER BY p.id""", (slug,)))


@router.get("/{slug}/concepts")
def concepts(slug: str):
    with connect(vector=False) as conn:
        return list(conn.execute(
            """SELECT c.term, c.definition, c.example
               FROM concepts c JOIN sports s ON s.id = c.sport_id WHERE s.slug = %s ORDER BY c.term""", (slug,)))