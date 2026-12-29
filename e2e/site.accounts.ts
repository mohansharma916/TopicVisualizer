import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { lesson as open } from "../content/algorithms/big-o";
import { lesson as member } from "../content/algorithms/merge-sort";

const api = "http://localhost:3001";
const mail = "http://localhost:8025/api/v1";
const headers = { apikey: "hpk_v1.local" };
const path = "/algorithms/merge-sort";
const password = randomUUID();

/** Asks the local database directly, past its access rules. */
const sql = (query: string) => JSON.parse(execFileSync(`${homedir()}/aws-cli/aws`, ["amplifygen3", "local", "db", "query", query], { encoding: "utf8" })) as unknown[];

/** The link in the newest email to an address. */
async function linkFor(request: APIRequestContext, email: string) {
  let id: string | undefined;
  await expect.poll(async () => (id = (await (await request.get(`${mail}/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json()).messages[0]?.ID)).toBeTruthy();
  const { Text } = await (await request.get(`${mail}/message/${id}`)).json();
  return /https?:\/\/\S+/.exec(Text)![0];
}

async function signUp(page: Page, request: APIRequestContext, next = "/") {
  const email = `test-${randomUUID()}@seehowitworks.dev`;
  await page.goto(`/account?next=${encodeURIComponent(next)}`);
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel("Name").fill("Test Person");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByLabel("I am").selectOption("student");
  await page.getByRole("button", { name: "Create my account" }).click();
  await expect(page.getByRole("heading", { name: "Look in your email" })).toBeVisible({ timeout: 15_000 });
  await page.goto(await linkFor(request, email));
  await expect(page.getByText("Your email address is confirmed")).toBeVisible({ timeout: 15_000 });
  await signIn(page, email, password);
  await expect(page.getByRole("link", { name: "My page" })).toBeVisible();
  return email;
}

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

const removeAccount = async (page: Page) => {
  await page.goto("/account");
  await page.getByText("Delete my account").click();
  await page.getByRole("button", { name: "Delete it for good" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
};

test("an open lesson is whole without an account, another shows only its first steps", async ({ page, request }) => {
  const later = member.steps[5].text.slice(0, 40);
  expect(await (await request.get("/algorithms/big-o")).text()).toContain(open.steps.at(-1)!.title);
  // Not hidden in the page either, and not to be had from the server.
  expect(await (await request.get(path)).text()).not.toContain(later);
  expect(await (await request.get(`/embed${path}`)).text()).not.toContain(later);
  expect((await request.get(`/api/lessons${path}`)).status()).toBe(401);
  expect((await request.get(`/api/lessons${path}`, { headers: { cookie: "amplifygen3.session_token=made-up" } })).status()).toBe(401);
  expect((await request.get("/api/lessons/algorithms/nope")).status()).toBe(404);

  await page.goto(`${path}#step-9`);
  await expect(page.getByText(`Step 3 of ${member.steps.length}`)).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in or create an account" })).toHaveAttribute("href", `/account?next=${encodeURIComponent(path)}`);
});

test("signing up opens the lesson people came from, and everything goes with the account", async ({ page, request, browser }) => {
  const email = await signUp(page, request, path);
  await expect(page).toHaveURL(new RegExp(path));
  await page.goto(`${path}#step-6`);
  await expect(page.getByText(`Step 6 of ${member.steps.length}`)).toBeVisible();
  await expect(page.getByRole("heading", { name: member.steps[5].title }).first()).toBeVisible();

  // What was told while signing up has arrived, and can be changed.
  await page.goto("/account");
  await expect(page.getByLabel("I am")).toHaveValue("student");
  await page.getByLabel("My experience").selectOption("some");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();

  // Our own data holds what we did, and nobody else can read it.
  sql(`insert into events (visit_id, at, name, path) select v.id, now(), 'Many', '/' from visits v join auth."user" u on u.id = v.user_id, generate_series(1, 1500) where u.email = '${email}' and v.id = (select id from visits where user_id = u.id limit 1)`);
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /^Download everything/ }).click()]);
  const mine = JSON.parse(await new Response((await file.createReadStream()) as never).text());
  expect(mine.profiles[0]).toMatchObject({ occupation: "student", experience: "some" });
  expect(mine.visits.length).toBeGreaterThan(0);
  expect(mine.events.map(({ name }: { name: string }) => name)).toContain("Page viewed");
  expect(mine.events.filter(({ name }: { name: string }) => name === "Many")).toHaveLength(1500); // more than the database gives at once
  expect(Object.keys(mine)).toEqual(["account", "profiles", "visits", "events", "progress", "answers", "bookmarks", "study_days"]);
  for (const table of ["profiles", "visits", "events", "progress", "answers", "bookmarks", "study_days", "feedback"]) {
    expect((await request.get(`${api}/rest/${table}`, { headers })).status(), `${table} signed out`).toBe(401);
    expect((await request.post(`${api}/rest/${table}`, { headers, data: {} })).status(), `writing ${table} signed out`).toBe(401);
  }
  const other = await (await browser.newContext()).newPage();
  await signUp(other, request);
  await other.goto("/account");
  const [theirs] = await Promise.all([other.waitForEvent("download"), other.getByRole("button", { name: /^Download everything/ }).click()]);
  const data = JSON.parse(await new Response((await theirs.createReadStream()) as never).text());
  expect(JSON.stringify(data)).not.toContain(mine.profiles[0].user_id);
  expect(data.visits.length).toBeGreaterThan(0);
  await removeAccount(other);

  await removeAccount(page);
  expect((await page.request.get(`/api/lessons${path}`)).status()).toBe(401);
  await signIn(page, email, password);
  await expect(page.getByText("do not belong together")).toBeVisible();
});

test("a second device continues where the first one stopped", async ({ page, request, browser }) => {
  // Begun before there was an account.
  await page.goto("/algorithms/stack#step-2");
  await page.getByRole("button", { name: /^Next: / }).click();
  const email = await signUp(page, request);
  const laptop = () => page.evaluate(() => JSON.parse(localStorage.getItem("progress") ?? "{}"));
  await expect.poll(async () => (await laptop()).stack?.step).toBe(2);
  await page.goto("/algorithms/stack");
  await page.getByRole("button", { name: "Bookmark", exact: true }).click();
  await expect(page.getByRole("button", { name: "Bookmarked" })).toBeVisible();

  const device = await (await browser.newContext()).newPage();
  await device.goto("/account");
  await signIn(device, email, password);
  await expect(device.getByRole("link", { name: "My page" })).toBeVisible();
  await device.goto("/me");
  await device.setViewportSize({ width: 360, height: 760 });
  expect(await device.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await expect(device.getByRole("link", { name: "Continue Stack" })).toHaveAttribute("href", "/algorithms/stack#step-3");
  await expect(device.getByRole("listitem").getByRole("link", { name: "Stack", exact: true })).toBeVisible();

  // A wrong answer comes back, once it is due.
  await device.goto("/practice/algorithms");
  await device.locator("section:has(h3) button").first().click();
  const answers = () => sql(`select question, was_right from answers a join auth."user" u on u.id = a.user_id where u.email = '${email}'`);
  await expect.poll(() => answers().length).toBe(1);
  sql(`update answers set was_right = false, right_in_a_row = 0, due_at = now() - interval '1 hour' where user_id = (select id from auth."user" where email = '${email}')`);
  await device.goto("/me");
  const asked = device.locator("section", { hasText: "Practise again" }).locator("section");
  await expect(asked).toHaveCount(1);

  // Signing out leaves nothing behind on the computer.
  await device.goto("/account");
  await device.getByRole("button", { name: "Sign out" }).click();
  await expect(device.getByRole("heading", { name: "Sign in" })).toBeVisible();
  expect(await device.evaluate(() => localStorage.getItem("progress"))).toBe("{}");
  await removeAccount(page);
});

test("a mistake can be reported without an account, but not without end", async ({ page, request }) => {
  await page.goto("/algorithms/stack#step-2");
  await page.getByText("Report a mistake").click();
  await page.getByLabel("What is wrong in step 2?").fill(`A test ${randomUUID()}`);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("Thank you.")).toBeVisible();
  const visit = randomUUID();
  const report = async () => (await request.post(`${api}/rest/rpc/report_mistake`, { headers, data: { visit, path: "/", step: 1, message: "A test" } })).json();
  for (let i = 0; i < 10; i++) expect(await report()).toBe(true);
  expect(await report()).toBe(false);
  sql("delete from feedback where message like 'A test%'");
});

test("a forgotten password can be replaced", async ({ page, request }) => {
  const email = await signUp(page, request);
  await page.goto("/account");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "I have forgotten my password" }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send me a link" }).click();
  await expect(page.getByRole("heading", { name: "Look in your email" })).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => linkFor(request, email)).toContain("reset");
  await page.goto(await linkFor(request, email));
  await page.getByLabel(/^Password/).fill(`${password}2`);
  await page.getByRole("button", { name: "Save the password" }).click();
  await signIn(page, email, `${password}2`);
  await expect(page.getByRole("heading", { name: "Hello, Test Person" })).toBeVisible();
  await removeAccount(page);
});

test("usage data has limits, and a visit cannot be taken over", async ({ request }) => {
  const record = (visit: object, events: unknown) => request.post(`${api}/rest/rpc/record_events`, { headers, data: { visit, events } });
  const event = { at: new Date().toISOString(), name: "Test", path: "/" };
  const visit = { id: randomUUID() };
  expect((await record(visit, [event])).ok()).toBe(true);
  expect((await record(visit, Array(51).fill(event))).ok()).toBe(false);
  expect((await record(visit, [{ ...event, data: { x: "x".repeat(50_000) } }])).ok()).toBe(false);
  expect((await record({ id: "nope" }, [event])).ok()).toBe(false);
  expect((await request.post(`${api}/rest/rpc/claim_visit`, { headers, data: { visit: visit.id } })).ok()).toBe(false);
  expect((await request.delete("/api/account")).status()).toBe(403);
});

test("a slow database keeps nobody from signing in or out", async ({ page, request }) => {
  const email = await signUp(page, request);
  // These requests never get an answer.
  await page.route("**/rest/rpc/**", () => {});
  await page.goto("/algorithms/stack#step-2");
  await expect(page.getByRole("link", { name: "My page" })).toBeVisible();
  await page.getByRole("button", { name: /^Next: / }).click();
  await page.goto("/account");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible({ timeout: 10_000 });
  await page.unroute("**/rest/rpc/**");
  await signIn(page, email, password);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await removeAccount(page);
});

test("when the sign-in service is down, the open lessons still work", async ({ page, request }) => {
  await signUp(page, request);
  await page.route("**/auth/**", (route) => route.abort());
  await page.route("**/rest/**", (route) => route.abort());
  await page.goto("/algorithms/stack");
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Next: / }).click();
  await expect(page).toHaveURL(/#step-2$/);
  await page.unrouteAll();
  await page.reload();
  await expect(page.getByRole("link", { name: "My page" })).toBeVisible(); // nobody was signed out by it
  await removeAccount(page);
});
