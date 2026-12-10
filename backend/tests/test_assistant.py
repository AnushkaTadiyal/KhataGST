"""
Tests for the bilingual voice assistant.

What is actually being defended here:
  1. The classifier is deterministic and works for Hindi, English and Hinglish.
  2. Every number in an answer comes from the rules engine for THAT user.
  3. No answer is ever produced from another user's rows.
  4. A number the model invents is rejected rather than spoken.
  5. The assistant works with the offline deterministic provider.
"""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.user import User, SchemeEnum, LanguageEnum
from app.schemas.assistant import AssistantFacts
from app.services.assistant.intents import Intent, classify, extract_rule_id
from app.services.assistant.llm import allowed_numbers_from, is_grounded, numbers_in

BLOCKING_ENTRY = {
    "entry_type": "SALES",
    "invoice_no": "INV-ASSIST-001",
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


# ==============================================================================
# 1. Deterministic intent classification
# ==============================================================================

@pytest.mark.parametrize(
    "question,expected",
    [
        ("How many blocking errors are there?", Intent.BLOCKING_ERRORS),
        ("what should I do next", Intent.NEXT_ACTION),
        ("what are my sales totals", Intent.TOTALS),
        ("when is my return due", Intent.DEADLINE),
        ("can I export now", Intent.EXPORT_STATUS),
        ("are the rates verified", Intent.RATE_TABLE),
        ("which scheme am I on", Intent.SCHEME_INFO),
        ("how ready is my return", Intent.READINESS),
        ("open the review screen", Intent.OPEN_REVIEW),
        ("hello", Intent.GREETING),
        ("what can you do", Intent.HELP),
    ],
)
def test_intent_classification_english(question, expected):
    assert classify(question).intent == expected


@pytest.mark.parametrize(
    "question,expected",
    [
        ("कितनी रोकने वाली गलतियाँ हैं?", Intent.BLOCKING_ERRORS),
        ("अब क्या करना है?", Intent.NEXT_ACTION),
        ("कुल बिक्री कितनी है?", Intent.TOTALS),
        ("रिटर्न कब जमा करना है?", Intent.DEADLINE),
        ("क्या मैं एक्सपोर्ट कर सकता हूँ?", Intent.EXPORT_STATUS),
        ("नमस्ते", Intent.GREETING),
    ],
)
def test_intent_classification_hindi(question, expected):
    assert classify(question).intent == expected


@pytest.mark.parametrize(
    "question,expected",
    [
        ("kitni galtiyan hain", Intent.BLOCKING_ERRORS),
        ("ab kya karna hai", Intent.NEXT_ACTION),
        ("bikri kitni hui", Intent.TOTALS),
        ("return kab jama karna hai", Intent.DEADLINE),
    ],
)
def test_intent_classification_hinglish(question, expected):
    assert classify(question).intent == expected


@pytest.mark.parametrize(
    "question,rule_id",
    [("what is R02", "R02"), ("explain rule 5", "R05"), ("नियम 3 क्या है", "R03"), ("R10", "R10")],
)
def test_rule_id_extraction(question, rule_id):
    assert extract_rule_id(question) == rule_id
    assert classify(question).intent == Intent.RULE_DETAIL


def test_rule_numbers_outside_rules_are_not_mistaken_for_rule_ids():
    assert extract_rule_id("buy 2 kg atta") is None
    assert extract_rule_id("gstr 1 filing") is None
    assert classify("buy 2 kg atta").intent == Intent.UNKNOWN


def test_unmatched_question_is_unknown_not_guessed():
    match = classify("what is the weather in Shimla")
    assert match.intent == Intent.UNKNOWN
    assert match.confidence == 0.0


# ==============================================================================
# 2. Grounding guard: a fabricated number can never be spoken
# ==============================================================================

def test_llm_reply_with_invented_number_is_rejected():
    facts = AssistantFacts(period="2026-11", scheme="Regular", blocking=2, warning=0)
    allowed = allowed_numbers_from(facts)
    assert is_grounded("You have 2 blocking errors in 2026-11.", allowed) is True
    assert is_grounded("You have 9 blocking errors in 2026-11.", allowed) is False


def test_number_normalization_handles_currency_formatting():
    facts = AssistantFacts(period="2026-11", scheme="Regular", sales=1250.0)
    allowed = allowed_numbers_from(facts)
    assert is_grounded("Sales were Rs 1,250.00 this month.", allowed) is True
    assert numbers_in("Rs 1,250.00") == {"1250"}


# ==============================================================================
# 3. The endpoint answers from this user's real validation results
# ==============================================================================

def test_query_requires_authentication(client: TestClient):
    response = client.post("/api/v1/assistant/query", json={"text": "how many errors", "locale": "en"})
    assert response.status_code == 401


def test_query_rejects_empty_question(client: TestClient, auth_headers):
    headers, _ = auth_headers()
    response = client.post("/api/v1/assistant/query", json={"text": "   "}, headers=headers)
    assert response.status_code == 422


def test_query_rejects_malformed_period(client: TestClient, auth_headers):
    headers, _ = auth_headers()
    response = client.post(
        "/api/v1/assistant/query",
        json={"text": "how many errors", "period": "November 2025"},
        headers=headers,
    )
    assert response.status_code == 422


def test_query_uses_rules_engine_and_offline_provider(client: TestClient, auth_headers):
    headers, _ = auth_headers()
    create = client.post("/api/v1/entries", json=BLOCKING_ENTRY, headers=headers)
    assert create.status_code == 201

    counts = client.get("/api/v1/validation/counts?period=2025-11", headers=headers).json()

    response = client.post(
        "/api/v1/assistant/query",
        json={"text": "how many blocking errors are there", "locale": "en", "period": "2025-11"},
        headers=headers,
    )
    assert response.status_code == 200
    data = response.json()

    assert data["intent"] == "blocking_errors"
    assert data["provider"] == "rule"
    assert data["facts"]["blocking"] == counts["blocking"]
    assert data["facts"]["warning"] == counts["warning"]
    assert str(counts["blocking"]) in data["reply"]
    assert data["actions"][0]["target"] == "review"


def test_hindi_query_answers_in_devanagari(client: TestClient, auth_headers):
    headers, _ = auth_headers()
    client.post("/api/v1/entries", json=BLOCKING_ENTRY, headers=headers)

    response = client.post(
        "/api/v1/assistant/query",
        json={"text": "कितनी रोकने वाली गलतियाँ हैं", "locale": "hi", "period": "2025-11"},
        headers=headers,
    )
    assert response.status_code == 200
    data = response.json()
    assert data["locale"] == "hi"
    assert any("\u0900" <= ch <= "\u097F" for ch in data["reply"]), "reply is not in Devanagari"


def test_empty_period_reports_no_entries_instead_of_inventing(client: TestClient, auth_headers):
    headers, _ = auth_headers()
    response = client.post(
        "/api/v1/assistant/query",
        json={"text": "what are my sales totals", "locale": "en", "period": "2019-01"},
        headers=headers,
    )
    assert response.status_code == 200
    data = response.json()
    assert data["facts"]["entries_total"] == 0
    assert data["facts"]["sales"] == 0.0
    assert "2019-01" in data["reply"]


def test_rule_detail_question_reads_persisted_findings(client: TestClient, auth_headers):
    headers, _ = auth_headers()
    client.post("/api/v1/entries", json=BLOCKING_ENTRY, headers=headers)

    response = client.post(
        "/api/v1/assistant/query",
        json={"text": "what is R01", "locale": "en", "period": "2025-11"},
        headers=headers,
    )
    assert response.status_code == 200
    data = response.json()
    assert data["intent"] == "rule_detail"
    assert data["actions"][0]["entry_id"] is not None
    # The explanation is the same translated rule message the Review screen shows.
    assert "GSTIN" in data["reply"]


def test_rule_detail_for_a_clean_rule_says_there_are_no_findings(client: TestClient, auth_headers):
    headers, _ = auth_headers()
    client.post("/api/v1/entries", json=BLOCKING_ENTRY, headers=headers)

    response = client.post(
        "/api/v1/assistant/query",
        json={"text": "what is R04", "locale": "en", "period": "2025-11"},
        headers=headers,
    )
    assert response.status_code == 200
    data = response.json()
    assert data["intent"] == "rule_detail"
    assert "R04" in data["reply"]
    assert data["actions"][0]["entry_id"] is None


def test_assistant_never_reads_another_users_entries(
    client: TestClient, auth_headers, create_user
):
    owner_headers, _ = auth_headers(create_user(email="owner@khata.in"))
    client.post("/api/v1/entries", json=BLOCKING_ENTRY, headers=owner_headers)

    other_headers, _ = auth_headers(create_user(email="other@khata.in", gstin="29ABCDE1234F1Z5"))

    response = client.post(
        "/api/v1/assistant/query",
        json={"text": "how many blocking errors", "locale": "en", "period": "2025-11"},
        headers=other_headers,
    )
    assert response.status_code == 200
    facts = response.json()["facts"]
    assert facts["entries_total"] == 0
    assert facts["blocking"] == 0


def test_composition_user_hears_composition_advice(
    client: TestClient, auth_headers, create_user, db_session: Session
):
    user = create_user(
        email="comp@khata.in",
        gstin="27ABCDE1234F1Z5",
        scheme=SchemeEnum.COMPOSITION,
    )
    headers, _ = auth_headers(user)
    response = client.post(
        "/api/v1/assistant/query",
        json={"text": "which scheme am I on", "locale": "en", "period": "2025-11"},
        headers=headers,
    )
    assert response.status_code == 200
    body = response.json()
    assert body["intent"] == "scheme_info"
    assert "COMPOSITION" in body["facts"]["scheme"].upper()


def test_counts_are_grammatical_and_summary_action_is_labelled(client: TestClient, auth_headers):
    headers, _ = auth_headers()
    client.post("/api/v1/entries", json=BLOCKING_ENTRY, headers=headers)

    def ask(text: str) -> dict:
        return client.post(
            "/api/v1/assistant/query",
            json={"text": text, "locale": "en", "period": "2025-11"},
            headers=headers,
        ).json()

    next_step = ask("what should I do next")
    assert next_step["facts"]["blocking"] == 1
    assert "Fix 1 blocking error," in next_step["reply"]
    assert "1 blocking errors" not in next_step["reply"]

    export = ask("can I export now")
    assert "1 blocking error must be fixed first" in export["reply"]

    totals = ask("what are my sales totals")
    assert totals["actions"][0]["target"] == "summary"
    assert totals["actions"][0]["label"] == "Open summary"
    if totals["facts"]["excluded_entries"] == 1:
        assert "1 entry is left out" in totals["reply"]


def test_unknown_question_falls_back_without_llm(client: TestClient, auth_headers):
    headers, _ = auth_headers()
    response = client.post(
        "/api/v1/assistant/query",
        json={"text": "what is the weather in Shimla", "locale": "en", "period": "2025-11"},
        headers=headers,
    )
    assert response.status_code == 200
    body = response.json()
    assert body["intent"] == "unknown"
    assert body["provider"] == "rule"
    assert "weather" not in body["reply"]


# ==============================================================================
# 4. Suggestions
# ==============================================================================

def test_suggestions_are_localized_and_require_auth(client: TestClient, auth_headers):
    assert client.get("/api/v1/assistant/suggestions").status_code == 401

    headers, _ = auth_headers()
    english = client.get("/api/v1/assistant/suggestions?locale=en", headers=headers).json()
    hindi = client.get("/api/v1/assistant/suggestions?locale=hi", headers=headers).json()

    assert len(english) == len(hindi) > 0
    assert english[0]["text"] != hindi[0]["text"]
    assert any("\u0900" <= ch <= "\u097F" for ch in hindi[0]["text"])
