"""The single source of "now". Services call `clock.now()`; tests swap the provider to sit just before or
after an event's start time without sleeping."""
from collections.abc import Callable
from datetime import datetime, timezone

_default: Callable[[], datetime] = lambda: datetime.now(timezone.utc)  # noqa: E731
_provider: Callable[[], datetime] = _default


def now() -> datetime:
    return _provider()


def set_provider(provider: Callable[[], datetime]) -> None:
    global _provider
    _provider = provider


def reset() -> None:
    set_provider(_default)
