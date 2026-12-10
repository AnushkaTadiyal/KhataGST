"""
Optional LLM phrasing layer — hard-guarded, and off by default.

The LLM never computes anything. It only gets a chance to rephrase an answer for
a question the deterministic classifier could not match, using the grounded facts
as its entire world. Before its text is shown, every number in it is checked
against the numbers the engine actually produced; one invented figure and the
reply is thrown away in favour of the deterministic one.
"""

import json
import re
from typing import Optional, Set

from app.core.config import settings
from app.core.logging import logger
from app.schemas.assistant import AssistantFacts

NUMBER_RE = re.compile(r"\d+(?:[.,]\d+)*")

SYSTEM_PROMPT = (
    "You are the voice assistant inside KhataGST, a GST record-keeping app for Indian "
    "micro-businesses. Answer ONLY with what the JSON facts contain. Never calculate tax, "
    "never guess a GST rate, never invent a number, never give tax advice beyond what the "
    "facts state. If the facts do not contain the answer, say plainly that you do not have "
    "that information and name one thing the app can show instead. Reply in {language_name} "
    "only, in at most two short sentences, in words a shopkeeper uses. No markdown, no lists, "
    "no emoji, no currency symbols other than Rs.\n\nFACTS:\n{facts}"
)


def _normalize_number(token: str) -> str:
    cleaned = token.replace(",", "")
    if "." in cleaned:
        cleaned = cleaned.rstrip("0").rstrip(".")
    return cleaned or "0"


def numbers_in(text: str) -> Set[str]:
    """All numeric tokens in a piece of text, normalized for comparison."""
    return {_normalize_number(match) for match in NUMBER_RE.findall(text or "")}


def allowed_numbers_from(facts: AssistantFacts) -> Set[str]:
    """
    The set of numbers a reply may legitimately contain: everything in the grounded
    facts, plus the money formatting the model may reasonably echo.
    """
    payload = json.dumps(facts.model_dump(), default=str)
    allowed = numbers_in(payload)
    for value in (
        facts.sales,
        facts.tax_collected,
        facts.purchases_itc,
    ):
        amount = float(value)
        allowed.add(_normalize_number(f"{amount:.2f}"))
        allowed.add(_normalize_number(f"{amount:,.2f}"))
        allowed.add(_normalize_number(f"{amount:.0f}"))
    return {token for token in allowed if token}


def is_grounded(reply: str, allowed: Set[str]) -> bool:
    """True only when every number in the reply already existed in the facts."""
    return numbers_in(reply).issubset(allowed)


class BaseAssistantLLM:
    name = "rule"

    def phrase(self, question: str, facts: AssistantFacts, lang: str) -> Optional[str]:
        raise NotImplementedError


class GroqAssistantLLM(BaseAssistantLLM):
    name = "groq"

    @property
    def model(self) -> str:
        return settings.ASSISTANT_MODEL or settings.GROQ_MODEL

    def phrase(self, question: str, facts: AssistantFacts, lang: str) -> Optional[str]:
        if not settings.GROQ_API_KEY:
            return None
        try:
            from groq import Groq

            client = Groq(api_key=settings.GROQ_API_KEY)
            language_name = (
                "Roman-script Hinglish (Hindi written in English letters)"
                if lang == "hinglish"
                else "Hindi (Devanagari script)"
                if lang == "hi"
                else "simple Indian English"
            )
            completion = client.chat.completions.create(
                model=self.model,
                messages=[
                    {
                        "role": "system",
                        "content": SYSTEM_PROMPT.format(
                            language_name=language_name,
                            facts=json.dumps(facts.model_dump(), default=str),
                        ),
                    },
                    {"role": "user", "content": question},
                ],
                max_tokens=180,
                temperature=0.1,
                timeout=12.0,
            )
            return (completion.choices[0].message.content or "").strip() or None
        except Exception as exc:
            logger.warning(f"Assistant LLM (groq) unavailable, using deterministic answer: {exc}")
            return None


class GeminiAssistantLLM(BaseAssistantLLM):
    name = "gemini"

    @property
    def model(self) -> str:
        return settings.ASSISTANT_MODEL or settings.GEMINI_MODEL

    def phrase(self, question: str, facts: AssistantFacts, lang: str) -> Optional[str]:
        if not settings.GEMINI_API_KEY:
            return None
        try:
            import google.generativeai as genai

            genai.configure(api_key=settings.GEMINI_API_KEY)
            language_name = (
                "Roman-script Hinglish (Hindi written in English letters)"
                if lang == "hinglish"
                else "Hindi (Devanagari script)"
                if lang == "hi"
                else "simple Indian English"
            )
            model = genai.GenerativeModel(
                self.model,
                system_instruction=SYSTEM_PROMPT.format(
                    language_name=language_name,
                    facts=json.dumps(facts.model_dump(), default=str),
                ),
            )
            response = model.generate_content(question)
            text = getattr(response, "text", "") or ""
            return text.strip() or None
        except Exception as exc:
            logger.warning(f"Assistant LLM (gemini) unavailable, using deterministic answer: {exc}")
            return None


def get_llm_provider() -> Optional[BaseAssistantLLM]:
    """Returns an LLM phraser only when ASSISTANT_PROVIDER asks for one."""
    provider = (settings.ASSISTANT_PROVIDER or "rule").lower()
    if provider == "groq":
        return GroqAssistantLLM()
    if provider == "gemini":
        return GeminiAssistantLLM()
    return None
