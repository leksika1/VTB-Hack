# API v2

Базовый путь — `/api`, JSON в UTF-8, поля в `camelCase`, деньги — рубли с не более чем двумя
знаками после запятой. Даты: `YYYY-MM-DD`, месяцы: `YYYY-MM`. Swagger доступен на `/api/docs`.

Авторизация внешних клиентов: `Authorization: Bearer <token>`; эта схема также объявлена как `BearerAuth`
в OpenAPI. Браузер использует `cp_session` (`HttpOnly`, `SameSite=Strict`, `Path=/api`, `Secure` в production).
Bearer имеет приоритет, если переданы оба способа. Все browser-запросы передают credentials и
`X-Requested-With: common-plan`. Для изменяющего запроса только по cookie отсутствие этого заголовка или
чужой `Origin` даёт `403 csrf_failed`; GET/HEAD не требуют CSRF-проверки.
Ошибки имеют форму
`{"error":{"code":"...","message":"...","field":null}}`.

`Idempotency-Key` (16–100 символов) поддерживают только операции, где повтор может создать деньги или
сущность: `POST /families`, `POST /invites/{code}/join`, `PUT /budgets/{month}`, `POST/PUT /expenses`,
`POST/PUT /payments`, `POST /payments/{id}/pay`, `POST /payments/{id}/invoice`,
`POST /payments/copy-previous-month`, `POST /account/contributions`, `POST /goals`,
`POST /goals/{id}/contributions`, `POST /imports/card`. Ключ ограничен участником (до входа — IP),
связан с отпечатком операции и тела; повтор с другим телом отвечает `409`.
Для анонимных `POST /families` и `POST /invites/{code}/join` повтор возвращает ту же семью/участника,
но выпускает новый session token: bearer-секрет намеренно не сохраняется открытым в idempotency record.
Для остальных перечисленных операций повтор возвращает сохранённое тело ответа.

## Участники и вход

- У всех подтверждённых участников `role: "member"`; `isOwner` отмечает владельца.
- `POST /families {familyName, userName, pdConsent: true, oidcLinkToken?}` создаёт семью, владельца и личный
  `loginId`. Без явного согласия отвечает `422`, поле `pdConsent`.
- `POST /auth/login {loginId}` выдаёт сессию. На запрос действует signup rate limit; неизвестный и
  неверный ID дают одинаковую ошибку и выравниваются по минимальному времени ответа.
- `POST /auth/logout` отзывает только предъявленную сессию; сессии на других устройствах сохраняются.
  Cookie удаляется. Удаление или исключение участника отзывает все его семейные сессии.
- `POST /auth/session/cookie` с Bearer переносит ту же сессию в cookie без создания новой; маршрут нужен
  для одноразового перехода клиентов, которые раньше сохраняли токен в `localStorage`.
- Вход ВТБ ID/OIDC использует одноразовые `state`, `nonce`, PKCE и точное сравнение `redirectUri`;
  подпись, `iss`, `aud`, `exp` и `nonce` проверяются до выдачи сессии.
- `GET /me` возвращает личный `loginId` только владельцу текущей сессии. Для прототипа ID хранится
  зашифрованным для повторного показа и дополнительно как SHA-256 для поиска; после выхода поле удаляется.
- `GET /invites/{code}`, `POST /invites/{code}/join` работают для кода и 16-символьной ссылки.
  Join требует `{userName, pdConsent: true, oidcLinkToken?}` и всегда создаёт участника со статусом `pending`
  без доступа к бюджету. Время и версия согласия сохраняются у участника.
- `POST /family/members/{id}/approve|reject`, `DELETE /family/members/{id}` и
  `POST /family/members/{id}/make-owner` доступны только владельцу.
  Все подтверждённые участники видят имя и время заявки. Владелец не может выйти, пока владение не передано.
  После отказа заявитель остаётся в изолированном режиме, может прочитать `member_rejected` и выйти;
  бюджет и состав семьи ему не выдаются.

Удалены и отвечают 404: детские приглашения, `/allowances`, `/purchase-requests` и связанные действия.

## Покупки

`POST/PUT /expenses` принимает `source: shared|personal`, `splitMode: none|equal|shares`,
`splitMembers` и `splitShares` (базисные пункты, сумма 10 000), `paidBy`. Для ручного создания
`source=personal` запрещён (422); личный источник создаёт только подтверждение импорта. Старые поля
`accountMode` и `splitPercentages` временно поддерживаются и помечены устаревшими.

`POST /imports/card {month?: "YYYY-MM"}` создаёт или возвращает открытый черновик покупок с
эмулированной личной карты ВТБ текущего участника. Набор из 8–13 операций детерминирован участником
и месяцем; уже подтверждённые операции не возвращаются как доступные и повторно не добавляются. Черновик и
его строки видит только автор. Маршрут принимает `Idempotency-Key` и использует общий лимит записей.
В банковском контуре источник выписки заменяется через интерфейс `CardStatementProvider`, а формат
результата остаётся тем же CSV, который проверяет серверный импорт.

`POST /imports/{id}/lines/{lineId}/dismiss` скрывает строку неподтверждённого импорта. Отпечаток скрытой
операции запоминается для этого участника, поэтому такая же покупка не предлагается в следующем импорте;
предложения, которые показали три раза в разные дни, скрываются автоматически. Ответ — обновлённый импорт
без скрытых строк.
Реализация: [`backend/app/api/money.py`](../backend/app/api/money.py),
[`backend/app/services/imports.py`](../backend/app/services/imports.py),
[`backend/app/schemas.py`](../backend/app/schemas.py).

## Категории

- `GET /categories` возвращает пять встроенных и семейные категории. Встроенные категории имеют
  `builtin: true`, семейные — ключ `custom:{id}`.
- `POST /categories {name}` создаёт семейную категорию; `PATCH /categories/{id} {name}` переименовывает,
  `DELETE /categories/{id}` удаляет. Управлять семейным справочником может любой активный участник;
  одинаковые названия без учёта регистра запрещены, лимит — 30 своих категорий.
- При удалении категории расходы, платежи, правила подсказок и планы бюджета переносятся в `other`, поэтому
  исторические записи не получают несуществующий ключ.

Реализация и ограничения: [`backend/app/api/categories.py`](../backend/app/api/categories.py),
[`backend/app/services/categories.py`](../backend/app/services/categories.py),
[`backend/migrations/versions/20261129_0015_family_categories.py`](../backend/migrations/versions/20261129_0015_family_categories.py).

## Обязательные платежи

`POST/PUT /payments` поддерживает:

- `amountMode: fixed|invoice`;
- `recurrence: once|weekly|monthly|quarterly|yearly|custom`, `interval`, `intervalUnit`,
  `endMode: never|date|count`, `endDate`, `occurrences`;
- деление `none|equal|shares`;
- `paymentMethod: autopay|online|transfer`. Устаревшее входное значение `manual` временно нормализуется
  в `online`, но в ответах не возвращается.

Для автоплатежа обязательны `autopayType`, `providerCategory`, `providerName`,
`providerIdentifier`; лимит задаётся `limitAmount`. Разрешённые комбинации возвращает
`GET /payments/autopay-catalog`. Для `online` и `transfer` поле `paymentDetails` содержит получателя, способ
`sbp_phone|card|bank_account|uin`, реквизиты и назначение. В списках карта маскируется, полный номер
возвращает только `GET /payments/{id}`.
Контракт и проверка значений: [`backend/app/schemas.py`](../backend/app/schemas.py),
[`backend/app/services/finance.py`](../backend/app/services/finance.py), миграция старого `manual`:
[`backend/migrations/versions/20261129_0014_payment_methods_and_import_suggestions.py`](../backend/migrations/versions/20261129_0014_payment_methods_and_import_suggestions.py).

- `POST /payments/{id}/pay` — оплатить с общего счёта; при нехватке 409 с суммой дефицита.
- `POST /payments/{id}/paid` — совместимый маршрут «записать оплату»/«вернуть».
- `POST /payments/{id}/invoice {amount}` — эмуляция выставленного счёта.
- Следующее вхождение серии создаётся идемпотентно. Фоновый автоплатёж использует блокировки строк,
  поэтому две реплики не создают двойного расхода.

В прототипе `/pay` вызывает demo-адаптер. Реальный `PaymentGateway` должен выполнить операцию
идемпотентно по `payment.id`; конкретные адреса, поля и подпись банковского API в проекте не предполагаются.

## Общий счёт и отчёты

- `POST /account/contributions` — пополнение.
- `GET /account/auto-topups` — расписания активных участников семьи. `POST /account/auto-topups` создаёт
  своё еженедельное или ежемесячное правило; `PATCH/DELETE /account/auto-topups/{id}` меняют или удаляют
  только правило текущего участника. Ежемесячный запуск задаётся числом 1–28 либо последним днём месяца;
  на участника можно создать не больше трёх правил.
- `GET /account/summary?month=YYYY-MM` — остаток, план, остаток после плана, взносы и по каждому
  участнику: доля, личная оплата, `due`, `overpaid`, проценты, статус и `topUpSuggestion`.
- `GET /analytics?month=YYYY-MM&months=6` — месячные ряды, категории, топ, взносы/доли и платежи.
- `GET /calendar?month=YYYY-MM` — расходы, платежи и фактический/плановый остаток по дням.
- `GET/PATCH /me/preferences` — `debtReminderThreshold` (по умолчанию 1 000 ₽),
  `defaultSplit: equal|none|ask`, `calendarEnabled`, `splitNotifications`. Тема остаётся на клиенте.

Уведомление о долге получает только сам участник, не чаще одного раза за месяц.
При создании или значимом изменении разделённой траты участники с ненулевой долей, кроме автора, получают
адресное уведомление `split_expense`; его можно отключить через `splitNotifications: false`.
Реализация: [`backend/app/api/autotopup.py`](../backend/app/api/autotopup.py),
[`backend/app/services/autotopup.py`](../backend/app/services/autotopup.py),
[`backend/app/services/notifications.py`](../backend/app/services/notifications.py),
[`backend/app/services/me.py`](../backend/app/services/me.py).

## Персональные данные и журнал

- Публичный `GET /legal` возвращает `operatorName`, `operatorContact`, `policyVersion` для страницы политики.
- `GET /me/export` — JSON-пакет текущего субъекта: профиль, название семьи, связанные с ним расходы, созданные
  платежи без реквизитов, взносы, уведомления, настройки, импорты и согласие. Использует write rate limit.
- `DELETE /me` — отзыв согласия и обезличивание. Отзывает все сессии, стирает идентификаторы и загруженные
  выписки, но сохраняет обезличенные финансовые записи семьи. Владелец получает `409`, пока не передаст владение.
- `GET /family/audit?limit=20&cursor=...` — журнал семьи для подтверждённого участника, новые события первыми.
  Ответ: `{items, nextCursor}`. Ожидающий подтверждения получает `403`.

## Метрики

`GET /api/metrics` (полный путь уже включает `/api`) отдаёт Prometheus text format: число запросов по
шаблону маршрута и статусу, histogram длительности, активные SSE и ошибки фоновых задач. Требуется
`Authorization: Bearer <METRICS_TOKEN>`; если токен не настроен, endpoint отвечает `404`.

## Совместимость

`GET /state`, бюджеты, цели, импорт, чеки, уведомления, OIDC, SSE `/events`, health/readiness и
старые месячные сводки сохранены. Серверных `POST /demo` и `POST /family/switch-user` больше нет:
кнопка «Открыть демо» запускает изолированную семью целиком в браузере. Пока она открыта, фронтенд не
обращается к API и `/events`; состояние хранится локально и удаляется при выходе из демо.

`GET /events` требует активного участника и принимает Bearer либо session cookie. Сервер периодически
перепроверяет сессию и статус: logout, исключение или истечение TTL закрывают уже открытый поток.

Даты и месяцы принимаются только в диапазоне 2000–2100. Названия нормализуются в NFC; управляющие,
двунаправляющие и невидимые Unicode-символы отклоняются. Ошибки валидации отвечают `422`, конфликт
идемпотентности/остатка — `409`, превышение тела — `413`, лимита — `429`, неготовность — `503`.
