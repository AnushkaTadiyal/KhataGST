"""Throwaway demo: prints real answers for the new assistant intents."""

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.deps import get_db
from app.core.database import Base
from app.core.security import create_access_token, hash_password
from app.main import app
from app.models import User
from app.seed_data import seed_db

engine = create_engine(
    "sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool
)
Base.metadata.create_all(bind=engine)
Session = sessionmaker(bind=engine)
db = Session()
seed_db(db)

owner = User(
    email="ramesh@kirana.in",
    password_hash=hash_password("Password123!"),
    business_name="Ramesh Kirana Store",
    gstin="27ABCDE1234F1Z5",
    state_code="27",
    scheme="REGULAR",
    language="en",
)
db.add(owner)
db.commit()
db.refresh(owner)

app.dependency_overrides[get_db] = lambda: (yield db)
client = TestClient(app)
headers = {"Authorization": f"Bearer {create_access_token(subject=owner.id)}"}

client.post(
    "/api/v1/entries",
    json={
        "entry_type": "SALES",
        "invoice_no": "INV-101",
        "invoice_date": "2026-11-04",
        "party_name": "Sharma Provision",
        "party_gstin": "27BADGSTIN",
        "hsn_or_category": "1101",
        "taxable_value": 1000.0,
        "tax_rate": 5.0,
        "cgst": 25.0,
        "sgst": 25.0,
        "total": 1050.0,
    },
    headers=headers,
)
client.post(
    "/api/v1/entries",
    json={
        "entry_type": "PURCHASE",
        "invoice_no": "PUR-77",
        "invoice_date": "2026-11-06",
        "party_name": "Delhi Wholesale",
        "party_gstin": "07AABCG1234F1Z5",
        "hsn_or_category": "1101",
        "taxable_value": 4000.0,
        "tax_rate": 5.0,
        "cgst": 0.0,
        "sgst": 0.0,
        "igst": 200.0,
        "total": 4200.0,
    },
    headers=headers,
)

questions = [
    ("en", "what is CGST"),
    ("hinglish", "CGST kya hai"),
    ("hi", "GSTR-1 क्या है"),
    ("en", "invoice INV-101"),
    ("en", "invoice INV-999"),
    ("en", "show me invoice details"),
    ("hinglish", "mera kharch kitna hai"),
    ("hi", "मेरा ITC कितना है"),
    ("en", "prepare my return"),
    ("en", "GST on 1000 at 18 percent"),
    ("en", "GST on 1000 at 7 percent"),
    ("hinglish", "kitni blocking galtiyan hain"),
]

for locale, question in questions:
    body = client.post(
        "/api/v1/assistant/query",
        json={"text": question, "locale": locale, "period": "2026-11"},
        headers=headers,
    ).json()
    print(f"\n[{locale}] Q: {question}")
    print(f"  intent={body['intent']} lang={body['detected_language']} provider={body['provider']}")
    print(f"  A: {body['reply']}")
    print(f"  actions: {[(a['target'], a['label']) for a in body['actions']]}")

db.close()
