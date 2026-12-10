"""
Deterministic GST arithmetic for the assistant.

The rule here comes straight from the product spec: an LLM must never decide a
tax figure. So when the owner asks "GST on 1000 at 5 percent", the numbers are
parsed with a regex and the split is computed with Decimal right here.

It is arithmetic on numbers the owner typed, not a filing figure, and it changes
nothing in the database. Rates are only accepted when they exist in the seeded
rate table, or when the owner stated the rate explicitly.
"""

import re
from decimal import ROUND_HALF_UP, Decimal
from typing import Iterable, Optional

from pydantic import BaseModel, ConfigDict

# "1000", "1,000", "1000.50"
_AMOUNT_RE = re.compile(r"(?:rs\.?|rupees|रु|₹)?\s*(\d[\d,]*(?:\.\d{1,2})?)", re.IGNORECASE)
_PERCENT_RE = re.compile(r"(\d{1,2}(?:\.\d{1,2})?)\s*(?:%|percent|प्रतिशत|फ़ीसदी|feesdi)")
_RUPEE_WORD_RE = re.compile(r"(?:rs\.?|rupees|rupee|रु|₹)\s*(\d[\d,]*(?:\.\d{1,2})?)", re.IGNORECASE)

TWOPLACES = Decimal("0.01")


class TaxCalc(BaseModel):
    """The arithmetic result. Every field is computed here, never by a model."""

    taxable_value: Decimal
    rate: Decimal
    total_tax: Decimal
    cgst: Decimal
    sgst: Decimal
    igst: Decimal
    gross: Decimal

    model_config = ConfigDict(arbitrary_types_allowed=True)


def _to_decimal(raw: str) -> Optional[Decimal]:
    try:
        return Decimal(raw.replace(",", "")).quantize(TWOPLACES)
    except Exception:
        return None


def extract_amount(text: str) -> Optional[Decimal]:
    """Finds the taxable value in a question, preferring a number marked with Rs."""
    marked = _RUPEE_WORD_RE.search(text)
    if marked:
        return _to_decimal(marked.group(1))
    for match in _AMOUNT_RE.finditer(text):
        value = _to_decimal(match.group(1))
        if value is not None and value > 0:
            return value
    return None


def extract_rate(text: str) -> Optional[Decimal]:
    """Finds the GST rate the owner typed, e.g. '5%' or '18 percent'."""
    match = _PERCENT_RE.search(text)
    return _to_decimal(match.group(1)) if match else None


def compute_gst(taxable_value: Decimal, rate: Decimal) -> TaxCalc:
    """
    Splits GST into CGST/SGST and IGST using the same rounding as the R02 rule.

    Both figures are returned because which one applies depends on place of
    supply, which this function deliberately does not guess.
    """
    taxable = Decimal(taxable_value).quantize(TWOPLACES)
    percentage = Decimal(rate)
    total_tax = (taxable * percentage / Decimal("100")).quantize(TWOPLACES, rounding=ROUND_HALF_UP)
    half = (total_tax / Decimal("2")).quantize(TWOPLACES, rounding=ROUND_HALF_UP)
    return TaxCalc(
        taxable_value=taxable,
        rate=percentage,
        total_tax=total_tax,
        cgst=half,
        sgst=half,
        igst=total_tax,
        gross=(taxable + total_tax).quantize(TWOPLACES, rounding=ROUND_HALF_UP),
    )


def rate_is_known(rate: Decimal, known_rates: Iterable[Decimal]) -> bool:
    """
    True when the stated rate is one the seeded rate table actually contains.

    Used so the assistant never multiplies by a rate it cannot ground. Rates such
    as 7% or 33% simply do not exist in the GST schedule and are refused.
    """
    target = Decimal(rate).quantize(TWOPLACES)
    return any(Decimal(candidate).quantize(TWOPLACES) == target for candidate in known_rates)
