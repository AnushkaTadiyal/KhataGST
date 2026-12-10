"""
Assistant orchestration: question in, grounded bilingual answer out.

Order is always the same — classify deterministically, ground on the owner's own
data, answer from those facts, and only then consider an optional LLM rephrasing
for a question the classifier could not place.

Two hard guarantees live here:
  1. The reply language follows the language the owner actually wrote in.
  2. Nothing is ever written. Grounding runs the rules engine with persist=False,
     so asking a question cannot modify a single row.
"""

from typing import List, Optional

from sqlalchemy.orm import Session

from app.core.logging import logger
from app.models.user import User
from app.schemas.assistant import (
    AssistantReplyOut,
    AssistantSuggestionOut,
    normalize_locale,
)
from app.services.assistant.grounding import build_grounding
from app.services.assistant.intents import Intent, classify
from app.services.assistant.language import resolve_reply_language
from app.services.assistant.llm import allowed_numbers_from, get_llm_provider, is_grounded
from app.services.assistant.responder import build_suggestions, respond, to_speech


def answer_query(
    db: Session,
    user: User,
    text: str,
    locale: Optional[str] = "en",
    period: Optional[str] = None,
) -> AssistantReplyOut:
    fallback_language = normalize_locale(locale)
    match = classify(text)

    # Reply in the language the owner wrote in; fall back to the requested locale.
    lang = resolve_reply_language(text, fallback_language)

    grounding = build_grounding(
        db,
        user,
        period=period,
        invoice_no=match.invoice_no if match.intent == Intent.INVOICE_LOOKUP else None,
    )

    reply, actions = respond(match, grounding, lang, question=text)
    provider = "rule"

    if match.intent == Intent.UNKNOWN:
        llm = get_llm_provider()
        if llm is not None:
            # The LLM is strictly optional. A provider outage, timeout or bug must
            # never turn a question into a 500 — it degrades to the grounded answer.
            try:
                candidate = llm.phrase(question=text, facts=grounding.facts, lang=lang)
            except Exception as exc:
                logger.warning(f"Assistant LLM provider failed, using deterministic answer: {exc}")
                candidate = None

            if candidate and is_grounded(candidate, allowed_numbers_from(grounding.facts)):
                reply = candidate
                provider = llm.name
            elif candidate:
                logger.warning(
                    "Assistant reply rejected: it contained a number absent from the "
                    "deterministic facts. Falling back to the grounded answer."
                )

    return AssistantReplyOut(
        intent=match.intent.value,
        locale=lang,  # type: ignore[arg-type]
        detected_language=lang,
        reply=reply,
        speech=to_speech(reply, lang),
        provider=provider,
        confidence=match.confidence,
        period=grounding.facts.period,
        actions=actions,
        facts=grounding.facts,
        suggestions=build_suggestions(lang),
        read_only=True,
    )


def suggestions(locale: Optional[str] = "en") -> List[AssistantSuggestionOut]:
    """Ready-made questions in the requested language, shown before anyone speaks."""
    lang = normalize_locale(locale)
    return [AssistantSuggestionOut(text=text, label=text) for text in build_suggestions(lang)]
