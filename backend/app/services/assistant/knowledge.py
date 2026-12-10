"""
Curated GST concept knowledge base.

Why a hand-written table and not the LLM: this project's non-negotiable is that
GST tax logic, rates and thresholds must never come from model memory. Concept
explanations are therefore reviewed content, each carrying the source it is
grounded in, and each answer is the same every time.

The KB deliberately states NO rates and NO thresholds. When a question needs a
number, the responder reads it from the seeded rate table / settings instead
(see grounding.py), so a stale KB can never invent a tax figure.
"""

from dataclasses import dataclass, field
from typing import List, Optional, Tuple


@dataclass(frozen=True)
class Concept:
    """One explanation the assistant is allowed to give about GST itself."""

    id: str
    message_key: str
    source: str
    # English / Hinglish (Roman) keywords. Devanagari is matched separately below.
    keywords: Tuple[str, ...] = ()
    hindi_keywords: Tuple[str, ...] = ()
    hinglish_keywords: Tuple[str, ...] = ()


CONCEPTS: Tuple[Concept, ...] = (
    Concept(
        id="CGST_SGST",
        message_key="KB_CGST_SGST",
        source="CGST Act 2017, s.9",
        keywords=("cgst", "sgst", "central gst", "state gst"),
        hindi_keywords=("सीजीएसटी", "एसजीएसटी"),
        hinglish_keywords=("cgst sgst kya",),
    ),
    Concept(
        id="IGST",
        message_key="KB_IGST",
        source="IGST Act 2017, s.7-8",
        keywords=("igst", "inter state", "interstate", "integrated gst"),
        hindi_keywords=("आईजीएसटी", "अंतर राज्य"),
        hinglish_keywords=("igst kya",),
    ),
    Concept(
        id="GSTIN",
        message_key="KB_GSTIN",
        source="GSTN registration schema / CGST Rule 10",
        keywords=("gstin", "gst number", "registration number", "checksum"),
        hindi_keywords=("जीएसटीआईएन", "जीएसटी नंबर"),
        hinglish_keywords=("gstin kya", "gst number kaise"),
    ),
    Concept(
        id="ITC",
        message_key="KB_ITC",
        source="CGST Act 2017, s.16",
        keywords=("itc", "input tax credit", "credit", "set off", "setoff"),
        hindi_keywords=("इनपुट टैक्स क्रेडिट", "आईटीसी"),
        hinglish_keywords=("itc kya", "credit kya"),
    ),
    Concept(
        id="GSTR1",
        message_key="KB_GSTR1",
        source="GSTN return filing guide / CGST Rule 59",
        keywords=("gstr-1", "gstr1", "gstr 1", "outward supply"),
        hindi_keywords=("जीएसटीआर-1", "जीएसटीआर 1"),
        hinglish_keywords=("gstr1 kya", "gstr 1 kya"),
    ),
    Concept(
        id="GSTR3B",
        message_key="KB_GSTR3B",
        source="GSTN return filing guide / CGST Rule 61",
        keywords=("gstr-3b", "gstr3b", "gstr 3b", "summary return"),
        hindi_keywords=("जीएसटीआर-3बी", "जीएसटीआर 3बी"),
        hinglish_keywords=("gstr3b kya", "gstr 3b kya"),
    ),
    Concept(
        id="COMPOSITION",
        message_key="KB_COMPOSITION",
        source="CGST Act 2017, s.10",
        keywords=("composition scheme", "composition dealer", "cmp-08", "cmp08", "gstr-4"),
        hindi_keywords=("कंपोज़िशन", "कम्पोजिशन"),
        hinglish_keywords=("composition kya",),
    ),
    Concept(
        id="QRMP",
        message_key="KB_QRMP",
        source="GST Council QRMP scheme (Notification 84/2020-CT)",
        keywords=("qrmp", "quarterly return", "monthly payment"),
        hindi_keywords=("क्यूआरएमपी",),
        hinglish_keywords=("qrmp kya",),
    ),
    Concept(
        id="INVOICE_UPLOAD",
        message_key="KB_INVOICE_UPLOAD",
        source="KhataGST user guide (Scan and Review screens)",
        keywords=("upload", "scan", "extract", "photo", "camera", "how do i add"),
        hindi_keywords=("अपलोड", "स्कैन", "फ़ोटो", "फोटो"),
        hinglish_keywords=("upload kaise", "scan kaise", "bill kaise"),
    ),
    Concept(
        id="VALIDATION",
        message_key="KB_VALIDATION",
        source="KhataGST rules engine R01-R10",
        keywords=("blocking", "warning", "validation error", "what does error mean"),
        hindi_keywords=("रोकने वाली गलती", "चेतावनी", "जाँच"),
        hinglish_keywords=("blocking kya", "warning kya", "galti kya matlab"),
    ),
    Concept(
        id="EXPORT",
        message_key="KB_EXPORT",
        source="KhataGST export module",
        keywords=("export", "excel file", "json file", "download"),
        hindi_keywords=("एक्सपोर्ट", "डाउनलोड"),
        hinglish_keywords=("export kaise", "download kaise"),
    ),
    Concept(
        id="FILING",
        message_key="KB_FILING",
        source="KhataGST return checklist",
        keywords=("file return", "filing preparation", "how do i file", "prepare"),
        hindi_keywords=("रिटर्न फाइल", "फाइलिंग"),
        hinglish_keywords=("file kaise", "return kaise bhare"),
    ),
    Concept(
        id="HSN",
        message_key="KB_HSN",
        source="CBIC HSN classification guidance",
        keywords=("hsn", "classification", "hsn code"),
        hindi_keywords=("एचएसएन", "वर्गीकरण"),
        hinglish_keywords=("hsn kya",),
    ),
    Concept(
        id="RATE_TABLE",
        message_key="KB_RATE_TABLE",
        source="KhataGST rate table governance (PROJECT_SPEC principle 5)",
        keywords=("rate table", "gst rate", "tax rate", "rate verified"),
        hindi_keywords=("दर तालिका", "जीएसटी दर"),
        hinglish_keywords=("rate kya", "gst rate kya"),
    ),
    Concept(
        id="TAX_CALC",
        message_key="KB_TAX_CALC",
        source="CGST Act 2017, s.9 (arithmetic only)",
        keywords=("how is gst calculated", "gst calculation", "calculate gst", "formula"),
        hindi_keywords=("गणना", "कैसे लगता है"),
        hinglish_keywords=("gst kaise nikale", "calculate kaise"),
    ),
)


def _contains(haystack: str, needle: str) -> bool:
    return needle in haystack


def find_concept(text_lower: str) -> Optional[Concept]:
    """
    Returns the single best concept the question is about, or None.

    Longest keyword wins so "composition scheme" beats a bare "scheme", and
    "gstr 3b" beats "gstr 1" in a question that mentions both.
    """
    best: Optional[Tuple[int, Concept]] = None
    for concept in CONCEPTS:
        for keyword in concept.keywords + concept.hindi_keywords + concept.hinglish_keywords:
            if _contains(text_lower, keyword):
                score = len(keyword)
                if best is None or score > best[0]:
                    best = (score, concept)
    return best[1] if best else None


def all_concept_ids() -> List[str]:
    return [concept.id for concept in CONCEPTS]
