import { test, expect } from '../support/fixtures';
import { roundHalfEven } from '../support/money';

// Reference rates against USD, kept here on purpose: the test is an
// independent oracle and must not import anything from the API code.
const USD_RATES = { USD: 1, EUR: 0.9217, BRL: 5.4321 } as const;
type Currency = keyof typeof USD_RATES;

const expectedConversion = (from: Currency, to: Currency, amount: number) =>
  roundHalfEven(amount * (USD_RATES[to] / USD_RATES[from]));

test.describe('FX quote API', () => {
  const pairs: [Currency, Currency, number][] = [
    ['EUR', 'BRL', 100_000],
    ['USD', 'BRL', 15_990],
    ['BRL', 'EUR', 54_321],
    ['EUR', 'USD', 1],
    ['USD', 'USD', 12_345],
  ];

  for (const [from, to, amount] of pairs) {
    test(`converts ${amount} ${from} cents to ${to} with banker's rounding`, async ({ payments }) => {
      const response = await payments.quote(from, to, amount);

      expect(response.status()).toBe(200);
      const quote = await response.json();
      expect(quote).toMatchObject({ from, to, amount, rounding: 'half_even' });
      expect(Number.isInteger(quote.converted_amount), 'converted amount stays in integer cents').toBe(true);
      expect(quote.converted_amount).toBe(expectedConversion(from, to, amount));
    });
  }

  // 5,000 USD cents * 5.4321 = 27,160.5 and 15,000 * 5.4321 = 81,481.5:
  // exact ties, where half-even and half-up give different results.
  const ties: [number, number][] = [
    [5_000, 27_160],
    [15_000, 81_482],
  ];
  for (const [amount, expected] of ties) {
    test(`tie ${amount} USD -> BRL rounds half to even (${expected})`, async ({ payments }) => {
      const quote = await (await payments.quote('USD', 'BRL', amount)).json();
      expect(quote.converted_amount).toBe(expected);
    });
  }

  test('same currency conversion is lossless', async ({ payments }) => {
    const quote = await (await payments.quote('BRL', 'BRL', 99_999)).json();
    expect(quote.converted_amount).toBe(99_999);
    expect(quote.rate).toBe(1);
  });

  test('round trip loses at most 1 cent per conversion', async ({ payments }) => {
    const amount = 123_457;
    const toBrl = await (await payments.quote('EUR', 'BRL', amount)).json();
    const back = await (await payments.quote('BRL', 'EUR', toBrl.converted_amount)).json();

    expect(Math.abs(back.converted_amount - amount)).toBeLessThanOrEqual(1);
  });

  const invalid = [
    { label: 'unsupported currency', query: ['EUR', 'JPY', 1000], code: 'unsupported_currency' },
    { label: 'zero amount', query: ['EUR', 'BRL', 0], code: 'invalid_amount' },
    { label: 'decimal amount', query: ['EUR', 'BRL', 10.5], code: 'invalid_amount' },
  ] as const;

  for (const { label, query, code } of invalid) {
    test(`rejects ${label}`, async ({ payments }) => {
      const [from, to, amount] = query;
      const response = await payments.quote(from, to, amount);
      expect(response.status()).toBe(422);
      expect((await response.json()).error.code).toBe(code);
    });
  }
});

test.describe("Banker's rounding oracle", () => {
  // Guards the test helper itself, so a broken oracle cannot hide API bugs.
  const cases: [number, number][] = [
    [0.5, 0], [1.5, 2], [2.5, 2], [3.5, 4], [2.4999, 2], [2.5001, 3], [-1.5, -2],
  ];
  for (const [input, expected] of cases) {
    test(`roundHalfEven(${input}) = ${expected}`, () => {
      expect(roundHalfEven(input)).toBe(expected);
    });
  }
});
