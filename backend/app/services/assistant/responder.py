"""
Turns an intent plus grounded facts into a bilingual answer.

Every figure in the reply is read straight off AssistantFacts. Nothing here
computes tax, guesses a rate or fills a gap: if the facts are empty, the answer
says so.
"""

import re
from typing import List, Tuple

from app.i18n.translator import translate
from app.schemas.assistant import AssistantAction, AssistantFacts
from app.services.assistant.calc import compute_gst, extract_amount, extract_rate, rate_is_known
from app.services.assistant.grounding import Grounding
from app.services.assistant.intents import Intent, IntentMatch
from app.services.assistant.knowledge import CONCEPTS

MAX_RULE_LINES = 3
MAX_INVOICE_LINES = 3

_CONCEPT_BY_ID = {concept.id: concept for concept in CONCEPTS}


def _money(value: float, lang: str) -> str:
    amount = f"{float(value):,.2f}"
    return f"रु {amount}" if lang == "hi" else f"Rs {amount}"


def _action(target: str, lang: str) -> AssistantAction:
    label_key = {
        "review": "ASSISTANT_ACTION_OPEN_REVIEW",
        "export": "ASSISTANT_ACTION_OPEN_EXPORT",
        "scan": "ASSISTANT_ACTION_OPEN_SCAN",
        "summary": "ASSISTANT_ACTION_OPEN_SUMMARY",
    }.get(target, "ASSISTANT_ACTION_OPEN_REVIEW")
    return AssistantAction(type="navigate", target=target, label=translate(label_key, lang))


def _count_phrase(count: int, one_key: str, many_key: str, lang: str) -> str:
    """Picks the singular or plural message so a count of 1 never reads oddly."""
    if count == 1:
        return translate(one_key, lang)
    return translate(many_key, lang, {"count": count})


def to_speech(text: str, lang: str) -> str:
    """
    Makes a reply safe to read out: currency symbols and percent signs become
    words, so speech never says "R S one thousand" or "percent percent".
    """
    spoken = text
    if lang == "hi" or lang == "hinglish":
        spoken = spoken.replace("रु ", "रुपये ")
        spoken = spoken.replace("Rs ", "rupees ")
    else:
        spoken = spoken.replace("Rs ", "rupees ").replace("Rs.", "rupees")
    percent_word = " प्रतिशत " if lang == "hi" else " percent "
    spoken = spoken.replace("%", percent_word)
    return re.sub(r"\s+", " ", spoken).strip()


def _blocking_answer(facts: AssistantFacts, lang: str) -> Tuple[str, List[AssistantAction]]:
    if facts.entries_total == 0:
        return translate("ASSISTANT_NO_ENTRIES", lang, {"period": facts.period}), [
            _action("scan", lang)
        ]
    warnings = _count_phrase(
        facts.warning, "ASSISTANT_WARNING_ONE", "ASSISTANT_WARNING_MANY", lang
    )
    if facts.blocking == 0:
        return translate(
            "ASSISTANT_NO_BLOCKING", lang, {"period": facts.period, "warning": warnings}
        ), [_action("review", lang)]
    key = "ASSISTANT_BLOCKING_COUNT_ONE" if facts.blocking == 1 else "ASSISTANT_BLOCKING_COUNT_MANY"
    return translate(
        key,
        lang,
        {"period": facts.period, "blocking": facts.blocking, "warning": warnings},
    ), [_action("review", lang)]


def _readiness_answer(facts: AssistantFacts, lang: str) -> Tuple[str, List[AssistantAction]]:
    if facts.blocking == 0 and facts.entries_total > 0:
        return translate(
            "ASSISTANT_READINESS_READY", lang, {"total": facts.entries_total}
        ), [_action("export", lang)]
    return translate(
        "ASSISTANT_READINESS_LOCKED",
        lang,
        {"pct": facts.readiness_pct, "count": facts.blocking, "total": facts.entries_total},
    ), [_action("review", lang)]


def _next_action_answer(facts: AssistantFacts, lang: str) -> Tuple[str, List[AssistantAction]]:
    key = facts.next_action_key
    params = dict(facts.next_action_params or {})
    if key == "scan_first_bill":
        return translate("ASSISTANT_NEXT_SCAN", lang, {"period": facts.period}), [
            _action("scan", lang)
        ]
    if key == "review_entries":
        return translate(
            "ASSISTANT_NEXT_REVIEW", lang, {"count": params.get("count", facts.entries_total)}
        ), [_action("review", lang)]
    if key == "fix_blocking_errors":
        count = params.get("count", facts.blocking)
        return translate(
            "ASSISTANT_NEXT_FIX_ONE" if count == 1 else "ASSISTANT_NEXT_FIX",
            lang,
            {"count": count},
        ), [_action("review", lang)]
    return translate("ASSISTANT_NEXT_EXPORT", lang, {"scheme": facts.scheme}), [
        _action("export", lang)
    ]


def _totals_answer(facts: AssistantFacts, lang: str) -> Tuple[str, List[AssistantAction]]:
    params = {
        "period": facts.period,
        "sales": _money(facts.sales, lang),
        "tax": _money(facts.tax_collected, lang),
        "purchases": _money(facts.purchases_itc, lang),
        "excluded": facts.excluded_entries,
    }
    if facts.excluded_entries == 0:
        key = "ASSISTANT_TOTALS_NO_EXCLUSIONS"
    else:
        key = "ASSISTANT_TOTALS"
        params["excluded_note"] = _count_phrase(
            facts.excluded_entries,
            "ASSISTANT_EXCLUDED_ONE",
            "ASSISTANT_EXCLUDED_MANY",
            lang,
        )
    return translate(key, lang, params), [_action("summary", lang)]


def _rule_detail_answer(
    grounding: Grounding, rule_id: str, lang: str
) -> Tuple[str, List[AssistantAction]]:
    findings = grounding.findings(rule_id)
    if not findings:
        return translate(
            "ASSISTANT_RULE_NONE", lang, {"rule_id": rule_id, "period": grounding.facts.period}
        ), [_action("review", lang)]

    header_key = "ASSISTANT_RULE_HEADER_ONE" if len(findings) == 1 else "ASSISTANT_RULE_HEADER_MANY"
    lines = [
        translate(header_key, lang, {"rule_id": rule_id, "count": len(findings), "period": grounding.facts.period})
    ]
    for finding in findings[:MAX_RULE_LINES]:
        message = translate(finding.message_key, lang, dict(finding.message_params))
        lines.append(
            translate(
                "ASSISTANT_RULE_ITEM",
                lang,
                {"entry": finding.invoice_no or finding.entry_id, "message": message},
            )
        )
    action = _action("review", lang)
    action.entry_id = findings[0].entry_id
    return " ".join(lines), [action]


def _scheme_answer(grounding: Grounding, lang: str) -> Tuple[str, List[AssistantAction]]:
    scheme = grounding.scheme_raw
    advice_key = {
        "COMPOSITION": "ASSISTANT_SCHEME_COMPOSITION",
        "QRMP": "ASSISTANT_SCHEME_QRMP",
    }.get(scheme, "ASSISTANT_SCHEME_REGULAR")
    reply = translate(
        "ASSISTANT_SCHEME",
        lang,
        {"scheme": grounding.facts.scheme, "advice": translate(advice_key, lang)},
    )
    return reply, [_action("review", lang)]


def _deadline_answer(facts: AssistantFacts, lang: str) -> Tuple[str, List[AssistantAction]]:
    if not facts.deadlines:
        return translate(
            "ASSISTANT_DEADLINE_NONE", lang, {"scheme": facts.scheme}
        ), [_action("summary", lang)]
    first = facts.deadlines[0]
    return translate(
        "ASSISTANT_DEADLINE",
        lang,
        {"return_type": first.get("return_type", ""), "due_date": first.get("due_date", "")},
    ), [_action("summary", lang)]


def _export_answer(facts: AssistantFacts, lang: str) -> Tuple[str, List[AssistantAction]]:
    if facts.blocking > 0:
        key = "ASSISTANT_EXPORT_LOCKED_ONE" if facts.blocking == 1 else "ASSISTANT_EXPORT_LOCKED"
        return translate(key, lang, {"count": facts.blocking}), [_action("review", lang)]
    return translate("ASSISTANT_EXPORT_READY", lang), [_action("export", lang)]


def _rate_table_answer(facts: AssistantFacts, lang: str) -> Tuple[str, List[AssistantAction]]:
    key = (
        "ASSISTANT_RATE_TABLE_UNVERIFIED"
        if facts.rate_table_has_unverified
        else "ASSISTANT_RATE_TABLE_VERIFIED"
    )
    return translate(key, lang, {"version": facts.rate_table_version}), [
        _action("summary", lang)
    ]


def _concept_answer(match: IntentMatch, lang: str) -> Tuple[str, List[AssistantAction]]:
    """A curated explanation plus the source it is grounded in."""
    concept = _CONCEPT_BY_ID.get(match.concept_id or "")
    if concept is None:
        return translate("ASSISTANT_FALLBACK", lang), [_action("review", lang)]
    explanation = translate(concept.message_key, lang)
    source = translate("ASSISTANT_KB_SOURCE", lang, {"source": concept.source})
    return f"{explanation} {source}", [_action("review", lang)]


def _invoice_answer(grounding: Grounding, match: IntentMatch, lang: str) -> Tuple[str, List[AssistantAction]]:
    if not match.invoice_no:
        return translate("ASSISTANT_INVOICE_NO_NUMBER", lang), [_action("review", lang)]

    invoices = grounding.invoices
    if not invoices:
        return translate(
            "ASSISTANT_INVOICE_NOT_FOUND",
            lang,
            {"invoice_no": match.invoice_no, "period": grounding.facts.period},
        ), [_action("review", lang)]

    def status_of(invoice) -> str:
        key = "ASSISTANT_INVOICE_STATUS_BLOCKING" if invoice.has_blocking else "ASSISTANT_INVOICE_STATUS_OK"
        return translate(key, lang)

    if len(invoices) == 1:
        invoice = invoices[0]
        reply = translate(
            "ASSISTANT_INVOICE_FOUND_ONE",
            lang,
            {
                "period": grounding.facts.period,
                "invoice_no": invoice.invoice_no,
                "party": invoice.party_name or "-",
                "total": _money(invoice.total, lang),
                "status": status_of(invoice),
            },
        )
    else:
        summary = "; ".join(
            f"{invoice.invoice_date or '-'} {_money(invoice.total, lang)} ({status_of(invoice)})"
            for invoice in invoices[:MAX_INVOICE_LINES]
        )
        reply = translate(
            "ASSISTANT_INVOICE_FOUND_MANY",
            lang,
            {
                "invoice_no": invoices[0].invoice_no,
                "count": len(invoices),
                "summary": summary,
            },
        )

    action = _action("review", lang)
    action.entry_id = invoices[0].entry_id
    return reply, [action]


def _expense_answer(grounding: Grounding, lang: str) -> Tuple[str, List[AssistantAction]]:
    facts = grounding.facts
    if facts.purchases_itc <= 0:
        return translate("ASSISTANT_EXPENSE_NONE", lang, {"period": facts.period}), [
            _action("summary", lang)
        ]

    # A credit balance is a different sentence from an amount payable; never print
    # a negative money figure and leave the owner to work out what it means.
    net = grounding.tax_on_sales - grounding.tax_on_purchases
    key = "ASSISTANT_EXPENSE_SUMMARY_CREDIT" if net < 0 else "ASSISTANT_EXPENSE_SUMMARY"
    reply = translate(
        key,
        lang,
        {
            "period": facts.period,
            "purchases": _money(facts.purchases_itc, lang),
            "itc": _money(grounding.tax_on_purchases, lang),
            "tax": _money(grounding.tax_on_sales, lang),
            "net": _money(abs(net), lang),
        },
    )
    return reply, [_action("summary", lang)]


def _itc_answer(grounding: Grounding, lang: str) -> Tuple[str, List[AssistantAction]]:
    facts = grounding.facts
    reply = translate(
        "ASSISTANT_ITC_EXPLAIN",
        lang,
        {
            "period": facts.period,
            "purchases": _money(facts.purchases_itc, lang),
            "itc": _money(grounding.tax_on_purchases, lang),
        },
    )
    return reply, [_action("summary", lang)]


def _filing_answer(grounding: Grounding, lang: str) -> Tuple[str, List[AssistantAction]]:
    facts = grounding.facts
    export_state = translate(
        "ASSISTANT_FILING_EXPORT_LOCKED" if facts.blocking > 0 else "ASSISTANT_FILING_EXPORT_UNLOCKED",
        lang,
    )
    blocking_note = _count_phrase(
        facts.blocking, "ASSISTANT_BLOCKING_ONE", "ASSISTANT_BLOCKING_MANY", lang
    )
    warnings = _count_phrase(
        facts.warning, "ASSISTANT_WARNING_ONE", "ASSISTANT_WARNING_MANY", lang
    )
    deadline_note = (
        translate("ASSISTANT_DEADLINE_NOTE", lang, {"deadline": facts.deadlines[0].get("due_date", "-")})
        if facts.deadlines
        else translate("ASSISTANT_DEADLINE_NOTE_NONE", lang)
    )
    reply = translate(
        "ASSISTANT_FILING_CHECKLIST",
        lang,
        {
            "period": facts.period,
            "blocking_note": blocking_note,
            "warning": warnings,
            "export_state": export_state,
            "deadline_note": deadline_note,
        },
    )
    return reply, [_action("export" if facts.blocking == 0 else "review", lang)]


def _calc_answer(question: str, grounding: Grounding, lang: str) -> Tuple[str, List[AssistantAction]]:
    """
    Answer an arithmetic question using deterministic code only.

    The rate must be one that exists in the seeded rate table, otherwise it is
    refused rather than multiplied — the assistant never invents a rate.
    """
    amount = extract_amount(question)
    rate = extract_rate(question)

    if amount is None or rate is None:
        return translate("ASSISTANT_CALC_MISSING", lang), [_action("review", lang)]

    # Fail closed: with no verified rate table loaded we cannot ground any rate,
    # so no arithmetic is performed rather than accepting an invented slab.
    if not grounding.known_rates or not rate_is_known(rate, grounding.known_rates):
        return translate("ASSISTANT_CALC_RATE_UNKNOWN", lang, {"rate": f"{rate.normalize():f}"}), [
            _action("review", lang)
        ]

    result = compute_gst(amount, rate)
    reply = translate(
        "ASSISTANT_CALC_RESULT",
        lang,
        {
            "amount": _money(result.taxable_value, lang),
            "rate": f"{result.rate.normalize():f}",
            "total": _money(result.total_tax, lang),
            "cgst": _money(result.cgst, lang),
            "sgst": _money(result.sgst, lang),
            "igst": _money(result.igst, lang),
        },
    )
    return reply, [_action("review", lang)]


def respond(
    match: IntentMatch, grounding: Grounding, lang: str, question: str = ""
) -> Tuple[str, List[AssistantAction]]:
    """Builds (reply, actions) for a classified question, in the requested language."""
    facts = grounding.facts
    intent = match.intent

    if intent in (Intent.GREETING, Intent.HELP):
        return translate("ASSISTANT_GREETING", lang), [_action("review", lang)]
    if intent == Intent.BLOCKING_ERRORS:
        return _blocking_answer(facts, lang)
    if intent == Intent.READINESS:
        return _readiness_answer(facts, lang)
    if intent == Intent.NEXT_ACTION:
        return _next_action_answer(facts, lang)
    if intent == Intent.TOTALS:
        return _totals_answer(facts, lang)
    if intent == Intent.RULE_DETAIL and match.rule_id:
        return _rule_detail_answer(grounding, match.rule_id, lang)
    if intent == Intent.SCHEME_INFO:
        return _scheme_answer(grounding, lang)
    if intent == Intent.DEADLINE:
        return _deadline_answer(facts, lang)
    if intent == Intent.RATE_TABLE:
        return _rate_table_answer(facts, lang)
    if intent == Intent.EXPORT_STATUS:
        return _export_answer(facts, lang)
    if intent == Intent.CONCEPT:
        return _concept_answer(match, lang)
    if intent == Intent.INVOICE_LOOKUP:
        return _invoice_answer(grounding, match, lang)
    if intent == Intent.EXPENSE_SUMMARY:
        return _expense_answer(grounding, lang)
    if intent == Intent.ITC_SUMMARY:
        return _itc_answer(grounding, lang)
    if intent == Intent.FILING_PREP:
        return _filing_answer(grounding, lang)
    if intent == Intent.TAX_CALC:
        return _calc_answer(question, grounding, lang)
    if intent == Intent.OPEN_REVIEW:
        return translate("ASSISTANT_ACTION_OPEN_REVIEW", lang), [_action("review", lang)]
    if intent == Intent.OPEN_EXPORT:
        return translate("ASSISTANT_ACTION_OPEN_EXPORT", lang), [_action("export", lang)]
    if intent == Intent.OPEN_SCAN:
        return translate("ASSISTANT_ACTION_OPEN_SCAN", lang), [_action("scan", lang)]

    return translate("ASSISTANT_FALLBACK", lang), [_action("review", lang)]


def build_suggestions(lang: str) -> List[str]:
    """The chips shown under the mic, in the current language."""
    return [
        translate("ASSISTANT_SUGGEST_BLOCKING", lang),
        translate("ASSISTANT_SUGGEST_NEXT", lang),
        translate("ASSISTANT_SUGGEST_TOTALS", lang),
        translate("ASSISTANT_SUGGEST_DEADLINE", lang),
        translate("ASSISTANT_SUGGEST_EXPORT", lang),
    ]
