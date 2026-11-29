"""Границы интеграции с банком.

Прототип не знает транспорт и поля реального API банка. Реальная реализация подменяет эти интерфейсы,
сохраняя серверные блокировки, проверку остатка и стабильный operation_id как ключ идемпотентности.
"""
from dataclasses import dataclass
from datetime import date
from typing import Protocol

from .config import get_settings
from .models import Payment


@dataclass(frozen=True)
class BankPayment:
    operation_id: str
    amount_kop: int
    provider_category: str | None
    provider_identifier: str | None
    payment_details: dict | None

    @classmethod
    def of(cls, payment: Payment) -> "BankPayment":
        return cls(
            operation_id=payment.id,
            amount_kop=payment.amount_kop,
            provider_category=payment.provider_category,
            provider_identifier=payment.provider_identifier,
            payment_details=dict(payment.payment_details or {}) or None,
        )


class PaymentGateway(Protocol):
    async def execute(self, payment: BankPayment) -> None:
        """Выполнить операцию идемпотентно по payment.operation_id или поднять исключение."""


class CardStatementProvider(Protocol):
    async def fetch_csv(self, member_id: str, month_key: str, today: date) -> str:
        """Вернуть CSV в формате, который принимает app.statement.parse_statement."""


class DemoPaymentGateway:
    async def execute(self, payment: BankPayment) -> None:
        return None


_demo_payment_gateway = DemoPaymentGateway()


def payment_gateway() -> PaymentGateway:
    backend = get_settings().bank_payment_backend
    if backend != "demo":
        raise RuntimeError(f"Не установлен адаптер BANK_PAYMENT_BACKEND={backend}")
    return _demo_payment_gateway
