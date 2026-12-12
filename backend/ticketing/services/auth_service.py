import time
from functools import lru_cache
from typing import NamedTuple

import jwt
from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password
from django.db import IntegrityError

from ..errors import AppError
from ..models import User
from ..serializers import user_json


class AuthContext(NamedTuple):
    """The identity extracted from a verified JWT."""

    user_id: int
    role: str


@lru_cache(maxsize=4)
def _dummy_hash_for(hasher: str) -> str:
    return make_password('dummy-password-for-timing')


def _dummy_hash() -> str:
    # Compared against when the email is unknown, using the same hasher (and cost) as real accounts,
    # so response time does not reveal which emails are registered.
    return _dummy_hash_for(settings.PASSWORD_HASHERS[0])


def _email_taken() -> AppError:
    return AppError('EMAIL_TAKEN', 'An account with this email already exists.')


class AuthService:
    """Registration, login and JWT issue/verify."""

    def register(self, data: dict) -> dict:
        email = data['email'].lower()
        if User.objects.filter(email=email).exists():
            raise _email_taken()
        try:
            # Role is never taken from input: admins are provisioned out-of-band (`manage.py seed`).
            user = User.objects.create(name=data['name'], email=email, password_hash=make_password(data['password']), role='user')
        except IntegrityError:  # lost a race with a concurrent registration of the same email
            raise _email_taken() from None
        return {'user': user_json(user), 'token': self.sign(user)}

    def login(self, data: dict) -> dict:
        user = User.objects.filter(email=data['email'].strip().lower()).first()
        # Always run one hash comparison so unknown emails and wrong passwords cost the same.
        password_ok = check_password(data['password'], user.password_hash if user else _dummy_hash())
        if user is None or not password_ok:
            raise AppError('INVALID_CREDENTIALS', 'Incorrect email or password.')
        return {'user': user_json(user), 'token': self.sign(user)}

    def sign(self, user: User) -> str:
        claims = {'sub': str(user.id), 'role': user.role, 'exp': int(time.time()) + settings.JWT_TTL_SECONDS}
        return jwt.encode(claims, settings.JWT_SECRET, algorithm='HS256')

    def verify_token(self, token: str) -> AuthContext:
        try:
            # `algorithms` is pinned: tokens with alg=none or a different algorithm are rejected.
            claims = jwt.decode(token, settings.JWT_SECRET, algorithms=['HS256'], options={'require': ['exp', 'sub']})
            role = claims['role']
            if role not in ('user', 'admin'):
                raise ValueError('unknown role')
            return AuthContext(user_id=int(claims['sub']), role=role)
        except (jwt.PyJWTError, ValueError, KeyError, TypeError):
            raise AppError('UNAUTHENTICATED', 'Invalid or expired token.') from None
