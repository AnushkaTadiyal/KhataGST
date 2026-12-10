from typing import List, Optional

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.core.rate_limit import rate_limit_assistant
from app.models.user import User
from app.schemas.assistant import (
    AssistantQueryIn,
    AssistantReplyOut,
    AssistantSuggestionOut,
)
from app.services.assistant.engine import answer_query, suggestions

router = APIRouter(prefix="/assistant", tags=["assistant"])


@router.post(
    "/query",
    response_model=AssistantReplyOut,
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(rate_limit_assistant)],
    summary="Ask the bilingual voice assistant about this period",
)
def ask_assistant(
    payload: AssistantQueryIn,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Answers a spoken or typed question in English or Hindi.

    The answer is built from the deterministic validation results for the user's
    own data only. The assistant never files anything, never edits an entry and
    never computes a tax figure — it reads back what the rules engine found.
    """
    return answer_query(
        db=db,
        user=current_user,
        text=payload.text,
        locale=payload.locale,
        period=payload.period,
    )


@router.get(
    "/suggestions",
    response_model=List[AssistantSuggestionOut],
    status_code=status.HTTP_200_OK,
    summary="Ready-made questions for the voice assistant, in the given language",
)
def assistant_suggestions(
    locale: Optional[str] = Query(None, description="'en' or 'hi'"),
    current_user: User = Depends(get_current_user),
):
    return suggestions(locale=locale)
