"""Sample retrieval queries. Usage: python -m scripts.rag_demo"""
from app.rag import detect_sport, retrieve

QUESTIONS = [
    "What is LBW in cricket?",
    "When is a player offside?",
    "What happens in a do or die raid?",
    "What does a goalkeeper do?",
    "How many players are on court in kabaddi?",
    "How do I win a cricket match by chasing?",
]

for q in QUESTIONS:
    print(f"\nQ: {q}  [sport={detect_sport(q)}]")
    for c in retrieve(q, k=3):
        print(f"  {c['score']:.2f} {c['entity_type']:<8} {c['content'].splitlines()[0]}")
