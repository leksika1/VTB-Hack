"""Небольшой in-process реестр метрик Prometheus без внешней зависимости."""
from __future__ import annotations

import asyncio
from collections import Counter

BUCKETS = (0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0)
_requests: Counter[tuple[str, str, int]] = Counter()
_duration_count: Counter[tuple[str, str]] = Counter()
_duration_sum: Counter[tuple[str, str]] = Counter()
_duration_buckets: Counter[tuple[str, str, float]] = Counter()
_background_errors: Counter[str] = Counter()
_sse_active = 0
_lock = asyncio.Lock()


async def observe_request(method: str, route: str, status: int, duration: float) -> None:
    async with _lock:
        key = (method, route)
        _requests[(method, route, status)] += 1
        _duration_count[key] += 1
        _duration_sum[key] += duration
        for bucket in BUCKETS:
            if duration <= bucket:
                _duration_buckets[(method, route, bucket)] += 1


async def sse_opened() -> None:
    global _sse_active
    async with _lock:
        _sse_active += 1


async def sse_closed() -> None:
    global _sse_active
    async with _lock:
        _sse_active = max(0, _sse_active - 1)


async def background_error(task: str) -> None:
    async with _lock:
        _background_errors[task] += 1


def _label(value: object) -> str:
    return str(value).replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")


async def render() -> str:
    async with _lock:
        lines = [
            "# HELP common_plan_http_requests_total Число HTTP-запросов.",
            "# TYPE common_plan_http_requests_total counter",
        ]
        for (method, route, status), count in sorted(_requests.items()):
            lines.append(f'common_plan_http_requests_total{{method="{_label(method)}",route="{_label(route)}",status="{status}"}} {count}')
        lines.extend([
            "# HELP common_plan_http_request_duration_seconds Длительность HTTP-запросов.",
            "# TYPE common_plan_http_request_duration_seconds histogram",
        ])
        for method, route in sorted(_duration_count):
            for bucket in BUCKETS:
                count = _duration_buckets[(method, route, bucket)]
                lines.append(f'common_plan_http_request_duration_seconds_bucket{{method="{_label(method)}",route="{_label(route)}",le="{bucket}"}} {count}')
            count = _duration_count[(method, route)]
            lines.append(f'common_plan_http_request_duration_seconds_bucket{{method="{_label(method)}",route="{_label(route)}",le="+Inf"}} {count}')
            lines.append(f'common_plan_http_request_duration_seconds_sum{{method="{_label(method)}",route="{_label(route)}"}} {_duration_sum[(method, route)]:.9f}')
            lines.append(f'common_plan_http_request_duration_seconds_count{{method="{_label(method)}",route="{_label(route)}"}} {count}')
        lines.extend([
            "# HELP common_plan_sse_active Активные SSE-потоки на экземпляре.",
            "# TYPE common_plan_sse_active gauge",
            f"common_plan_sse_active {_sse_active}",
            "# HELP common_plan_background_errors_total Ошибки фоновых задач.",
            "# TYPE common_plan_background_errors_total counter",
        ])
        for task, count in sorted(_background_errors.items()):
            lines.append(f'common_plan_background_errors_total{{task="{_label(task)}"}} {count}')
        return "\n".join(lines) + "\n"
