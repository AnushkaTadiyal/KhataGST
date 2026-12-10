import re
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

LocaleCode = Literal["en", "hi", "hinglish"]

PERIOD_PATTERN = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")

MAX_QUESTION_LENGTH = 300


def normalize_locale(value: Optional[str]) -> LocaleCode:
    """Accepts 'hi', 'hi-IN', 'hinglish', 'HINGLISH' etc. Unknown values fall back to English."""
    if isinstance(value, str):
        lowered = value.strip().lower()
        if lowered.startswith("hinglish"):
            return "hinglish"
        if lowered.startswith("hi"):
            return "hi"
    return "en"


class AssistantQueryIn(BaseModel):
    """One spoken or typed question from the owner."""

    text: str = Field(
        ...,
        min_length=1,
        max_length=MAX_QUESTION_LENGTH,
        description="The question, already transcribed on the device.",
    )
    locale: Optional[str] = Field(
        default="en",
        description="Reply language when detection is ambiguous: 'en', 'hi' or 'hinglish'",
    )
    period: Optional[str] = Field(default=None, description="Return period in YYYY-MM format")

    @field_validator("text", mode="before")
    @classmethod
    def strip_text(cls, v: Any) -> Any:
        if isinstance(v, str):
            return re.sub(r"\s+", " ", v).strip()
        return v

    @field_validator("period", mode="before")
    @classmethod
    def validate_period(cls, v: Any) -> Optional[str]:
        if v is None or (isinstance(v, str) and not v.strip()):
            return None
        if not isinstance(v, str) or not PERIOD_PATTERN.match(v.strip()):
            raise ValueError("period must be in YYYY-MM format")
        return v.strip()

    @property
    def language(self) -> LocaleCode:
        return normalize_locale(self.locale)


class AssistantAction(BaseModel):
    """A UI action the answer offers. It never changes data on its own."""

    type: Literal["navigate"] = "navigate"
    target: Literal["home", "scan", "review", "summary", "export"] = "review"
    label: str
    entry_id: Optional[int] = None


class AssistantFacts(BaseModel):
    """
    The only numbers the assistant is allowed to say.

    Every field is copied from compute_dashboard_data()/the rules engine, which are
    deterministic. No LLM ever contributes a figure here.
    """

    period: str
    scheme: str
    entries_total: int = 0
    entries_reviewed: int = 0
    readiness_pct: int = 0
    blocking: int = 0
    warning: int = 0
    info: int = 0
    sales: float = 0.0
    tax_collected: float = 0.0
    purchases_itc: float = 0.0
    excluded_entries: int = 0
    next_action_key: str = "scan_first_bill"
    next_action_params: Dict[str, Any] = Field(default_factory=dict)
    rate_table_version: str = "2023-10-01"
    rate_table_has_unverified: bool = True
    top_rule_ids: List[str] = Field(default_factory=list)
    deadlines: List[Dict[str, Any]] = Field(default_factory=list)

    model_config = ConfigDict(extra="forbid")


class AssistantReplyOut(BaseModel):
    intent: str
    locale: LocaleCode
    detected_language: str = "en"
    reply: str
    speech: str
    provider: str = "rule"
    confidence: float = 1.0
    period: str
    actions: List[AssistantAction] = Field(default_factory=list)
    facts: AssistantFacts
    suggestions: List[str] = Field(default_factory=list)
    read_only: bool = True


class AssistantSuggestionOut(BaseModel):
    """A ready-made question shown as a chip, in the requested language."""

    text: str
    label: str
