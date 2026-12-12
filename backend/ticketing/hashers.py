from django.contrib.auth.hashers import PBKDF2PasswordHasher


class ProjectPBKDF2Hasher(PBKDF2PasswordHasher):
    """PBKDF2-HMAC-SHA256 at 600,000 iterations: OWASP's minimum for this algorithm.

    Django 5.2's own default is 1,000,000, which costs ~2.4 s per login on a modest laptop. Existing hashes keep
    verifying whatever their stored iteration count is, so the cost can be raised later without a migration.
    """

    iterations = 600_000
