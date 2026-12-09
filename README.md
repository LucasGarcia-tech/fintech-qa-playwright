# Fintech QA with Playwright

[![Tests](https://github.com/LucasGarcia-tech/fintech-qa-playwright/actions/workflows/tests.yml/badge.svg)](https://github.com/LucasGarcia-tech/fintech-qa-playwright/actions/workflows/tests.yml)
![Playwright](https://img.shields.io/badge/Playwright-1.65-2EAD33?logo=playwright&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![k6](https://img.shields.io/badge/k6-load%20test-7D64FF?logo=k6&logoColor=white)

Test automation project focused on **checkout and payments**: end-to-end UI tests, API tests for a payments service and a load test, all running in CI on every push.

📊 **Latest test report:** https://lucasgarcia-tech.github.io/fintech-qa-playwright/

🇧🇷 *Projeto de automação de testes com foco em checkout e pagamentos: testes de UI ponta a ponta, testes de API de um serviço de pagamentos e teste de carga, rodando no GitHub Actions a cada push.*

---

## What is tested

| Layer | System under test | Tests | Highlights |
| --- | --- | --- | --- |
| **UI (E2E)** | [Sauce Demo](https://www.saucedemo.com) store | 15 | Login rules, full checkout, order math (subtotal, 8% tax, total), required fields, sorting |
| **API** | Payments API (`api/server.mjs`) | 45 | Amount validation in cents, idempotency, partial refunds, card declines, FX with banker's rounding, auth |
| **Performance** | Payments API | k6 | Ramp to 20 VUs, thresholds on p95/p99 latency, error rate and business checks |

### Payment rules covered by the API suite

- **Money in minor units:** amounts must be positive integers in cents; decimals, strings, `null`, zero and values above the limit are rejected (`422`). Boundaries (1 cent and the maximum) are accepted.
- **Idempotency:** a retry with the same `Idempotency-Key` returns the original payment and never charges twice, even with 5 concurrent retries; the same key with a different body returns `409`; a missing key returns `400`.
- **Refunds:** partial refunds accumulate, the status moves `succeeded → partially_refunded → refunded`, and a refund can never exceed the remaining balance (the balance is checked again after a rejected refund).
- **Card outcomes:** declined and insufficient funds return `402` with a failed payment that cannot be refunded.
- **Currency conversion:** results stay in integer cents and use **banker's rounding** (half to even). Exact tie cases (`x.5` cents) are tested on purpose, because that is where half-up and half-even differ.
- **Security:** requests without a valid API key return `401`.

### Checkout rules covered by the UI suite

- Valid, locked-out and invalid logins (data-driven), and protected pages redirect to login.
- Full purchase: add to cart → cart → customer data → overview → confirmation.
- **Order math:** prices on the overview match the product list, subtotal = sum of items, tax = 8% rounded to the cent, total = subtotal + tax. All math is done in integer cents.
- Required fields on checkout (first name, last name, postal code) and cart updates when an item is removed.

---

## Test design decisions

- **Page Object Model + custom fixtures** (`pages/`, `tests/support/fixtures.ts`): specs read like business rules and contain no selectors.
- **Stable selectors:** `data-test` attributes via `getByTestId`, plus accessible roles for buttons.
- **Independent oracle:** expected values (tax, FX conversion, rounding) are computed in the tests (`tests/support/money.ts`), never imported from the system under test. The rounding helper has its own tests.
- **Tests that catch real bugs:** the API suite was checked by breaking the API on purpose (half-up instead of half-even rounding, allowing refunds above the balance) and confirming that the tests fail.
- **Mock payments API:** a small dependency-free Node server, started automatically by Playwright (`webServer`). It mirrors common rules of real payment providers and keeps the suite fast and deterministic.
- **CI:** type check, API + UI tests, HTML report published to GitHub Pages, JUnit results in the PR checks, k6 thresholds that fail the build, weekly scheduled run to detect changes in the demo site.

---

## Project structure

```
api/server.mjs              Payments API used as the system under test
pages/                      Page objects (login, inventory, cart, checkout)
tests/api/                  Payments, refunds and FX quote specs
tests/ui/                   Authentication and checkout specs
tests/support/              Fixtures, API client, money helpers, test users
k6/payments-load.js         Load test with thresholds
.github/workflows/tests.yml CI pipeline
```

## Running locally

Requirements: Node.js 20+.

```bash
npm ci
npx playwright install chromium

npm test              # all tests (the API starts automatically)
npm run test:api      # API suite only
npm run test:ui       # UI suite only
npm run test:smoke    # tests tagged @smoke
npm run report        # open the HTML report
```

Load test (requires [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/)):

```bash
npm run api:start           # terminal 1
k6 run k6/payments-load.js  # terminal 2
```

---

**Author:** Lucas Garcia · QA Engineer · [LinkedIn](https://www.linkedin.com/in/lucas-garcia-tech/)
