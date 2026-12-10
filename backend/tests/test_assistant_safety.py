"""
Safety and accuracy tests for the voice assistant.

These defend the rules that matter more than features:
  1. Asking a question never writes to the database.
  2. One owner's data is never visible to another.
  3. GST arithmetic is code, not the model, and refuses unknown rates.
  4. No answer invents an invoice, a rate or a tax figure.
  5. The assistant never mutates invoices — it only points at Review.
  6. A failing LLM provider degrades to the deterministic answer.
"""

from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.audit_log import AuditLog
from app.models.entry_reviewed import EntryReviewed
from app.models.user import User
from app.models.validation_result import ValidationResult
from app.schemas.assistant import AssistantFacts
from app.services.assistant.calc import compute_gst, extract_amount, extract_rate, rate_is_known
from app.services.assistant.language import detect_language, resolve_reply_language

def _entry_row(db_session: Session, entry_id: int) -> dict:
    """Column values only — SQLAlchemy's internal state object is not data."""
    row = db_session.get(EntryReviewed, entry_id)
    return {k: v for k, v in row.__dict__.items() if not k.startswith("_sa_")}


@pytest.fixture(autouse=True)
def reset_assistant_rate_limit():
    """
    The rate limiter is process-global and keyed by client IP, which is constant in
    tests. Reset its counters between tests so the suite measures behaviour rather
    than leftover quota. Production limits are untouched.
    """
    from app.core.rate_limit import assistant_rate_limiter

    assistant_rate_limiter.records.clear()
    yield
    assistant_rate_limiter.records.clear()


ENTRY = {
    "entry_type": "SALES",
    "invoice_no": "INV-SAFE-001",
    "invoice_date": "2025-11-15",
    "party_name": "Cipla Ltd",
    "party_gstin": "BADGSTIN",
    "hsn_or_category": "1101",
    "description": "Wheat Flour Atta",
    "taxable_value": 1000.00,
    "tax_rate": 5.0,
    "cgst": 0.0,
    "sgst": 0.0,
    "igst": 50.0,
    "total": 1050.00,
}


def ask(client: TestClient, headers: dict, text: str, locale: str = "en", period: str = "2025-11") -> dict:
    response = client.post(
        "/api/v1/assistant/query",
        json={"text": text, "locale": locale, "period": period},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    return response.json()


# ==============================================================================
# 1. Read-only guarantee
# ==============================================================================

def test_asking_a_question_writes_nothing(client: TestClient, auth_headers, db_session: Session):
    """
    Regression for the real bug found during the audit: validate_user_entries used to
    delete and rewrite validation_results on every call, so a question silently
    mutated the owner's records.
    """
    headers, user = auth_headers()
    create = client.post("/api/v1/entries", json=ENTRY, headers=headers)
    entry_id = create.json()["id"]

    snapshot = {
        "entries": db_session.query(EntryReviewed).filter_by(user_id=user.id).count(),
        "audit": db_session.query(AuditLog).filter_by(user_id=user.id).count(),
        "validation": db_session.query(ValidationResult).filter_by(entry_id=entry_id).count(),
        "entry_row": _entry_row(db_session, entry_id),
    }

    for question in (
        "how many blocking errors",
        "what are my sales totals",
        "what is R01",
        "can I export now",
        "what is CGST",
        "GST on 1000 at 5 percent",
        "invoice INV-SAFE-001",
    ):
        ask(client, headers, question)

    db_session.expire_all()
    after = {
        "entries": db_session.query(EntryReviewed).filter_by(user_id=user.id).count(),
        "audit": db_session.query(AuditLog).filter_by(user_id=user.id).count(),
        "validation": db_session.query(ValidationResult).filter_by(entry_id=entry_id).count(),
        "entry_row": _entry_row(db_session, entry_id),
    }

    assert after["entries"] == snapshot["entries"]
    assert after["audit"] == snapshot["audit"]
    assert after["validation"] == snapshot["validation"]
    assert after["entry_row"] == snapshot["entry_row"]


def test_answering_does_not_change_financial_values(client: TestClient, auth_headers, db_session: Session, create_user):
    """A question about totals must not alter the totals it reports."""
    headers, user = auth_headers()
    client.post("/api/v1/entries", json=ENTRY, headers=headers)

    before = client.get("/api/v1/validation/counts?period=2025-11", headers=headers).json()

    ask(client, headers, "what are my sales totals")
    ask(client, headers, "what is my ITC")

    after = client.get("/api/v1/validation/counts?period=2025-11", headers=headers).json()
    assert before == after


def test_response_declares_itself_read_only(client: TestClient, auth_headers):
    headers, _ = auth_headers()
    body = ask(client, headers, "how many blocking errors")
    assert body["read_only"] is True
    # The only offered action is navigation — never a mutation.
    for action in body["actions"]:
        assert action["type"] == "navigate"


# ==============================================================================
# 2. Cross-user isolation
# ==============================================================================

def test_invoice_lookup_never_crosses_users(client: TestClient, auth_headers, create_user):
    owner_headers, _ = auth_headers(create_user(email="owner2@khata.in"))
    client.post("/api/v1/entries", json=ENTRY, headers=owner_headers)

    other_headers, _ = auth_headers(
        create_user(email="other2@khata.in", gstin="29ABCDE1234F1Z5")
    )
    body = ask(client, other_headers, "invoice INV-SAFE-001")

    assert body["intent"] == "invoice_lookup"
    assert "could not find" in body["reply"].lower()


def test_owner_can_look_up_their_own_invoice(client: TestClient, auth_headers):
    headers, _ = auth_headers()
    client.post("/api/v1/entries", json=ENTRY, headers=headers)

    body = ask(client, headers, "invoice INV-SAFE-001")
    assert body["intent"] == "invoice_lookup"
    assert "INV-SAFE-001" in body["reply"]
    assert "Cipla" in body["reply"]
    assert body["actions"][0]["entry_id"] is not None


def test_totals_are_scoped_to_the_caller(client: TestClient, auth_headers, create_user):
    owner_headers, _ = auth_headers(create_user(email="owner3@khata.in"))
    client.post("/api/v1/entries", json=ENTRY, headers=owner_headers)

    other_headers, _ = auth_headers(
        create_user(email="other3@khata.in", gstin="29ABCDE1234F1Z5")
    )
    body = ask(client, other_headers, "what are my sales totals")
    assert body["facts"]["sales"] == 0.0
    assert body["facts"]["entries_total"] == 0


# ==============================================================================
# 3. Deterministic arithmetic, never the model
# ==============================================================================

def test_compute_gst_splits_intra_state_correctly():
    result = compute_gst(Decimal("1000"), Decimal("5"))
    assert result.total_tax == Decimal("50.00")
    assert result.cgst == Decimal("25.00")
    assert result.sgst == Decimal("25.00")
    assert result.igst == Decimal("50.00")
    assert result.gross == Decimal("1050.00")


def test_compute_gst_rounds_half_up_not_bankers():
    # 18% of 999.99 = 179.9982 -> 180.00, half 90.00
    result = compute_gst(Decimal("999.99"), Decimal("18"))
    assert result.total_tax == Decimal("180.00")
    assert result.cgst == Decimal("90.00")


def test_amount_and_rate_extraction():
    assert extract_amount("GST on 1000 at 5 percent") == Decimal("1000.00")
    assert extract_amount("GST on Rs 2,500.50 at 18%") == Decimal("2500.50")
    assert extract_rate("GST on 1000 at 5 percent") == Decimal("5.00")
    assert extract_rate("GST on 1000 at 18%") == Decimal("18.00")
    assert extract_amount("how many errors") is None


def test_rate_must_exist_in_the_verified_table():
    assert rate_is_known(Decimal("5"), [Decimal("5"), Decimal("12"), Decimal("18")]) is True
    assert rate_is_known(Decimal("7"), [Decimal("5"), Decimal("12"), Decimal("18")]) is False


def test_algebra_is_refused_for_a_rate_that_does_not_exist(client: TestClient, auth_headers):
    headers, _ = auth_headers()
    body = ask(client, headers, "GST on 1000 at 7 percent")
    assert body["intent"] == "tax_calc"
    # 7% is not a GST slab, so no figure at all may be produced.
    assert "not in the verified rate table" in body["reply"]
    assert "70.00" not in body["reply"]
    assert "35.00" not in body["reply"]


def test_algebra_fails_closed_when_no_rate_table_is_loaded(client: TestClient, auth_headers, monkeypatch):
    """
    Regression: an empty known-rates list used to mean "allow any rate", so a
    question could be answered with an invented slab. It must fail closed.
    """
    from app.services.assistant import engine as engine_module
    from app.services.assistant import grounding as grounding_module

    original = grounding_module.build_grounding

    def without_rates(*args, **kwargs):
        grounding = original(*args, **kwargs)
        grounding.known_rates = []
        return grounding

    # Patch where it is looked up: the engine holds its own reference to the name.
    monkeypatch.setattr(engine_module, "build_grounding", without_rates)

    headers, _ = auth_headers()
    body = ask(client, headers, "GST on 1000 at 18 percent")
    assert "180.00" not in body["reply"]
    assert "not in the verified rate table" in body["reply"]


def test_filing_checklist_is_grammatical_and_states_the_deadline(client: TestClient, auth_headers):
    headers, _ = auth_headers()
    client.post("/api/v1/entries", json=ENTRY, headers=headers)

    body = ask(client, headers, "prepare my return")
    reply = body["reply"]
    assert body["intent"] == "filing_prep"
    assert "1 blocking error" in reply
    assert "1 blocking errors" not in reply
    assert "warnings warnings" not in reply
    # A real deadline or an honest statement that none is recorded — never a dash.
    assert "Deadline: -" not in reply
    assert ("Next deadline:" in reply) or ("No deadline is recorded yet" in reply)


def test_hindi_itc_question_is_not_mistaken_for_a_totals_question(client: TestClient, auth_headers):
    headers, _ = auth_headers()
    client.post("/api/v1/entries", json=ENTRY, headers=headers)

    body = ask(client, headers, "मेरा ITC कितना है", locale="hi")
    assert body["intent"] == "itc_summary"


def test_net_credit_is_worded_as_a_credit_not_a_negative_number(client: TestClient, auth_headers):
    """A negative rupee figure is unreadable and easy to misread as a loss."""
    headers, _ = auth_headers()
    client.post("/api/v1/entries", json=ENTRY, headers=headers)
    client.post(
        "/api/v1/entries",
        json={
            "entry_type": "PURCHASE",
            "invoice_no": "PUR-1",
            "invoice_date": "2025-11-06",
            "party_name": "Wholesaler",
            "hsn_or_category": "1101",
            "taxable_value": 4000.00,
            "tax_rate": 18.0,
            "cgst": 360.00,
            "sgst": 360.00,
            "total": 4720.00,
        },
        headers=headers,
    )

    body = ask(client, headers, "what are my expenses")
    assert body["intent"] == "expense_summary"
    assert "Rs -" not in body["reply"]
    assert "input tax credit" in body["reply"].lower()


def test_valid_calculation_is_reported_as_arithmetic_only(client: TestClient, auth_headers):
    headers, _ = auth_headers()
    body = ask(client, headers, "GST on 1000 at 18 percent")
    assert body["intent"] == "tax_calc"
    assert "180.00" in body["reply"]
    assert "90.00" in body["reply"]
    assert "nothing in your records changed" in body["reply"].lower()


def test_calculation_with_missing_rate_asks_instead_of_guessing(client: TestClient, auth_headers):
    headers, _ = auth_headers()
    body = ask(client, headers, "calculate GST on 1000")
    assert body["intent"] == "tax_calc"
    assert "amount and the rate" in body["reply"].lower()


# ==============================================================================
# 4. No invented data
# ==============================================================================

def test_unknown_invoice_is_reported_missing_not_fabricated(client: TestClient, auth_headers):
    headers, _ = auth_headers()
    body = ask(client, headers, "invoice INV-DOES-NOT-EXIST")
    assert body["intent"] == "invoice_lookup"
    assert "could not find" in body["reply"].lower()
    assert "0.00" not in body["reply"]


def test_invoice_question_without_number_asks_for_one(client: TestClient, auth_headers):
    headers, _ = auth_headers()
    body = ask(client, headers, "show me invoice details")
    assert body["intent"] == "invoice_lookup"
    assert "which invoice number" in body["reply"].lower()


def test_empty_period_reports_zero_purchases_not_a_guess(client: TestClient, auth_headers):
    headers, _ = auth_headers()
    body = ask(client, headers, "what are my expenses", period="2019-01")
    assert body["facts"]["purchases_itc"] == 0.0
    assert "no purchase entries" in body["reply"].lower()


def test_knowledge_answers_carry_their_source(client: TestClient, auth_headers):
    headers, _ = auth_headers()
    body = ask(client, headers, "what is CGST")
    assert body["intent"] == "concept"
    assert "Source:" in body["reply"]
    # A concept answer must not smuggle in a rate figure.
    assert "%" not in body["reply"].split("Source:")[0]


def test_knowledge_base_states_no_rates_or_thresholds():
    """
    Guards the spec rule that GST rates and thresholds must never come from
    static text: the curated explanations must not contain a percentage or a
    crore/lakh figure.
    """
    from app.i18n.translator import CATALOGS
    from app.services.assistant.knowledge import CONCEPTS

    for lang in ("en", "hi", "hinglish"):
        catalog = CATALOGS[lang]
        for concept in CONCEPTS:
            text = catalog[concept.message_key]
            assert "%" not in text, f"{lang}:{concept.message_key} states a rate"
            assert "percent" not in text.lower() or "rate" in text.lower()
            for banned in ("crore", "lakh", "करोड़", "लाख"):
                assert banned not in text.lower(), f"{lang}:{concept.message_key} states a threshold"


# ==============================================================================
# 5. Language handling
# ==============================================================================

@pytest.mark.parametrize(
    "text,expected",
    [
        ("कितनी गलतियाँ हैं", "hi"),
        ("how many blocking errors", "en"),
        ("kitni galtiyan hain", "hinglish"),
        ("mera total bikri kitna hai", "hinglish"),
        ("show me my total sales", "en"),
        ("123", None),
    ],
)
def test_language_detection(text, expected):
    assert detect_language(text) == expected


def test_reply_language_follows_the_question_not_the_ui(client: TestClient, auth_headers):
    headers, _ = auth_headers()
    # UI is English, but the owner typed Hinglish.
    body = ask(client, headers, "kitni blocking galtiyan hain", locale="en")
    assert body["locale"] == "hinglish"
    assert body["detected_language"] == "hinglish"


def test_hinglish_reply_is_roman_script(client: TestClient, auth_headers):
    headers, _ = auth_headers()
    body = ask(client, headers, "total bikri kitni hai", locale="hinglish")
    reply = body["reply"]
    assert not any("\u0900" <= ch <= "\u097F" for ch in reply), "Hinglish reply leaked Devanagari"
    assert any(word in reply.lower() for word in ("bikri", "ke liye", "hai"))


def test_ambiguous_question_uses_the_requested_locale(client: TestClient, auth_headers):
    headers, _ = auth_headers()
    body = ask(client, headers, "123", locale="hi")
    assert body["locale"] == "hi"


def test_every_catalog_defines_the_same_assistant_keys():
    """A missing Hinglish key would silently fall back to English mid-sentence."""
    from app.i18n.translator import CATALOGS

    english_keys = {k for k in CATALOGS["en"] if k.startswith(("KB_", "ASSISTANT_"))}
    for lang in ("hi", "hinglish"):
        missing = english_keys - set(CATALOGS[lang])
        assert not missing, f"{lang} is missing {sorted(missing)}"


# ==============================================================================
# 6. Provider failure and auth
# ==============================================================================

def test_llm_provider_failure_degrades_to_deterministic_reply(client: TestClient, auth_headers, monkeypatch):
    """If the optional LLM raises, the owner still gets a grounded answer."""
    from app.services.assistant import engine as engine_module

    class ExplodingLLM:
        name = "groq"

        def phrase(self, question, facts, lang):
            raise RuntimeError("provider timeout")

    monkeypatch.setattr(engine_module, "get_llm_provider", lambda: ExplodingLLM())

    headers, _ = auth_headers()
    response = client.post(
        "/api/v1/assistant/query",
        json={"text": "what is the weather in Shimla", "locale": "en", "period": "2025-11"},
        headers=headers,
    )
    # The exception must not escape as a 500.
    assert response.status_code == 200
    body = response.json()
    assert body["provider"] == "rule"


def test_llm_hallucinated_number_is_not_shown(client: TestClient, auth_headers, monkeypatch):
    from app.services.assistant import engine as engine_module

    class LyingLLM:
        name = "groq"

        def phrase(self, question, facts, lang):
            return "You have 99 blocking errors and a penalty of Rs 50000."

    monkeypatch.setattr(engine_module, "get_llm_provider", lambda: LyingLLM())

    headers, _ = auth_headers()
    body = ask(client, headers, "what is the weather in Shimla")
    assert body["provider"] == "rule"
    assert "99" not in body["reply"]
    assert "50000" not in body["reply"]


def test_grounded_llm_reply_is_allowed(client: TestClient, auth_headers, monkeypatch):
    from app.services.assistant import engine as engine_module

    class HonestLLM:
        name = "groq"

        def phrase(self, question, facts, lang):
            return f"You have {facts.blocking} blocking errors in {facts.period}."

    monkeypatch.setattr(engine_module, "get_llm_provider", lambda: HonestLLM())

    headers, _ = auth_headers()
    body = ask(client, headers, "what is the weather in Shimla")
    assert body["provider"] == "groq"


def test_expired_or_missing_token_is_rejected(client: TestClient):
    response = client.post(
        "/api/v1/assistant/query", json={"text": "how many errors", "locale": "en"}
    )
    assert response.status_code == 401
    assert response.json()["code"] == "UNAUTHORIZED"


def test_invalid_token_is_rejected(client: TestClient):
    response = client.post(
        "/api/v1/assistant/query",
        json={"text": "how many errors", "locale": "en"},
        headers={"Authorization": "Bearer not-a-real-token"},
    )
    assert response.status_code == 401


# ==============================================================================
# 7. Hinglish / Hindi / English parity on the same question
# ==============================================================================

def test_same_question_in_three_languages_reports_the_same_facts(client: TestClient, auth_headers):
    headers, _ = auth_headers()
    client.post("/api/v1/entries", json=ENTRY, headers=headers)

    english = ask(client, headers, "how many blocking errors are there", locale="en")
    hindi = ask(client, headers, "कितनी रोकने वाली गलतियाँ हैं", locale="hi")
    hinglish = ask(client, headers, "kitni blocking galtiyan hain", locale="hinglish")

    assert english["intent"] == hindi["intent"] == hinglish["intent"] == "blocking_errors"
    assert english["facts"]["blocking"] == hindi["facts"]["blocking"] == hinglish["facts"]["blocking"]
    assert hindi["locale"] == "hi"
    assert hinglish["locale"] == "hinglish"
