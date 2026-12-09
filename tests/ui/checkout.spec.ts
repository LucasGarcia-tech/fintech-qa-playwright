import { test, expect } from '../support/fixtures';
import { roundHalfUp, sum } from '../support/money';
import { USERS } from '../support/users';
import type { Customer } from '../../pages/checkout.page';

const TAX_RATE = 0.08;
const customer: Customer = { firstName: 'Lucas', lastName: 'Garcia', postalCode: '2001' };

const BACKPACK = 'Sauce Labs Backpack';
const BIKE_LIGHT = 'Sauce Labs Bike Light';
const FLEECE = 'Sauce Labs Fleece Jacket';

test.describe('Checkout', () => {
  test.beforeEach(async ({ loginPage }) => {
    await loginPage.goto();
    await loginPage.login(USERS.standard);
  });

  test('completes a purchase end to end @smoke', async ({ inventoryPage, cartPage, checkoutPage, page }) => {
    await inventoryPage.addToCart(BACKPACK);
    await expect(inventoryPage.cartBadge).toHaveText('1');

    await inventoryPage.openCart();
    expect(await cartPage.itemNames()).toEqual([BACKPACK]);

    await cartPage.startCheckout();
    await checkoutPage.fillCustomer(customer);
    await checkoutPage.finish();

    await expect(page).toHaveURL(/checkout-complete\.html/);
    await expect(checkoutPage.completeHeader).toHaveText('Thank you for your order!');
    await expect(inventoryPage.cartBadge).toHaveCount(0);
  });

  test('order summary math: subtotal, 8% tax and total match the cart', async ({ inventoryPage, cartPage, checkoutPage }) => {
    const products = [BACKPACK, BIKE_LIGHT, FLEECE];
    const listedPrices: number[] = [];
    for (const product of products) {
      listedPrices.push(await inventoryPage.priceOf(product));
      await inventoryPage.addToCart(product);
    }
    await expect(inventoryPage.cartBadge).toHaveText(String(products.length));

    await inventoryPage.openCart();
    await cartPage.startCheckout();
    await checkoutPage.fillCustomer(customer);

    const summary = await checkoutPage.summary();
    const expectedSubtotal = sum(listedPrices);
    const expectedTax = roundHalfUp(expectedSubtotal * TAX_RATE);

    // Prices in the summary must be the same ones shown on the product list.
    expect(summary.items.toSorted((a, b) => a - b)).toEqual(listedPrices.toSorted((a, b) => a - b));
    expect(summary.subtotal, 'subtotal = sum of item prices').toBe(expectedSubtotal);
    expect(summary.tax, 'tax = 8% of subtotal, rounded to the cent').toBe(expectedTax);
    expect(summary.total, 'total = subtotal + tax').toBe(summary.subtotal + summary.tax);
  });

  test('removing an item updates the cart before checkout', async ({ inventoryPage, cartPage }) => {
    await inventoryPage.addToCart(BACKPACK);
    await inventoryPage.addToCart(BIKE_LIGHT);
    await inventoryPage.removeFromCart(BACKPACK);

    await expect(inventoryPage.cartBadge).toHaveText('1');
    await inventoryPage.openCart();
    expect(await cartPage.itemNames()).toEqual([BIKE_LIGHT]);
  });

  const missingFields: { field: keyof Customer; message: string }[] = [
    { field: 'firstName', message: 'Error: First Name is required' },
    { field: 'lastName', message: 'Error: Last Name is required' },
    { field: 'postalCode', message: 'Error: Postal Code is required' },
  ];

  for (const { field, message } of missingFields) {
    test(`blocks checkout when ${field} is empty`, async ({ inventoryPage, cartPage, checkoutPage, page }) => {
      await inventoryPage.addToCart(BACKPACK);
      await inventoryPage.openCart();
      await cartPage.startCheckout();

      await checkoutPage.fillCustomer({ ...customer, [field]: '' });

      await expect(checkoutPage.error).toHaveText(message);
      await expect(page).toHaveURL(/checkout-step-one\.html/);
    });
  }
});

test.describe('Product sorting', () => {
  test.beforeEach(async ({ loginPage }) => {
    await loginPage.goto();
    await loginPage.login(USERS.standard);
  });

  test('price low to high is ascending', async ({ inventoryPage }) => {
    await inventoryPage.sortBy('lohi');
    const prices = await inventoryPage.allPrices();
    expect(prices).toEqual(prices.toSorted((a, b) => a - b));
  });

  test('price high to low is descending', async ({ inventoryPage }) => {
    await inventoryPage.sortBy('hilo');
    const prices = await inventoryPage.allPrices();
    expect(prices).toEqual(prices.toSorted((a, b) => b - a));
  });
});
