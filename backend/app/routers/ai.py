from typing import Literal

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app import ai

router = APIRouter(prefix="/api/ai", tags=["ai"])


class Msg(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=2000)


class ChatIn(BaseModel):
    messages: list[Msg] = Field(min_length=1, max_length=20)
    context: dict = {}


@router.post("/chat")
def chat(body: ChatIn):
    if body.messages[-1].role != "user":
        raise HTTPException(422, "last message must be from the user")
    history = [m.model_dump() for m in body.messages]
    return StreamingResponse(
        ai.chat_stream(history, body.context),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
