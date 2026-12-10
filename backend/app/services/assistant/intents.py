"""
Deterministic bilingual intent classification.

No model is involved: the owner's question is matched against a fixed phrase
table (English, Hindi and common Hinglish spellings) and the first intent that
matches wins. That makes the assistant offline-capable, testable and predictable
for the shopkeeper who says the same thing every month.
"""

import re
from enum import Enum
from typing import List, Optional, Tuple

from pydantic import BaseModel

from app.services.assistant.calc import extract_amount, extract_rate
from app.services.assistant.knowledge import find_concept


class Intent(str, Enum):
    GREETING = "greeting"
    HELP = "help"
    BLOCKING_ERRORS = "blocking_errors"
    READINESS = "readiness"
    NEXT_ACTION = "next_action"
    TOTALS = "totals"
    RULE_DETAIL = "rule_detail"
    SCHEME_INFO = "scheme_info"
    RATE_TABLE = "rate_table"
    DEADLINE = "deadline"
    EXPORT_STATUS = "export_status"
    OPEN_REVIEW = "open_review"
    OPEN_EXPORT = "open_export"
    OPEN_SCAN = "open_scan"
    # GST knowledge and record lookups
    CONCEPT = "concept"
    INVOICE_LOOKUP = "invoice_lookup"
    EXPENSE_SUMMARY = "expense_summary"
    ITC_SUMMARY = "itc_summary"
    FILING_PREP = "filing_prep"
    TAX_CALC = "tax_calc"
    UNKNOWN = "unknown"


class IntentMatch(BaseModel):
    intent: Intent
    rule_id: Optional[str] = None
    concept_id: Optional[str] = None
    invoice_no: Optional[str] = None
    confidence: float = 0.0
    matched: List[str] = []


# "R02", "r2", "R 02", "rule 2", "नियम 2"
_RULE_ID_PATTERN = re.compile(r"(?<![a-z0-9])r\s*0?(\d{1,2})(?![a-z0-9])", re.IGNORECASE)
_RULE_WORD_PATTERN = re.compile(r"(?:rule|नियम)\s*0?(\d{1,2})(?![0-9])", re.IGNORECASE)

# ---------------------------------------------------------------------------
# Phrase tables. Ordered by priority: the first intent with a hit wins.
# ---------------------------------------------------------------------------
_EXPENSE: Tuple[str, ...] = (
    "expense", "expenses", "spend", "spent", "purchase summary", "how much did i spend",
    "kharid", "kharch", "kharcha", "kitna kharch", "खरीद", "खर्च", "व्यय",
)
_ITC_SUMMARY: Tuple[str, ...] = (
    "itc", "how much itc", "my itc", "itc claim", "itc available", "input credit total",
    "kitna itc", "आईटीसी कितना", "इनपुट क्रेडिट कितना",
)
_FILING_PREP: Tuple[str, ...] = (
    "prepare my return", "ready for filing", "filing checklist", "what do i need to file",
    "filing ki taiyari", "return taiyar", "फाइलिंग की तैयारी", "रिटर्न तैयार",
)
_CALC: Tuple[str, ...] = (
    "gst on", "calculate gst", "how much gst on", "gst kitna hoga", "kitna gst lagega",
    "गणना", "कितना जीएसटी",
)
_INVOICE_LOOKUP_HINT: Tuple[str, ...] = (
    "invoice number", "invoice no", "invoice details", "invoice status",
    "details of invoice", "status of invoice", "which invoice",
    "इनवॉइस नंबर", "इनवॉइस की जानकारी", "इनवॉइस स्थिति",
)

# An invoice number as printed on Indian bills: INV-101, INV/2024/7, ABC-12.
_INVOICE_NO_RE = re.compile(
    r"(?<![a-z0-9])((?:inv|bill|no)[\-/]?[a-z0-9][a-z0-9\-/]{1,24})(?![a-z0-9])",
    re.IGNORECASE,
)
# A bare reference like "101" or "INV101" when the sentence already says "invoice".
_LOOSE_INVOICE_NO_RE = re.compile(r"(?<![a-z0-9])([a-z0-9][a-z0-9\-/]{1,24})(?![a-z0-9])")

_EXPLAIN_MARKERS: Tuple[str, ...] = (
    "what is", "what are", "what s", "meaning", "explain", "how does", "why does",
    "tell me about", "define", "difference between",
    "kya hai", "kya hota", "kya hoti", "matlab", "batao kya", "kaise hota",
    "क्या है", "क्या होता", "मतलब", "समझाइए", "क्या अंतर",
)

_EXPORT_STATUS: Tuple[str, ...] = (
    "can i export", "can we export", "export ready", "export status", "export locked",
    "is export", "download ready", "ready to file", "ready for filing", "file kar",
    "export", "एक्सपोर्ट", "एक्सपोर्ट हो सकता", "एक्सपोर्ट तैयार", "एक्सपोर्ट बंद",
    "फाइल कर सकता", "फाइल कर सकती", "निर्यात",
)
_READINESS: Tuple[str, ...] = (
    "readiness", "how ready", "am i ready", "are we ready", "percent ready",
    "taiyar", "kitna taiyar", "तैयारी", "कितना तैयार", "तैयार हूँ", "तैयार हूं",
)
_TOTALS: Tuple[str, ...] = (
    "total", "totals", "sales", "sale", "turnover", "revenue", "tax collected",
    "gst collected", "purchase", "purchases", "itc", "how much did i sell",
    "bikri", "bikray", "kul kitna", "kitna bika", "बिक्री", "कुल", "कुल राशि",
    "जमा कर", "खरीद", "कारोबार",
)
_DEADLINE: Tuple[str, ...] = (
    "due date", "deadline", "when is my return", "last date", "last day",
    "kab jama", "kab bharna", "kab tak", "नियत तारीख", "अंतिम तारीख",
    "कब जमा", "कब भरना", "कब तक",
)
_RATE_TABLE: Tuple[str, ...] = (
    "rate table", "rates verified", "unverified", "verified rate", "gst rate",
    "dar talika", "दर तालिका", "दरें", "सत्यापित", "असत्यापित",
)
_SCHEME_INFO: Tuple[str, ...] = (
    "my scheme", "which scheme", "composition scheme", "qrmp", "composition",
    "yojana", "योजना", "कंपोज़िशन", "कम्पोजिशन",
)
_BLOCKING_ERRORS: Tuple[str, ...] = (
    "blocking", "error", "errors", "mistake", "mistakes", "problem", "problems",
    "issue", "issues", "wrong", "failed", "galti", "galtiyan", "galat", "dikkat",
    "गलती", "गलतियाँ", "गलतियां", "त्रुटि", "त्रुटियाँ", "समस्या", "रोकने",
)
_NEXT_ACTION: Tuple[str, ...] = (
    "what should i do", "what do i do", "what next", "next step", "next",
    "how do i fix", "what now", "kya karna", "kya karu", "aage kya", "ab kya",
    "अब क्या", "क्या करना", "क्या करूँ", "आगे क्या", "अगला कदम",
)
_HELP: Tuple[str, ...] = (
    "what can you do", "who are you", "help", "what can i ask", "how do you work",
    "madad", "मदद", "आप क्या कर", "क्या पूछ सकता",
)
_GREETING: Tuple[str, ...] = (
    "hi", "hello", "hey", "namaste", "namaskar", "good morning", "good evening",
    "नमस्ते", "नमस्कार", "हैलो",
)

# Opening a screen: an opening verb plus a target noun.
_OPEN_VERBS: Tuple[str, ...] = (
    "open", "go to", "show me", "take me", "show the", "switch to",
    "kholo", "khol", "dikhao", "le chalo",
    "खोलो", "खोलिए", "खोल", "दिखाओ", "दिखाइए", "ले चलो", "जाओ",
)
_OPEN_TARGETS: Tuple[Tuple[str, Tuple[str, ...]], ...] = (
    ("review", ("review", "entries", "errors list", "रिव्यू", "प्रविष्टि", "समीक्षा")),
    ("export", ("export", "download", "excel", "एक्सपोर्ट", "डाउनलोड")),
    ("scan", ("scan", "camera", "upload", "स्कैन", "कैमरा", "अपलोड")),
    ("summary", ("summary", "chart", "सारांश", "चार्ट")),
)


def _normalize(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").lower()).strip()


def _contains(text: str, phrase: str) -> bool:
    """Word-bounded match for Latin phrases, plain substring for Devanagari."""
    if phrase.isascii():
        return re.search(
            rf"(?<![a-z0-9]){re.escape(phrase)}(?![a-z0-9])", text
        ) is not None
    return phrase in text


def _first_hit(text: str, phrases: Tuple[str, ...]) -> List[str]:
    return [p for p in phrases if _contains(text, p)]


def extract_rule_id(text: str) -> Optional[str]:
    """Returns a normalized rule id like 'R02' when the owner names one."""
    normalized = _normalize(text)
    for pattern in (_RULE_WORD_PATTERN, _RULE_ID_PATTERN):
        match = pattern.search(normalized)
        if match:
            number = int(match.group(1))
            if 1 <= number <= 10:
                return f"R{number:02d}"
    return None


def _detect_open_target(text: str) -> Optional[str]:
    if not _first_hit(text, _OPEN_VERBS):
        return None
    for target, nouns in _OPEN_TARGETS:
        if _first_hit(text, nouns):
            return target
    return None


def _confidence(hits: List[str]) -> float:
    """Deterministic confidence from how many phrases matched, never a model score."""
    return min(0.98, round(0.65 + 0.1 * max(0, len(hits) - 1), 2))


# Words that start like an invoice reference but are just the word itself.
_INVOICE_STOPWORDS = frozenset(
    {
        "invoice", "invoices", "bill", "bills", "inv", "no", "number", "numbers",
        "nothing", "note", "notes", "nov", "now",
    }
)


def extract_invoice_no(text: str) -> Optional[str]:
    """
    Pulls an invoice reference out of the question, e.g. 'INV-101' or a bare '101'
    when the sentence already mentions an invoice.

    A reference introduced by 'inv' or 'bill' is accepted even with no digits, because
    owners do use codes like 'INV-A'. The bare 'no' form needs a digit, so ordinary
    words such as 'nothing' are never mistaken for an invoice number.
    """
    if not text:
        return None

    match_iter = _INVOICE_NO_RE.finditer(text)
    for match in match_iter:
        candidate = match.group(1).strip().rstrip("-/")
        if candidate.lower() in _INVOICE_STOPWORDS:
            continue
        prefix = candidate[:4].lower()
        explicit = prefix.startswith("inv") or prefix.startswith("bill")
        if len(candidate) > 3 and (explicit or any(ch.isdigit() for ch in candidate)):
            return candidate.upper()

    mentions_invoice = _first_hit(text, ("invoice", "bill", "इनवॉइस", "बिल"))
    if not mentions_invoice:
        return None

    for token in _LOOSE_INVOICE_NO_RE.finditer(text):
        value = token.group(1)
        if any(ch.isdigit() for ch in value) and value.lower() not in (
            "gst", "gstr1", "gstr3b", "hsn", "itc"
        ):
            return value.upper()
    return None


def classify(question: str) -> IntentMatch:
    """Maps a bilingual question to exactly one intent, deterministically."""
    text = _normalize(question)
    if not text:
        return IntentMatch(intent=Intent.UNKNOWN, confidence=0.0)

    # 1. A named rule is the most specific thing a person can ask about.
    rule_id = extract_rule_id(text)
    if rule_id:
        return IntentMatch(
            intent=Intent.RULE_DETAIL,
            rule_id=rule_id,
            confidence=0.95,
            matched=[rule_id],
        )

    # 2. "open review" / "रिव्यू खोलो"
    open_target = _detect_open_target(text)
    if open_target:
        intent = {
            "review": Intent.OPEN_REVIEW,
            "export": Intent.OPEN_EXPORT,
            "scan": Intent.OPEN_SCAN,
        }.get(open_target, Intent.OPEN_REVIEW)
        return IntentMatch(intent=intent, confidence=0.9, matched=[open_target])

    # 3. A specific invoice the owner wants to look up.
    invoice_no = extract_invoice_no(text)
    if invoice_no:
        return IntentMatch(
            intent=Intent.INVOICE_LOOKUP,
            invoice_no=invoice_no,
            confidence=0.9,
            matched=[invoice_no],
        )

    # 4. "what is CGST" style questions are explanations, so they must not be
    #    swallowed by a data intent that shares a keyword (e.g. "blocking").
    if _first_hit(text, _EXPLAIN_MARKERS):
        concept = find_concept(text)
        if concept:
            return IntentMatch(
                intent=Intent.CONCEPT,
                concept_id=concept.id,
                confidence=0.9,
                matched=[concept.id],
            )

    # 4b. Asked about an invoice but did not name one: ask which, rather than guess.
    if _first_hit(text, _INVOICE_LOOKUP_HINT):
        return IntentMatch(intent=Intent.INVOICE_LOOKUP, confidence=0.8, matched=["lookup"])

    # 5. A question that supplies both an amount and a rate is an arithmetic request.
    if _first_hit(text, _CALC) or (extract_amount(text) is not None and extract_rate(text) is not None):
        return IntentMatch(intent=Intent.TAX_CALC, confidence=0.85, matched=["calc"])

    ordered: Tuple[Tuple[Intent, Tuple[str, ...]], ...] = (
        # Filing prep sits ahead of export status: they share the phrase "ready for filing".
        (Intent.FILING_PREP, _FILING_PREP),
        (Intent.EXPORT_STATUS, _EXPORT_STATUS),
        # ITC and expense summaries sit ahead of totals, which shares "purchases".
        (Intent.ITC_SUMMARY, _ITC_SUMMARY),
        (Intent.EXPENSE_SUMMARY, _EXPENSE),
        (Intent.READINESS, _READINESS),
        (Intent.DEADLINE, _DEADLINE),
        (Intent.RATE_TABLE, _RATE_TABLE),
        (Intent.SCHEME_INFO, _SCHEME_INFO),
        (Intent.TOTALS, _TOTALS),
        (Intent.BLOCKING_ERRORS, _BLOCKING_ERRORS),
        (Intent.NEXT_ACTION, _NEXT_ACTION),
        (Intent.HELP, _HELP),
        (Intent.GREETING, _GREETING),
    )

    for intent, phrases in ordered:
        hits = _first_hit(text, phrases)
        if hits:
            return IntentMatch(intent=intent, confidence=_confidence(hits), matched=hits[:2])

    # 6. Anything that names a GST topic gets the curated explanation.
    concept = find_concept(text)
    if concept:
        return IntentMatch(
            intent=Intent.CONCEPT,
            concept_id=concept.id,
            confidence=0.8,
            matched=[concept.id],
        )

    return IntentMatch(intent=Intent.UNKNOWN, confidence=0.0)
