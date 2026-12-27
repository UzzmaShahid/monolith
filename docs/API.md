# API

All addresses start with `/api`. Send and receive JSON. Log in first: the login is kept in a protected cookie.
For Postman, add the header `x-client: api` when logging in and you also get a `token` to use as `Authorization: Bearer <token>`.
Import `docs/monolith.postman_collection.json` to try everything.

Errors always look like `{ "error": { "code": "PLAN_LIMIT", "message": "..." } }`.

| Status | Meaning |
|---|---|
| 400 | Something in the form is wrong |
| 401 | Log in first |
| 402 | The plan has ended, is full, or the payment was declined |
| 403 | Your role cannot do this |
| 404 | It does not exist, or it belongs to another company |
| 409 | Someone moved it on already, or it goes over budget |
| 429 | Too many tries |

| Method | Address | Who |
|---|---|---|
| POST | `/api/auth/signup` | Everyone |
| POST | `/api/auth/login` | Everyone |
| POST | `/api/auth/demo` | Everyone |
| POST | `/api/auth/logout` | Everyone |
| GET | `/api/auth/options` | Everyone |
| POST | `/api/auth/forgot` | Everyone |
| POST | `/api/auth/reset` | Everyone |
| GET | `/api/invites/:token` | Everyone |
| POST | `/api/invites/:token` | Everyone |
| GET | `/api/me` | Anyone logged in |
| PATCH | `/api/me` | Anyone logged in |
| POST | `/api/me/password` | Anyone logged in |
| GET | `/api/me/socket` | Anyone logged in |
| GET | `/api/me/notes` | Anyone logged in |
| POST | `/api/me/notes/read` | Anyone logged in |
| GET | `/api/admin` | Platform admin |
| PATCH | `/api/admin/companies/:id` | Platform admin |
| POST | `/api/admin/companies/:id/retry` | Platform admin |
| GET | `/api/billing` | Owner |
| POST | `/api/billing/plan` | Owner |
| POST | `/api/billing/cancel` | Owner |
| GET | `/api/today` | Any company member |
| GET | `/api/team` | Owner, manager |
| POST | `/api/invites` | Owner, manager |
| DELETE | `/api/invites/:id` | Owner |
| PATCH | `/api/team/:id` | Owner |
| PATCH | `/api/company` | Owner |
| GET | `/api/suppliers` | Owner, manager |
| POST | `/api/suppliers` | Owner, manager |
| PATCH | `/api/suppliers/:id` | Owner, manager |
| GET | `/api/history` | Owner |
| GET | `/api/history/verify` | Owner |
| GET | `/api/projects` | Any company member |
| POST | `/api/projects` | Owner |
| GET | `/api/projects/:id` | Any company member |
| PATCH | `/api/projects/:id` | Owner |
| PATCH | `/api/projects/:id/stages/:stageid` | Owner, manager, engineer |
| POST | `/api/projects/:id/tasks` | Owner, manager |
| POST | `/api/projects/:id/logs` | Owner, manager, engineer |
| POST | `/api/projects/:id/expenses` | Owner, manager |
| POST | `/api/expenses/:id/:step` | Owner |
| PUT | `/api/projects/:id/contracts` | Owner |
| POST | `/api/projects/:id/stages` | Owner |
| DELETE | `/api/projects/:id/stages/:stageid` | Owner |
| POST | `/api/projects/:id/documents` | Owner, manager |
| PATCH | `/api/projects/:id/documents/:docid` | Owner, manager |
| DELETE | `/api/projects/:id/documents/:docid` | Owner, manager |
| POST | `/api/projects/:id/updates` | Owner, manager |
| GET | `/api/projects/:id/report.csv` | Owner, manager |
| PATCH | `/api/tasks/:id` | Owner, manager, engineer |
| DELETE | `/api/tasks/:id` | Owner, manager |
| POST | `/api/logs/:id/resolve` | Owner, manager |
| GET | `/api/orders` | Owner, manager, engineer |
| POST | `/api/orders` | Owner, manager, engineer |
| GET | `/api/orders/:id` | Owner, manager, engineer |
| PATCH | `/api/orders/:id` | Owner, manager, engineer |
| POST | `/api/orders/:id/cancel` | Owner, manager, engineer |
| POST | `/api/orders/:id/fix-count` | Owner, manager, engineer |
| POST | `/api/orders/:id/check` | Owner, manager |
| POST | `/api/orders/:id/approve` | Owner |
| POST | `/api/orders/:id/reject` | Owner, manager |
| POST | `/api/orders/:id/count` | Owner, manager, engineer |
| POST | `/api/orders/:id/bill` | Owner, manager |
| POST | `/api/orders/:id/pay` | Owner |
| POST | `/api/orders/:id/chase` | Owner, manager |
| POST | `/api/orders/:id/extra` | Owner |
| POST | `/api/orders/:id/price` | Owner |
| POST | `/api/orders/:id/close` | Owner |
| GET | `/api/claims` | Owner, manager, subcontractor |
| POST | `/api/claims` | Subcontractor |
| POST | `/api/claims/:id/:step` | Owner, manager |
| POST | `/api/files` | Any company member |
| GET | `/api/files/:id` | Any company member |
