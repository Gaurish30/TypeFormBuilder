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

test("branch, save progress, upload and export", async ({ page, request }) => {
  const form = await (
    await request.post("/api/forms", {
      data: {
        title: "Upload test",
        published: true,
        questions: [
          {
            id: "a",
            kind: "Yes/No",
            title: "Have a file?",
            when: "Yes",
            jump: "c",
            required: true,
          },
          { id: "b", kind: "Short text", title: "Why?", required: true },
          {
            id: "c",
            kind: "File upload",
            title: "Attach a file",
            required: true,
          },
        ],
      },
    })
  ).json();
  const url = "/api/forms/" + form.id;
  try {
    await page.setViewportSize({ width: 375, height: 720 });
    await page.goto("/?form=" + form.id);
    await page.getByText("Yes", { exact: false }).first().click();
    await page.keyboard.press("Enter");
    await expect(
      page.getByText("Attach a file", { exact: false }),
    ).toBeVisible();
    await expect
      .poll(
        async () =>
          (await (await request.get(url + "/partials")).json())[0]?.answers.a,
      )
      .toBe("Yes");
    await page
      .locator("input[type=file]")
      .setInputFiles({
        name: "sample.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("%PDF-1.4 test"),
      });
    await page.getByRole("button", { name: "Submit" }).click();
    await expect(page.getByText("Thanks for your time!")).toBeVisible();
    await page.goto("/");
    await page.getByText("Upload test", { exact: true }).click();
    await page.getByRole("button", { name: "Results", exact: true }).click();
    await expect(page.getByText(/100% completion rate/)).toBeVisible();
    const csv = page.waitForEvent("download");
    await page.getByText("Export CSV").click();
    expect((await csv).suggestedFilename()).toContain(".csv");
    await page.getByText("sample.pdf").click();
    const file = page.waitForEvent("download");
    await page.getByRole("link", { name: "sample.pdf" }).click();
    expect((await file).suggestedFilename()).toBe("sample.pdf");
  } finally {
    await request.delete(url);
  }
});
test("responsive workspace, editor, results and preview", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Dark mode" }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "Light mode" })).toBeVisible();
  async function fits() {
    for (const width of [320, 375, 430, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      expect
        .soft(
          await page.evaluate(() => document.documentElement.scrollWidth),
          String(width),
        )
        .toBeLessThanOrEqual(width);
    }
  }
  await fits();
  await page.getByText("Customer feedback", { exact: true }).click();
  await fits();
  await page.getByRole("button", { name: "Design", exact: true }).click();
  await page.getByText("Dark theme", { exact: true }).click();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.locator(".flow")).toHaveCSS(
    "background-color",
    "rgb(25, 27, 34)",
  );
  await fits();
  await page.getByText("Close preview").click();
  await page.getByRole("button", { name: "Results", exact: true }).click();
  await expect(page.locator("table")).toBeVisible();
  await fits();
});
