"""Нагрузочный smoke-тест API без внешних инструментов: только asyncio и httpx.

Пример:
    python tests/load/load_test.py --families 20 --clients 40 --duration 60
"""
from __future__ import annotations

import argparse
import asyncio
import random
import time
import uuid
from collections import Counter
from dataclasses import dataclass
from datetime import date

import httpx


@dataclass
class Scenario:
    client: httpx.AsyncClient
    token: str
    payment_id: str

    @property
    def headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.token}"}


def month_key() -> str:
    return date.today().strftime("%Y-%m")


def idem(headers: dict[str, str]) -> dict[str, str]:
    return {**headers, "Idempotency-Key": uuid.uuid4().hex}


async def prepare(base_url: str, count: int, timeout: float) -> list[Scenario]:
    async def one(index: int) -> Scenario:
        # 198.18.0.0/15 зарезервирован для тестов производительности; адрес уникален для rate limit.
        ip = f"198.18.{(index // 250) % 250}.{index % 250 + 1}"
        client = httpx.AsyncClient(base_url=base_url, timeout=timeout, headers={"X-Forwarded-For": ip})
        created = await client.post("/api/families", json={
            "familyName": f"Нагрузка {index + 1}", "userName": f"Клиент {index + 1}", "pdConsent": True,
        }, headers={"Idempotency-Key": uuid.uuid4().hex})
        created.raise_for_status()
        token = created.json()["token"]
        auth = {"Authorization": f"Bearer {token}"}
        contribution = await client.post("/api/account/contributions", json={"amount": 1_000_000},
                                         headers=idem(auth))
        contribution.raise_for_status()
        payment = await client.post("/api/payments", json={
            "title": "Тестовый платёж", "amount": 100, "category": "other",
            "dueDate": date.today().isoformat(), "paymentMethod": "manual",
            "paymentDetails": {
                "recipient": "Тестовый получатель", "method": "sbp_phone",
                "phone": "+70000000000", "purpose": "Нагрузочный тест",
            },
        }, headers=idem(auth))
        payment.raise_for_status()
        return Scenario(client, token, payment.json()["id"])

    print(f"Подготовка {count} семей…")
    return list(await asyncio.gather(*(one(index) for index in range(count))))


async def execute(scenario: Scenario, operation: str) -> httpx.Response:
    month = month_key()
    if operation == "summary":
        return await scenario.client.get("/api/account/summary", params={"month": month}, headers=scenario.headers)
    if operation == "analytics":
        return await scenario.client.get("/api/analytics", params={"month": month, "months": 6}, headers=scenario.headers)
    if operation == "calendar":
        return await scenario.client.get("/api/calendar", params={"month": month}, headers=scenario.headers)
    if operation == "expense":
        return await scenario.client.post("/api/expenses", json={
            "title": "Покупка под нагрузкой", "amount": random.randint(10, 500),
            "category": "food", "date": date.today().isoformat(), "source": "shared", "splitMode": "none",
        }, headers=idem(scenario.headers))
    return await scenario.client.post(f"/api/payments/{scenario.payment_id}/pay", headers=idem(scenario.headers))


def percentile(values: list[float], p: float) -> float:
    if not values:
        return 0
    ordered = sorted(values)
    position = (len(ordered) - 1) * p
    left = int(position)
    right = min(left + 1, len(ordered) - 1)
    return ordered[left] + (ordered[right] - ordered[left]) * (position - left)


async def run(args) -> None:
    scenarios = await prepare(args.base_url.rstrip("/"), args.families, args.timeout)
    latencies: list[float] = []
    by_operation: dict[str, list[float]] = {}
    errors: Counter[str] = Counter()
    completed = 0
    deadline = time.perf_counter() + args.duration
    operations = ["summary", "analytics", "calendar", "expense", "payment"]
    weights = [30, 20, 20, 20, 10]

    async def worker(index: int) -> None:
        nonlocal completed
        scenario = scenarios[index % len(scenarios)]
        while time.perf_counter() < deadline:
            operation = random.choices(operations, weights=weights, k=1)[0]
            started = time.perf_counter()
            try:
                response = await execute(scenario, operation)
                latency = time.perf_counter() - started
                latencies.append(latency)
                by_operation.setdefault(operation, []).append(latency)
                completed += 1
                if response.status_code >= 400:
                    errors[f"{operation}:http_{response.status_code}"] += 1
            except Exception as exc:  # результат теста, а не падение всего прогона
                latencies.append(time.perf_counter() - started)
                completed += 1
                errors[f"{operation}:{type(exc).__name__}"] += 1

    started = time.perf_counter()
    try:
        await asyncio.gather(*(worker(index) for index in range(args.clients)))
    finally:
        await asyncio.gather(*(scenario.client.aclose() for scenario in scenarios))
    elapsed = time.perf_counter() - started
    failed = sum(errors.values())
    print("\nРезультат")
    print(f"Запросов: {completed}; время: {elapsed:.2f} с; RPS: {completed / elapsed:.2f}")
    print(f"p50: {percentile(latencies, .50) * 1000:.1f} мс; "
          f"p95: {percentile(latencies, .95) * 1000:.1f} мс; "
          f"p99: {percentile(latencies, .99) * 1000:.1f} мс")
    print(f"Ошибки: {failed}/{completed} ({failed / completed * 100 if completed else 0:.2f}%)")
    for kind, count in errors.most_common():
        print(f"  {kind}: {count} ({count / completed * 100:.2f}%)")
    print("По операциям (успешные ответы):")
    for operation in operations:
        values = by_operation.get(operation, [])
        print(f"  {operation}: {len(values)} запросов, p50 {percentile(values, .50) * 1000:.0f} мс, "
              f"p95 {percentile(values, .95) * 1000:.0f} мс")


def parse_args():
    parser = argparse.ArgumentParser(description="Смешанный нагрузочный тест «Общего плана»")
    parser.add_argument("--base-url", default="http://127.0.0.1:18080")
    parser.add_argument("--families", type=int, default=20)
    parser.add_argument("--clients", type=int, default=20)
    parser.add_argument("--duration", type=float, default=30)
    parser.add_argument("--timeout", type=float, default=10)
    args = parser.parse_args()
    if min(args.families, args.clients, args.duration, args.timeout) <= 0:
        parser.error("все числовые параметры должны быть положительными")
    return args


if __name__ == "__main__":
    asyncio.run(run(parse_args()))
