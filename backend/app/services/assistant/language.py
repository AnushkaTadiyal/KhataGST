"""
Language handling for the assistant.

Three reply languages are supported, and the reply follows the language the owner
actually wrote in — that is what a real shopkeeper expects. Detection is a small
deterministic function (no model): Devanagari means Hindi, Roman-script Hindi
markers mean Hinglish, everything else is English.
"""

import re
from typing import Optional

SUPPORTED_LANGUAGES = ("en", "hi", "hinglish")

_DEVANAGARI = re.compile(r"[\u0900-\u097F]")

# Roman-script Hindi words. Deliberately common shopkeeper vocabulary, not full
# words that collide with English ("is", "are", "to", "me", "the", "no", "sab").
_HINGLISH_MARKERS = frozenset(
    {
        "kya", "kaise", "kitna", "kitni", "kitne", "hai", "hain", "haan",
        "nahi", "nahin", "nhi", "karo", "karna", "karu", "kijiye", "galti",
        "galtiyan", "galtiyon", "bikri", "bikray", "kharch", "kharcha", "kharid",
        "kharida", "bataye", "batao", "dijiye", "kab", "kaun", "mera", "meri",
        "mere", "mujhe", "humko", "hume", "aapka", "aapki", "apna", "apni",
        "jama", "bharna", "taiyari", "taiyar", "dikkat", "chahiye", "mein",
        "abhi", "paisa", "rupaye", "mahine", "mahina", "hoga",
    }
)

_HINGLISH_PHRASES = (
    "kya hai", "kaise kar", "kitna hai", "kitni hai", "bata do", "batao",
    "kya karna", "ab kya", "kab jama", "kitni galti", "mera kitna",
)


def normalize_language(value: Optional[str]) -> str:
    """Accepts 'hi', 'hi-IN', 'HINGLISH', 'en' etc. Unknown values become English."""
    if not isinstance(value, str):
        return "en"
    lowered = value.strip().lower()
    if lowered.startswith("hinglish"):
        return "hinglish"
    if lowered.startswith("hi"):
        return "hi"
    return "en"


def detect_language(text: str) -> Optional[str]:
    """
    Returns the language the question was written in, or None when it is genuinely
    ambiguous (e.g. a bare number), so the caller can fall back to the UI language.
    """
    if not text or not text.strip():
        return None

    if _DEVANAGARI.search(text):
        return "hi"

    lowered = text.lower()
    for phrase in _HINGLISH_PHRASES:
        if phrase in lowered:
            return "hinglish"

    words = set(re.findall(r"[a-z]+", lowered))
    if words & _HINGLISH_MARKERS:
        return "hinglish"

    if words:
        return "en"
    return None


def resolve_reply_language(text: str, fallback: Optional[str] = None) -> str:
    """
    The language to answer in: whatever the owner wrote in, unless detection fails,
    in which case the explicit/UI language wins.
    """
    detected = detect_language(text)
    if detected:
        return detected
    return normalize_language(fallback)
