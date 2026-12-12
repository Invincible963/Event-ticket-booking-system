#!/usr/bin/env python
"""Django's command-line entry point (used for runserver, migrate, seed, test)."""
import os
import sys
from pathlib import Path


def load_dev_env() -> None:
    """Local convenience: read backend/.env.development (never overrides real environment variables).

    That file holds a *public* development-only secret. wsgi.py deliberately does not load it, so a
    deployed server without its own JWT_SECRET fails closed instead of using a known value.
    """
    path = Path(__file__).resolve().parent / '.env.development'
    if not path.exists():
        return
    for line in path.read_text(encoding='utf-8').splitlines():
        line = line.strip()
        if line and not line.startswith('#') and '=' in line:
            key, _, value = line.partition('=')
            os.environ.setdefault(key.strip(), value.strip())


def main() -> None:
    load_dev_env()
    os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')
    from django.core.management import execute_from_command_line

    execute_from_command_line(sys.argv)


if __name__ == '__main__':
    main()
