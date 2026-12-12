"""Money is stored as integer minor units (cents) to avoid float error (ADR-4); the API exposes decimals."""


def to_cents(price: float) -> int:
    return round(price * 100)


def from_cents(cents: int) -> int | float:
    return cents // 100 if cents % 100 == 0 else cents / 100
