# Как проект закрывает критерии второго спринта

Документ — карта доказательств для жюри. Баллы не проставлены: итог зависит не только от реализации, но и от
демонстрации, подтверждения проблемы и договорённостей о пилоте. Там, где в репозитории нет данных команды,
оставлены явные поля для заполнения.

| Критерий | Максимум | Что показывать |
|---|---:|---|
| Данные, безопасность и комплаенс | 18 | Шифрование полей, cookie-сессию и CSRF, лимиты, аудит, права субъекта |
| Техническая реализация, автоматизация и масштабирование | 22 | Денежную модель, фоновые задачи, две реплики, CI/CD, метрики и нагрузочный прогон |
| Ценность | 22 | Сквозной семейный сценарий от общего счёта и деления трат до платежей и аналитики |
| Зрелость и прогресс | 16 | Изменения второго спринта по PR и работающий локальный демо-контур |
| Подтверждённость проблемы | 12 | Только реальные интервью, наблюдения и продуктовые метрики команды |
| Реалистичность пилота | 10 | Готовые границы интеграции, production-профиль и согласованный план пилота |

## 1. Данные, безопасность и комплаенс — до 18 баллов

### Шифрование и управление ключами

- `loginId` и платёжные реквизиты шифруются AES-256-GCM до записи в PostgreSQL. Формат значения —
  `v1:<nonce>:<ciphertext>`, nonce генерируется для каждой записи, а associated data фиксирует версию
  протокола. Реализация: [`backend/app/encryption.py`](../backend/app/encryption.py), подключение типов:
  [`backend/app/models.py`](../backend/app/models.py).
- Активный `DATA_ENCRYPTION_KEY` используется для записи, `DATA_ENCRYPTION_OLD_KEYS` — только для чтения при
  ротации. Ключи проверяются при старте, а не при первом обращении к данным. Реализация:
  [`backend/app/encryption.py`](../backend/app/encryption.py),
  [`backend/app/config.py`](../backend/app/config.py); тесты:
  [`backend/tests/unit/test_encryption.py`](../backend/tests/unit/test_encryption.py).
- В production отсутствие ключа блокирует запуск. Для банковского контура предусмотрена замена единственной
  границы `FieldCipher` на KMS/HSM; KMS/HSM в текущей сборке не реализован. Граница и отказ при старте:
  [`backend/app/encryption.py`](../backend/app/encryption.py),
  [`backend/app/config.py`](../backend/app/config.py).

### Сессии, CSRF и ограничения запросов

- Браузерная сессия хранится в cookie `cp_session` с `HttpOnly`, `SameSite=Strict`, `Path=/api` и `Secure` в
  production; сервер хранит SHA-256 токена. Параметры cookie:
  [`backend/app/session_cookie.py`](../backend/app/session_cookie.py), модель сессии:
  [`backend/app/models.py`](../backend/app/models.py).
- Изменяющий запрос по cookie требует `X-Requested-With: common-plan`; переданный `Origin` должен совпасть с
  текущим хостом или allowlist CORS. Bearer оставлен для внешних клиентов и имеет приоритет над cookie.
  Проверка: [`backend/app/deps.py`](../backend/app/deps.py); отправка заголовка браузером:
  [`frontend/src/api/client.ts`](../frontend/src/api/client.ts); проверки:
  [`backend/tests/e2e/test_security.py`](../backend/tests/e2e/test_security.py).
- Создание семьи и вход ограничиваются по IP распределённым Redis rate limit; чтения и записи — по участнику.
  Вход при недоступном Redis закрывается, а неизвестный и неверный `loginId` дают одинаковый ответ с
  выравниванием времени. Реализация: [`backend/app/ratelimit.py`](../backend/app/ratelimit.py),
  [`backend/app/services/auth.py`](../backend/app/services/auth.py); тесты:
  [`backend/tests/unit/test_ratelimit.py`](../backend/tests/unit/test_ratelimit.py),
  [`backend/tests/e2e/test_security.py`](../backend/tests/e2e/test_security.py).
- nginx ставит внешний предел 50 запросов/с на IP, ограничивает соединения и размеры тел, отдельно защищает
  SSE и `/api/metrics`. Конфигурация: [`frontend/Dockerfile`](../frontend/Dockerfile).

### Production-профиль и аудит

- При `APP_ENV=production` сервис не стартует без ключа шифрования, с демонстрационными паролями БД/Redis,
  с `SESSION_COOKIE_SECURE=false`, с внешним HTTP-origin или слишком коротким токеном метрик. Проверки:
  [`backend/app/config.py`](../backend/app/config.py); unit-тесты:
  [`backend/tests/unit/test_config.py`](../backend/tests/unit/test_config.py).
- Бизнес-действия пишутся в `audit_events` в той же транзакции, что и операция. Запись содержит действие,
  сущность, короткое описание и request-id, но не тело, токен, `loginId` или реквизиты. Реализация:
  [`backend/app/audit.py`](../backend/app/audit.py), модель и миграция:
  [`backend/app/models.py`](../backend/app/models.py),
  [`backend/migrations/versions/20261129_0013_compliance.py`](../backend/migrations/versions/20261129_0013_compliance.py).
- Активный участник читает журнал своей семьи через `GET /api/family/audit`; курсор и изоляция проверены e2e.
  Маршрут: [`backend/app/api/family.py`](../backend/app/api/family.py); тесты:
  [`backend/tests/e2e/test_compliance.py`](../backend/tests/e2e/test_compliance.py).

### 152-ФЗ и права субъекта

- До создания семьи или заявки требуется `pdConsent: true`; сохраняются время и версия согласия. Контракт и
  сервис: [`backend/app/schemas.py`](../backend/app/schemas.py),
  [`backend/app/services/families.py`](../backend/app/services/families.py); миграция:
  [`backend/migrations/versions/20261129_0013_compliance.py`](../backend/migrations/versions/20261129_0013_compliance.py).
- Публичная страница `/privacy` получает сведения об операторе из `/api/legal`. Реализация:
  [`frontend/src/pages/PrivacyPage.tsx`](../frontend/src/pages/PrivacyPage.tsx),
  [`backend/app/api/system.py`](../backend/app/api/system.py).
- `GET /api/me/export` формирует машиночитаемую выгрузку данных субъекта; `DELETE /api/me` отзывает сессии,
  удаляет идентификаторы и импорты и обезличивает семейные финансовые записи. Владелец до удаления передаёт
  владение, если в семье остаются участники. Реализация: [`backend/app/api/me.py`](../backend/app/api/me.py),
  [`backend/app/services/me.py`](../backend/app/services/me.py); проверки:
  [`backend/tests/e2e/test_compliance.py`](../backend/tests/e2e/test_compliance.py).
- Состав данных, сроки хранения, предварительная модель угроз, группы мер ФСТЭК и организационные границы
  собраны отдельно. Документ: [`docs/PDN.md`](PDN.md).

### Права участников семьи

- Любой активный участник ведёт бюджет, расходы, платежи и семейные категории; только владелец подтверждает,
  отклоняет и исключает участников и передаёт владение. Ожидающий участник не получает бюджет. Зависимости и
  сервис: [`backend/app/deps.py`](../backend/app/deps.py),
  [`backend/app/services/families.py`](../backend/app/services/families.py); проверки:
  [`backend/tests/e2e/test_family.py`](../backend/tests/e2e/test_family.py).
- Автопополнение видит семья, но меняет только автор; импорт личной карты и скрытые строки видит только автор.
  Реализация: [`backend/app/services/autotopup.py`](../backend/app/services/autotopup.py),
  [`backend/app/services/imports.py`](../backend/app/services/imports.py); проверки:
  [`backend/tests/e2e/test_autotopup.py`](../backend/tests/e2e/test_autotopup.py),
  [`backend/tests/e2e/test_imports.py`](../backend/tests/e2e/test_imports.py).

### Что найдено и закрыто аудитом безопасности

- Установленный SSE-поток теперь периодически перепроверяет сессию и статус: logout, исключение и TTL закрывают
  уже открытое соединение. Реализация: [`backend/app/api/system.py`](../backend/app/api/system.py); регрессия:
  [`backend/tests/e2e/test_realtime.py`](../backend/tests/e2e/test_realtime.py).
- Лимит тела применяется к chunked/HTTP/2-запросам без `Content-Length`, а ранний `413` получает request-id и
  защитные заголовки. Реализация: [`backend/app/middleware.py`](../backend/app/middleware.py); проверки:
  [`backend/tests/e2e/test_hardening.py`](../backend/tests/e2e/test_hardening.py).
- Защищены сценарии перечисления `loginId`, ошибочных OIDC discovery/token-ответов и неполной OIDC-конфигурации.
  Реализация: [`backend/app/services/auth.py`](../backend/app/services/auth.py),
  [`backend/app/oidc.py`](../backend/app/oidc.py),
  [`backend/app/config.py`](../backend/app/config.py); проверки:
  [`backend/tests/unit/test_auth_service.py`](../backend/tests/unit/test_auth_service.py),
  [`backend/tests/unit/test_oidc_tokens.py`](../backend/tests/unit/test_oidc_tokens.py),
  [`backend/tests/unit/test_config.py`](../backend/tests/unit/test_config.py).
- Остаточные риски не скрыты: программный ключ вместо KMS/HSM, отсутствие MFA и реального платёжного шлюза,
  необходимость внешних SCA/DAST и теста в целевом контуре. Реестр: [`docs/SECURITY.md`](SECURITY.md).

## 2. Техническая реализация, автоматизация и масштабирование — до 22 баллов

### Архитектура и денежная модель

- Слои разделены на FastAPI routes, транзакционные services и чистые domain-расчёты; PostgreSQL хранит данные,
  Redis — распределённые лимиты, OIDC-state и pub/sub. Точка сборки:
  [`backend/app/main.py`](../backend/app/main.py), зависимости инфраструктуры:
  [`backend/app/infra.py`](../backend/app/infra.py), описание: [`docs/ARCHITECTURE.md`](ARCHITECTURE.md).
- Клиент собран на React 19, TypeScript и Vite с компонентами Admiral DS; production-образ собирает статику и
  раздаёт её через nginx. Зависимости и команды: [`frontend/package.json`](../frontend/package.json), сборка и
  прокси: [`frontend/Dockerfile`](../frontend/Dockerfile).
- Деньги внутри backend хранятся целыми копейками в `BIGINT`; конвертация в рубли происходит на границе схем.
  Модели и преобразования: [`backend/app/models.py`](../backend/app/models.py),
  [`backend/app/schemas.py`](../backend/app/schemas.py); расчёт долей:
  [`backend/app/services/account.py`](../backend/app/services/account.py).
- Alembic — источник схемы; параллельные старты реплик сериализуют миграции PostgreSQL advisory lock.
  Конфигурация: [`backend/migrations/env.py`](../backend/migrations/env.py); изменения второго спринта:
  [`backend/migrations/versions/20261129_0013_compliance.py`](../backend/migrations/versions/20261129_0013_compliance.py),
  [`backend/migrations/versions/20261129_0014_payment_methods_and_import_suggestions.py`](../backend/migrations/versions/20261129_0014_payment_methods_and_import_suggestions.py),
  [`backend/migrations/versions/20261129_0015_family_categories.py`](../backend/migrations/versions/20261129_0015_family_categories.py),
  [`backend/migrations/versions/20261129_0016_autotopup_split_notifications.py`](../backend/migrations/versions/20261129_0016_autotopup_split_notifications.py).

### Фоновые задачи и несколько реплик

- Повторяющиеся платежи защищены уникальностью серии; автоплатежи выбираются через
  `FOR UPDATE SKIP LOCKED`, поэтому две реплики не оплачивают одну строку одновременно. Реализация:
  [`backend/app/services/recurring.py`](../backend/app/services/recurring.py),
  [`backend/app/services/finance.py`](../backend/app/services/finance.py).
- Автопополнения также используют `FOR UPDATE SKIP LOCKED`; уникальная пара «правило + дата» и
  `ON CONFLICT DO NOTHING` делают запуск идемпотентным. Реализация:
  [`backend/app/services/autotopup.py`](../backend/app/services/autotopup.py), ограничение БД:
  [`backend/migrations/versions/20261129_0016_autotopup_split_notifications.py`](../backend/migrations/versions/20261129_0016_autotopup_split_notifications.py).
- Очистка, продление серий, напоминания, автоплатежи, автопополнения и отправка outbox запускаются единым
  maintenance-контуром; ошибки фоновых задач попадают в метрики. Реализация:
  [`backend/app/maintenance.py`](../backend/app/maintenance.py),
  [`backend/app/metrics.py`](../backend/app/metrics.py).
- Число backend-копий задаёт `BACKEND_REPLICAS`; e2e-профиль и CI поднимают две реплики. Конфигурация:
  [`docker-compose.yml`](../docker-compose.yml),
  [`docker-compose.e2e.yml`](../docker-compose.e2e.yml),
  [`backend/docker-compose.yml`](../backend/docker-compose.yml).

### Наблюдаемость и поставка

- `/api/metrics` выдаёт Prometheus-счётчики запросов по route/status, histogram длительности, активные SSE и
  ошибки фоновых задач. Нужен Bearer `METRICS_TOKEN`; без токена маршрут отвечает `404`. Реализация:
  [`backend/app/metrics.py`](../backend/app/metrics.py),
  [`backend/app/api/system.py`](../backend/app/api/system.py), проксирование:
  [`frontend/Dockerfile`](../frontend/Dockerfile).
- CI выполняет `pip-audit`, backend unit+e2e, `alembic upgrade/check`, `npm audit`, lint, TypeScript/Vite build,
  сборку образов и e2e через nginx и две реплики; после зелёных проверок push в `dev/main` вызывает Dokploy.
  Pipeline: [`.github/workflows/ci.yml`](../.github/workflows/ci.yml).
- Автотесты бэкенда: 254 теста (unit + e2e, с параметризацией), все проходят локально и в CI на каждом PR. Источники:
  [`backend/tests/conftest.py`](../backend/tests/conftest.py),
  [`backend/tests/unit`](../backend/tests/unit), [`backend/tests/e2e`](../backend/tests/e2e).

### Нагрузка

- Нагрузочный smoke-тест создаёт отдельные семьи, смешивает чтение сводки, аналитики и календаря с созданием
  расходов и оплатой, считает RPS, p50/p95/p99 и ошибки. Сценарий:
  [`backend/tests/load/load_test.py`](../backend/tests/load/load_test.py).
- Переданные результаты серверного прогона: 1 реплика — **50 RPS, p50 139 мс**; 2 реплики —
  **62 RPS, p50 107 мс**. Это результат конкретного прогона, а не SLA; для воспроизводимости команде нужно
  сохранить дату, параметры CLI, конфигурацию сервера и полный stdout: **[заполнить командой]**. Сценарий
  воспроизведения: [`backend/tests/load/load_test.py`](../backend/tests/load/load_test.py).
- В обычном frontend-образе nginx ограничивает API значением **50 запросов/с на IP** с burst 200; пороги
  параметризованы для e2e и нагрузочного стенда. Конфигурация:
  [`frontend/Dockerfile`](../frontend/Dockerfile),
  [`frontend/docker-compose.yml`](../frontend/docker-compose.yml),
  [`docker-compose.e2e.yml`](../docker-compose.e2e.yml).

### Готовность к банковской интеграции

- Импорт выписки изолирован интерфейсом `CardStatementProvider`: банковский адаптер должен вернуть CSV уже
  существующему валидатору и импортёру. Интерфейс: [`backend/app/bank.py`](../backend/app/bank.py), применение:
  [`backend/app/services/imports.py`](../backend/app/services/imports.py).
- ВТБ ID/OIDC поддерживает discovery, authorization code, PKCE, JWKS и проверку ID token; реальные issuer,
  client credentials и точный allowlist callback приходят из окружения. Реализация:
  [`backend/app/oidc.py`](../backend/app/oidc.py),
  [`backend/app/services/auth.py`](../backend/app/services/auth.py).
- Оплата отделена интерфейсом `PaymentGateway`, где `operation_id` стабилен и равен `payment.id`. Реальный
  банковский транспорт, подпись, outbox и сверка ещё не реализованы; неизвестный backend останавливает запуск.
  Граница: [`backend/app/bank.py`](../backend/app/bank.py), проверка конфигурации:
  [`backend/app/config.py`](../backend/app/config.py).
- Прикладной HTTP-контракт для frontend и внешних клиентов описывает авторизацию, идемпотентность, формы ошибок
  и все маршруты; неизвестные поля и подписи банковского API в него намеренно не выдуманы. Контракт:
  [`docs/API.md`](API.md), банковские границы: [`docs/ARCHITECTURE.md`](ARCHITECTURE.md#границы-банковской-интеграции).

## 3. Ценность — до 22 баллов

Продукт собирает семейный денежный цикл в одном интерфейсе:

- общий счёт показывает взносы, резерв обязательных платежей, доступный остаток, долг и переплату каждого;
  расчёт: [`backend/app/services/account.py`](../backend/app/services/account.py), интерфейс:
  [`frontend/src/components/account/FamilyAccountCard.tsx`](../frontend/src/components/account/FamilyAccountCard.tsx);
- расход можно оставить общим или разделить поровну/по долям между выбранными участниками; денежный остаток
  копеек распределяется детерминированно; backend:
  [`backend/app/services/finance.py`](../backend/app/services/finance.py), форма:
  [`frontend/src/components/ui/SplitField.tsx`](../frontend/src/components/ui/SplitField.tsx);
- платежи поддерживают `autopay`, `online` и `transfer`, фиксированную сумму или счёт, повторение, реквизиты и
  оплату с общего счёта; backend: [`backend/app/services/finance.py`](../backend/app/services/finance.py),
  интерфейс: [`frontend/src/components/payments/PaymentFormModal.tsx`](../frontend/src/components/payments/PaymentFormModal.tsx);
- цели-копилки учитывают семейные взносы и показывают прогресс; backend:
  [`backend/app/services/goals.py`](../backend/app/services/goals.py), интерфейс:
  [`frontend/src/components/goals/GoalsCard.tsx`](../frontend/src/components/goals/GoalsCard.tsx);
- еженедельные и ежемесячные автопополнения уменьшают ручную рутину; backend:
  [`backend/app/services/autotopup.py`](../backend/app/services/autotopup.py), настройки:
  [`frontend/src/components/family/ProfileSettings.tsx`](../frontend/src/components/family/ProfileSettings.tsx);
- участник с долей получает `split_expense` с суммой своей части и может отключить такие уведомления;
  backend: [`backend/app/services/notifications.py`](../backend/app/services/notifications.py), интерфейс:
  [`frontend/src/components/layout/NotificationsModal.tsx`](../frontend/src/components/layout/NotificationsModal.tsx);
- семейные категории проходят через бюджет, покупки, платежи, аналитику и импорт; backend:
  [`backend/app/services/categories.py`](../backend/app/services/categories.py), интерфейс:
  [`frontend/src/components/ui/CategoryPicker.tsx`](../frontend/src/components/ui/CategoryPicker.tsx);
- аналитика переключается между годом, месяцем и неделей, столбцами и круговой диаграммой; интерфейс:
  [`frontend/src/pages/AnalyticsPage.tsx`](../frontend/src/pages/AnalyticsPage.tsx), визуализации:
  [`frontend/src/components/expenses/SpendingCharts.tsx`](../frontend/src/components/expenses/SpendingCharts.tsx);
- личные покупки с карты приходят подсказками: их можно добавить в бюджет, превратить в платёж или скрыть;
  backend: [`backend/app/services/imports.py`](../backend/app/services/imports.py), интерфейс:
  [`frontend/src/components/account/PersonalPurchases.tsx`](../frontend/src/components/account/PersonalPurchases.tsx);
- демо-режим проходит эти сценарии без backend и не отправляет семейные данные в API; локальный API:
  [`frontend/src/demo/localApi.ts`](../frontend/src/demo/localApi.ts), хранение:
  [`frontend/src/demo/storage.ts`](../frontend/src/demo/storage.ts).

Из кода видно покрытие сценария, но не доказан эффект для пользователей. До защиты добавить:

- **[заполнить командой]** исходную длительность семейной сверки и длительность после сценария в продукте;
- **[заполнить командой]** долю семей, которые завершили настройку общего плана и вернулись через 7/30 дней;
- **[заполнить командой]** число разделённых трат, оплаченных обязательных платежей и принятых подсказок импорта;
- **[заполнить командой]** формулу экономического эффекта для банка: активация, частота использования,
  удержание, остатки или транзакционная активность — только по согласованной методике.

## 4. Зрелость и прогресс — до 16 баллов

Локальный `git log --first-parent` показывает PR второго спринта №20–31. Ниже — проверяемый результат, а не
оценка размера работы.

| PR | Результат | Доказательство в репозитории |
|---|---|---|
| #20 `feat/call-backend-v2` | backend переведён на модель равноправных участников и общего счёта | [`backend/migrations/versions/20261128_0012_common_plan_v2.py`](../backend/migrations/versions/20261128_0012_common_plan_v2.py), [`backend/app/services/account.py`](../backend/app/services/account.py) |
| #21 `feat/front-v2` | frontend подключён к v2, добавлены карточные подсказки, новые формы, аналитика, календарь, уведомления и локальное демо | [`frontend/src/api/client.ts`](../frontend/src/api/client.ts), [`frontend/src/demo/localApi.ts`](../frontend/src/demo/localApi.ts), [`frontend/src/pages/AnalyticsPage.tsx`](../frontend/src/pages/AnalyticsPage.tsx) |
| #22 `feat/design` | выбранный дизайн перенесён в приложение | [`frontend/src/index.css`](../frontend/src/index.css), [`frontend/src/pages/OverviewPage.tsx`](../frontend/src/pages/OverviewPage.tsx) |
| #23 `feat/audit` | закрыты найденные аудитом ошибки безопасности и устойчивости | [`docs/SECURITY.md`](SECURITY.md), [`backend/tests/e2e/test_hardening.py`](../backend/tests/e2e/test_hardening.py) |
| #24 `feat/compliance` | согласие, экспорт/удаление, шифрование, аудит, метрики и нагрузочный тест | [`backend/migrations/versions/20261129_0013_compliance.py`](../backend/migrations/versions/20261129_0013_compliance.py), [`backend/tests/load/load_test.py`](../backend/tests/load/load_test.py) |
| #25 `feat/prod-compliance` | HttpOnly-cookie, CSRF и блокирующий production-профиль | [`backend/app/session_cookie.py`](../backend/app/session_cookie.py), [`backend/app/config.py`](../backend/app/config.py) |
| #26 `feat/tstyle` | обновлена банковская визуальная система экранов | [`frontend/src/index.css`](../frontend/src/index.css), [`frontend/src/components/layout/AppShell.tsx`](../frontend/src/components/layout/AppShell.tsx) |
| #27 `fix/payment-title` | длинные названия операций и платежей не обрезаются | [`frontend/src/index.css`](../frontend/src/index.css), [`frontend/src/components/payments/PaymentList.tsx`](../frontend/src/components/payments/PaymentList.tsx) |
| #28 `feat/s2-a` | переработан обзор, карточка счёта и детали цели | [`frontend/src/components/account/FamilyAccountCard.tsx`](../frontend/src/components/account/FamilyAccountCard.tsx), [`frontend/src/components/goals/GoalDetailsModal.tsx`](../frontend/src/components/goals/GoalDetailsModal.tsx) |
| #29 `feat/s2-b` | три способа оплаты, список оплаченных и скрытие подсказок импорта | [`backend/migrations/versions/20261129_0014_payment_methods_and_import_suggestions.py`](../backend/migrations/versions/20261129_0014_payment_methods_and_import_suggestions.py), [`frontend/src/components/payments/PaidPaymentsList.tsx`](../frontend/src/components/payments/PaidPaymentsList.tsx) |
| #30 `feat/s2-c` | семейные категории и срезы аналитики за год/месяц/неделю | [`backend/migrations/versions/20261129_0015_family_categories.py`](../backend/migrations/versions/20261129_0015_family_categories.py), [`frontend/src/components/expenses/SpendingCharts.tsx`](../frontend/src/components/expenses/SpendingCharts.tsx) |
| #31 `feat/s2-d` | автопополнения и уведомления о разделённых тратах | [`backend/migrations/versions/20261129_0016_autotopup_split_notifications.py`](../backend/migrations/versions/20261129_0016_autotopup_split_notifications.py), [`backend/tests/e2e/test_split_expense_notifications.py`](../backend/tests/e2e/test_split_expense_notifications.py) |

Дополнительные признаки зрелости: воспроизводимый Docker Compose, миграции с проверкой расхождения моделей,
автоматический CI/CD, отдельные unit/e2e/load тесты, readiness и эксплуатационный регламент. Источники:
[`docker-compose.yml`](../docker-compose.yml), [`.github/workflows/ci.yml`](../.github/workflows/ci.yml),
[`docs/DEVELOPMENT.md`](DEVELOPMENT.md), [`docs/OPERATIONS.md`](OPERATIONS.md).

Перед защитой добавить измеримый прогресс команды: **[заполнить командой: исходная точка спринта, число
закрытых пользовательских сценариев, результаты тестов/стенда и незакрытые обязательства]**.

## 5. Подтверждённость проблемы — до 12 баллов

Репозиторий подтверждает продуктовые гипотезы, но не подтверждает саму проблему. В продукте проверяются
гипотезы о непрозрачности общего остатка, ручной сверке долей, пропущенных обязательных платежах и переносе
покупок из банковской истории: [`backend/app/services/account.py`](../backend/app/services/account.py),
[`frontend/src/components/account/FamilyAccountCard.tsx`](../frontend/src/components/account/FamilyAccountCard.tsx),
[`frontend/src/components/account/PersonalPurchases.tsx`](../frontend/src/components/account/PersonalPurchases.tsx).

На защите нельзя заменять интервью наличием функции. Заполнить реальными материалами:

- **[заполнить командой: число интервью, даты, сегменты семей и критерии отбора]**;
- **[заполнить командой: 3–5 дословных наблюдений/цитат без персональных данных и ссылка на исходные заметки]**;
- **[заполнить командой: частота проблемы — сколько семей и как часто сверяют расходы, доли и платежи]**;
- **[заполнить командой: какие альтернативы используют сейчас и что в них не работает]**;
- **[заполнить командой: результаты usability-теста демо — задания, успешность, время, ошибки]**;
- **[заполнить командой: какие гипотезы опровергнуты и что команда изменила по результатам]**.

## 6. Реалистичность пилота — до 10 баллов

### Что уже готово

- Приложение разворачивается как frontend nginx + stateless backend + PostgreSQL + Redis; Dokploy-процедура,
  health/readiness, переменные, бэкапы и восстановление документированы. Конфигурация:
  [`backend/docker-compose.yml`](../backend/docker-compose.yml),
  [`frontend/docker-compose.yml`](../frontend/docker-compose.yml); регламент:
  [`docs/OPERATIONS.md`](OPERATIONS.md).
- Реальные банковские контракты не выдуманы: OIDC, платёж и выписка вынесены в узкие адаптеры, а сборка
  содержит только demo-реализации. Границы: [`backend/app/oidc.py`](../backend/app/oidc.py),
  [`backend/app/bank.py`](../backend/app/bank.py).
- Production-профиль блокирует часть опасных конфигураций, а список оставшихся контурных мер вынесен в
  чек-лист. Проверки: [`backend/app/config.py`](../backend/app/config.py); чек-лист:
  [`docs/PDN.md`](PDN.md).

### Что обязательно до реального пилота

- подключить ВТБ ID и согласовать callback/claims, заменить demo-выписку и demo-платёж реальными адаптерами;
  границы работ: [`backend/app/oidc.py`](../backend/app/oidc.py),
  [`backend/app/bank.py`](../backend/app/bank.py);
- вынести ключи в KMS/HSM, токенизировать карты, настроить TLS, WAF, SIEM, резервное копирование и мониторинг;
  остаточные меры: [`docs/PDN.md`](PDN.md), [`docs/SECURITY.md`](SECURITY.md);
- добавить transactional outbox/сверку банковских операций и подтверждение рискованных оплат;
  текущее ограничение: [`docs/ARCHITECTURE.md`](ARCHITECTURE.md#границы-банковской-интеграции);
- провести SCA/DAST/пентест и нагрузочный прогон в целевом контуре;
  текущие автоматические проверки: [`.github/workflows/ci.yml`](../.github/workflows/ci.yml),
  сценарий нагрузки: [`backend/tests/load/load_test.py`](../backend/tests/load/load_test.py).

Для полного балла нужны не предположения, а согласованный паспорт пилота:

- **[заполнить командой: банк/подразделение, владелец пилота и контакт]**;
- **[заполнить командой: сегмент и число семей, критерии включения/исключения]**;
- **[заполнить командой: даты, этапы интеграции, ответственные и зависимости]**;
- **[заполнить командой: KPI — активация, недельное/месячное удержание, завершение семейного сценария,
  ошибки платежей, p95, доступность]**;
- **[заполнить командой: критерии остановки, работа с инцидентами и поддержка пользователей]**;
- **[заполнить командой: решение оператора ПДн, контур размещения и результаты оценки соответствия]**.

## Короткий маршрут демонстрации

1. Открыть локальное демо и показать общий счёт, резерв и доли участников. Реализация:
   [`frontend/src/demo/seed.ts`](../frontend/src/demo/seed.ts),
   [`frontend/src/components/account/FamilyAccountCard.tsx`](../frontend/src/components/account/FamilyAccountCard.tsx).
2. Добавить разделённую трату и показать адресное `split_expense`. Реализация:
   [`frontend/src/components/expenses/ExpenseFormModal.tsx`](../frontend/src/components/expenses/ExpenseFormModal.tsx),
   [`frontend/src/components/layout/NotificationsModal.tsx`](../frontend/src/components/layout/NotificationsModal.tsx).
3. Создать платёж каждым из трёх способов и оплатить его с общего счёта. Реализация:
   [`frontend/src/components/payments/PaymentFormModal.tsx`](../frontend/src/components/payments/PaymentFormModal.tsx).
4. Открыть покупки по карте: добавить одну в бюджет, одну превратить в платёж, одну скрыть. Реализация:
   [`frontend/src/components/account/PersonalPurchases.tsx`](../frontend/src/components/account/PersonalPurchases.tsx).
5. Создать семейную категорию, показать год/месяц/неделю в аналитике и настроить автопополнение. Реализация:
   [`frontend/src/components/ui/CategoryPicker.tsx`](../frontend/src/components/ui/CategoryPicker.tsx),
   [`frontend/src/pages/AnalyticsPage.tsx`](../frontend/src/pages/AnalyticsPage.tsx),
   [`frontend/src/components/family/ProfileSettings.tsx`](../frontend/src/components/family/ProfileSettings.tsx).

