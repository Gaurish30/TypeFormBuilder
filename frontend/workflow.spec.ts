import { test, expect } from "@playwright/test";
test.use({
  channel: "chrome",
  baseURL: process.env.APP_URL || "http://127.0.0.1:8020",
});
test("publish, validate, submit, inspect and close", async ({
  page,
  request,
}) => {
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.goto("/");
  await click("Create form");
  await page.getByPlaceholder("Untitled form").fill("Workflow test");
  await page.locator(".dialog button.black").click();
  await page.getByLabel("Question", { exact: true }).fill("Your name?");
  await page.getByRole("checkbox").check();
  await click("Add content");
  await click("Email");
  await page.getByLabel("Question", { exact: true }).fill("Your email?");
  await click("Move up");
  await click("Preview");
  await expect(page.locator(".flow h2")).toContainText("Your email?");
  await click("Close preview");
  await click("Publish");
  const url = await page.locator(".dialog a").innerText();
  const id = new URL(url).searchParams.get("form");
  try {
    await page.goto(url);
    await page.locator(".flow input").fill("wrong");
    await page.keyboard.press("Enter");
    await expect(page.locator(".flow [role=alert]")).toBeVisible();
    await page.locator(".flow input").fill("user@example.com");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await expect(page.locator(".flow [role=alert]")).toContainText("fill");
    await page.locator(".flow input").fill("Casey");
    await page.keyboard.press("Enter");
    await expect(page.getByText("Thanks for your time!")).toBeVisible();
    await page.goto("/");
    await page.getByText("Workflow test", { exact: true }).click();
    await click("Results");
    await page.getByText("Casey").click();
    await expect(page.locator(".dialog")).toContainText("user@example.com");
    await page.locator(".dialog button").click();
    await click("Summary");
    await expect(page.getByText("1 answered")).toHaveCount(2);
    await click("Unpublish");
    await page.locator(".dialog button.black").click();
    await expect(page.getByText("Draft saved").first()).toBeVisible();
    await page.goto(url);
    await expect(page.getByText("This form is closed")).toBeVisible();
  } finally {
    await request.delete("/api/forms/" + id);
  }
});
