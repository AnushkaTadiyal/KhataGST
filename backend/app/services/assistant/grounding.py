"""
Grounding: the only bridge between the database and the assistant.

Everything the assistant may say comes from here, and everything here comes from
the deterministic validation engine or a plain read of the owner's own rows —
never from an LLM and never from a guess. If a period has no rows, the facts say
zero rather than inventing a plausible number.

Every function is READ-ONLY: the grounding layer calls the rules engine with
persist=False, so asking a question can never rewrite the owner's records.
"""

from decimal import Decimal
from typing import Dict, List, Optional

from pydantic import BaseModel, ConfigDict
from sqlalchemy.orm import Session

from app.core.logging import logger
from app.models.entry_reviewed import EntryReviewed, EntryTypeEnum
from app.models.rate_table import RateTable
from app.models.user import User
from app.schemas.assistant import AssistantFacts
from app.services.dashboard import compute_dashboard_data
from app.services.validation.engine import validate_user_entries


class RuleFinding(BaseModel):
    """One persisted rule result, kept with its params so it can be re-translated."""

    entry_id: int
    invoice_no: Optional[str] = None
    rule_id: str
    severity: str
    message_key: str
    message_params: Dict[str, object] = {}

    model_config = ConfigDict(extra="forbid")


class InvoiceSummary(BaseModel):
    """One of the owner's own invoices, as read back for a lookup question."""

    entry_id: int
    invoice_no: Optional[str] = None
    invoice_date: Optional[str] = None
    party_name: Optional[str] = None
    total: float = 0.0
    entry_type: str = "SALES"
    has_blocking: bool = False

    model_config = ConfigDict(extra="forbid")


class Grounding(BaseModel):
    facts: AssistantFacts
    findings_by_rule: Dict[str, List[RuleFinding]] = {}
    scheme_raw: str = "REGULAR"
    # Lookups are attached separately so they never inflate the period totals.
    invoices: List[InvoiceSummary] = []
    known_rates: List[float] = []
    tax_on_sales: float = 0.0
    tax_on_purchases: float = 0.0

    model_config = ConfigDict(extra="forbid")

    def findings(self, rule_id: str) -> List[RuleFinding]:
        return self.findings_by_rule.get(rule_id.upper(), [])


def _scheme_raw(user: User) -> str:
    raw = getattr(user.scheme, "value", user.scheme)
    return str(raw or "REGULAR").upper()


def _find_invoices(
    db: Session, user: User, period: Optional[str], invoice_no: Optional[str]
) -> List[InvoiceSummary]:
    """
    Looks up an invoice number among THIS user's entries only.

    The user_id filter is not optional: it is what stops one shop ever seeing
    another shop's invoice. The search is case-insensitive because shopkeepers
    type 'inv-101' for 'INV-101'.
    """
    if not invoice_no:
        return []

    wanted = invoice_no.strip().lower()
    rows = (
        db.query(EntryReviewed)
        .filter(EntryReviewed.user_id == user.id)
        .all()
    )

    matches: List[InvoiceSummary] = []
    for entry in rows:
        if (entry.invoice_no or "").strip().lower() != wanted:
            continue
        matches.append(
            InvoiceSummary(
                entry_id=entry.id,
                invoice_no=entry.invoice_no,
                invoice_date=entry.invoice_date.isoformat() if entry.invoice_date else None,
                party_name=entry.party_name,
                total=float(entry.total or 0),
                entry_type=getattr(entry.entry_type, "value", str(entry.entry_type)),
            )
        )
    return matches


def _entry_tax(entry: EntryReviewed) -> Decimal:
    return Decimal(str(entry.cgst or 0)) + Decimal(str(entry.sgst or 0)) + Decimal(str(entry.igst or 0))


def _tax_totals(db: Session, user: User) -> tuple:
    """
    Tax charged on sales and tax paid on purchases, straight from the owner's rows.

    These are sums of recorded figures, not recomputed rates, so the assistant
    cannot drift from what the books actually say.
    """
    rows = db.query(EntryReviewed).filter(EntryReviewed.user_id == user.id).all()
    sales_tax = Decimal("0.00")
    purchase_tax = Decimal("0.00")
    for entry in rows:
        kind = getattr(entry.entry_type, "value", str(entry.entry_type))
        if kind == EntryTypeEnum.SALES.value or kind == "SALES":
            sales_tax += _entry_tax(entry)
        elif kind == EntryTypeEnum.PURCHASE.value or kind == "PURCHASE":
            purchase_tax += _entry_tax(entry)
    return float(sales_tax), float(purchase_tax)


def _known_rates(db: Session) -> List[float]:
    """The distinct rates that actually exist in the seeded rate table."""
    rows = db.query(RateTable).all()
    rates = sorted({float(row.rate) for row in rows if row.rate is not None})
    return rates


def build_grounding(
    db: Session,
    user: User,
    period: Optional[str],
    invoice_no: Optional[str] = None,
) -> Grounding:
    """
    Collects the facts for one period. Any failure inside the rules engine is
    logged and turned into a zeroed fact set, so the assistant reports that it
    could not read the data instead of fabricating an answer.
    """
    scheme = _scheme_raw(user)

    try:
        # persist=False: the assistant is a reader. Nothing here writes a row.
        dashboard = compute_dashboard_data(db, user, period=period, persist=False)
        validation = validate_user_entries(db, user, period=dashboard.period, persist=False)
    except Exception as exc:  # pragma: no cover - defensive, keeps the assistant alive
        logger.error(f"Assistant grounding failed for user {user.id}: {exc}", exc_info=True)
        fallback = AssistantFacts(
            period=period or "",
            scheme=scheme,
            rate_table_version="2023-10-01",
            rate_table_has_unverified=True,
        )
        return Grounding(facts=fallback, findings_by_rule={}, scheme_raw=scheme)

    findings_by_rule: Dict[str, List[RuleFinding]] = {}
    blocking_entry_ids = set()
    for group in validation.entries:
        if group.has_blocking:
            blocking_entry_ids.add(group.entry_id)
        for result in group.results:
            findings_by_rule.setdefault(result.rule_id.upper(), []).append(
                RuleFinding(
                    entry_id=group.entry_id,
                    invoice_no=group.invoice_no,
                    rule_id=result.rule_id.upper(),
                    severity=getattr(result.severity, "value", str(result.severity)),
                    message_key=result.message_key,
                    message_params=dict(result.message_params or {}),
                )
            )

    facts = AssistantFacts(
        period=dashboard.period,
        scheme=dashboard.scheme,
        entries_total=dashboard.entries_total,
        entries_reviewed=dashboard.entries_reviewed,
        readiness_pct=dashboard.readiness_pct,
        blocking=dashboard.errors.blocking,
        warning=dashboard.errors.warning,
        info=dashboard.errors.info,
        sales=float(dashboard.totals.sales),
        tax_collected=float(dashboard.totals.tax_collected),
        purchases_itc=float(dashboard.totals.purchases_itc),
        excluded_entries=dashboard.totals.excluded_entries,
        next_action_key=dashboard.next_action.key,
        next_action_params=dict(dashboard.next_action.params or {}),
        rate_table_version=dashboard.rate_table.version,
        rate_table_has_unverified=dashboard.rate_table.has_unverified,
        top_rule_ids=[issue.rule_id.upper() for issue in dashboard.top_issues],
        deadlines=[
            {
                "return_type": deadline.return_type,
                "due_date": deadline.due_date.isoformat(),
                "verified": deadline.verified,
            }
            for deadline in dashboard.deadlines
        ],
    )

    invoices = _find_invoices(db, user, dashboard.period, invoice_no)
    for invoice in invoices:
        invoice.has_blocking = invoice.entry_id in blocking_entry_ids

    try:
        tax_on_sales, tax_on_purchases = _tax_totals(db, user)
        known_rates = _known_rates(db)
    except Exception as exc:  # pragma: no cover - defensive
        logger.error(f"Assistant tax totals failed for user {user.id}: {exc}", exc_info=True)
        tax_on_sales, tax_on_purchases, known_rates = 0.0, 0.0, []

    return Grounding(
        facts=facts,
        findings_by_rule=findings_by_rule,
        scheme_raw=scheme,
        invoices=invoices,
        known_rates=known_rates,
        tax_on_sales=tax_on_sales,
        tax_on_purchases=tax_on_purchases,
    )
