import { test, expect } from "@playwright/test";
test.use({
  channel: "chrome",
  baseURL: process.env.APP_URL || "http://127.0.0.1:8020",
});
test.beforeEach(async ({ page, request }) => {
  const password = process.env.CREATOR_PASSWORD;
  if (!password) throw Error("Set CREATOR_PASSWORD for the test server");
  for (const client of [page.request, request])
    expect(
      (await client.post("/api/login", { data: { password } })).ok(),
    ).toBeTruthy();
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
  await page.getByRole("checkbox", { name: "Required" }).check();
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
    await page.locator("input[type=file]").setInputFiles({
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

test("private workspace, optional identity and automatic inbox updates", async ({
  page,
  request,
  browser,
  baseURL,
}) => {
  const form = await (
    await request.post("/api/forms", {
      data: {
        title: "Inbox test",
        questions: [{ kind: "Short text", id: "1", title: "Your message" }],
      },
    })
  ).json();
  const guest = await browser.newPage({ baseURL });
  try {
    await page.goto("/");
    await page.getByText("Inbox test", { exact: true }).click();
    const toggle = page.getByRole("checkbox", {
      name: "Collect respondent details",
    });
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.locator(".dialog a")).toBeVisible();
    await page.locator(".dialog button").first().click();
    await page.getByLabel("Back to workspace").click();
    await expect(page.locator(".inbox")).toBeVisible();
    await guest.goto("/");
    await expect(guest.getByText("Creator sign in")).toBeVisible();
    await guest.goto("/?form=" + form.id);
    for (const answer of ["Taylor", "taylor@example.com", "Feedback"]) {
      await guest.locator(".flow input").fill(answer);
      await guest.keyboard.press("Enter");
    }
    await expect(guest.getByText("Thanks for your time!")).toBeVisible();
    await page.bringToFront();
    await page.locator(".inbox summary").click();
    await page
      .locator(".inbox button")
      .filter({ hasText: "Inbox test" })
      .click({ timeout: 9000 });
    await expect(page.getByText("taylor@example.com")).toBeVisible();
    await page.getByText("Taylor", { exact: true }).click();
    await expect(
      page
        .locator("td")
        .getByText("Viewed", { exact: true })
        .or(page.getByText("Viewed", { exact: true })),
    ).toBeVisible();
    await guest.goto("/");
    await guest
      .getByLabel("Workspace password")
      .fill(process.env.CREATOR_PASSWORD!);
    await guest.getByRole("button", { name: "Sign in" }).click();
    await guest.getByLabel("Sign out").click();
    await expect(guest.getByText("Creator sign in")).toBeVisible();
  } finally {
    await guest.close();
    await request.delete("/api/forms/" + form.id);
  }
});

test("Try Demo without a password, publish and end session", async ({
  browser,
  baseURL,
}) => {
  const page = await browser.newPage({
    baseURL,
    viewport: { width: 375, height: 780 },
  });
  const respondent = await browser.newPage({ baseURL });
  try {
    await page.goto("/");
    await page.getByRole("button", { name: "Try Demo" }).click();
    await expect(
      page.getByRole("heading", { name: "Demo workspace" }),
    ).toBeVisible();
    await page.getByText("Customer feedback", { exact: true }).click();
    await page.getByRole("button", { name: "Share", exact: true }).click();
    const link = await page.locator(".dialog a").innerText();
    await respondent.goto(link);
    await expect(respondent.locator(".flow h2")).toContainText("first name");
    await page.goto("/");
    await page.getByLabel("Sign out").click();
    await expect(page.getByText("Try Demo")).toBeVisible();
    await respondent.reload();
    await expect(respondent.getByText("This demo has ended")).toBeVisible();
  } finally {
    await page.close();
    await respondent.close();
  }
});
