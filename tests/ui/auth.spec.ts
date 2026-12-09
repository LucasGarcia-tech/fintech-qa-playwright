import { test, expect } from '../support/fixtures';
import { USERS } from '../support/users';

test.describe('Authentication', () => {
  test.beforeEach(async ({ loginPage }) => {
    await loginPage.goto();
  });

  test('standard user logs in and lands on the product list @smoke', async ({ loginPage, inventoryPage, page }) => {
    await loginPage.login(USERS.standard);

    await expect(page).toHaveURL(/inventory\.html/);
    await expect(inventoryPage.title).toHaveText('Products');
    await expect(inventoryPage.items).toHaveCount(6);
  });

  test('locked out user is blocked with a clear message', async ({ loginPage, page }) => {
    await loginPage.login(USERS.lockedOut);

    await expect(loginPage.error).toHaveText('Epic sadface: Sorry, this user has been locked out.');
    await expect(page).not.toHaveURL(/inventory\.html/);
  });

  const invalidCredentials = [
    { case: 'wrong password', username: USERS.standard, password: 'wrong_password', message: 'Username and password do not match any user in this service' },
    { case: 'unknown user', username: 'ghost_user', password: 'secret_sauce', message: 'Username and password do not match any user in this service' },
    { case: 'empty username', username: '', password: 'secret_sauce', message: 'Username is required' },
    { case: 'empty password', username: USERS.standard, password: '', message: 'Password is required' },
  ];

  for (const { case: name, username, password, message } of invalidCredentials) {
    test(`rejects login with ${name}`, async ({ loginPage }) => {
      await loginPage.login(username, password);
      await expect(loginPage.error).toContainText(message);
    });
  }

  test('protected pages redirect anonymous users to login', async ({ page, loginPage }) => {
    await page.goto('/inventory.html');

    await expect(loginPage.error).toContainText("You can only access '/inventory.html' when you are logged in.");
  });
});
