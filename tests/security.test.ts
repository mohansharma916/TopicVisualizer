import { createHash, createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { escapeHtml } from "@/content/security/cross-site-scripting";
import { fingerprint, isGenuine, sign } from "@/content/security/digital-signatures";
import { COMBINATIONS, fingerprints, secondsFast, yearsSlow } from "@/content/security/password-hashing";
import { N, OPEN, powerMod, SECRET } from "@/content/security/public-key-encryption";
import { bucket, build as buildLimits, hoursWith, secondsWithout } from "@/content/security/rate-limiting";
import { build as buildInjection, find, glue, users } from "@/content/security/sql-injection";
import { codes, slotOf } from "@/content/security/two-factor-codes";

test("the password lesson shows real SHA-256 fingerprints", () => {
  for (const [text, shown] of Object.entries(fingerprints)) {
    expect(createHash("sha256").update(text).digest("hex").slice(0, 8), text).toBe(shown);
  }
  expect([COMBINATIONS, secondsFast, yearsSlow]).toEqual([208_827_064_576, 10, 6.6]);
});

test("the two-factor lesson shows the codes of RFC 6238", () => {
  for (const { time, code } of codes) {
    const step = Buffer.alloc(8);
    step.writeUInt32BE(slotOf(time), 4);
    const digest = createHmac("sha1", "12345678901234567890").update(step).digest();
    const number = digest.readUInt32BE(digest[19] & 15) & 0x7fffffff;
    expect(String(number % 1_000_000).padStart(6, "0")).toBe(code);
  }
  expect(slotOf(codes[1].time)).toBe(slotOf(codes[0].time) + 1);
});

test("what the public key locks, the private key opens, for every message", () => {
  for (let message = 0; message < N; message++) expect(powerMod(powerMod(message, OPEN), SECRET)).toBe(message);
  expect(powerMod(4, OPEN)).toBe(31);
});

test("a signature fits its own file only", () => {
  expect([fingerprint("SAFE"), fingerprint("EVIL"), sign("SAFE")]).toEqual([31, 15, 4]);
  expect(isGenuine("SAFE", sign("SAFE"))).toBe(true);
  expect(isGenuine("EVIL", sign("SAFE"))).toBe(false);
});

test("the small database of the SQL lesson answers like a real one", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE users (id TEXT, name TEXT, phone TEXT)");
  for (const { id, name, phone } of users) db.prepare("INSERT INTO users VALUES (?, ?, ?)").run(id, name, phone);
  const real = (typed: string) => {
    try {
      return db.prepare(`SELECT id FROM users WHERE ${glue(typed)}`).all().map(({ id }) => id);
    } catch {
      return null;
    }
  };
  const texts = ["Ann", "Zoe", "Ann'", "' OR '1'='1", "O'Neil", "O''Neil", "x' OR name = 'Ben", "' OR 1=1 --", "' or 1 = 2 --", "Ann' AND '1'='2", "Ann' OR name='Ben' AND 1=2 --", "' OR name = name --", "Ann' --", "''", "' OR", "--"];
  for (const typed of texts) {
    expect(find(typed)?.map(({ id }) => id) ?? null, typed).toEqual(real(typed));
  }
});

test("typed text never changes the careful query, and odd input gets advice", () => {
  const attack = buildInjection({ typed: "' OR '1'='1" });
  if ("error" in attack) throw new Error(attack.error);
  expect(attack.steps.map(({ counters }) => counters!.at(-1)!.value).slice(1)).toEqual(["3 of 3", "0 of 3"]);
  for (const typed of ["", "'; DROP TABLE users; --", "' UNION SELECT 1", "x".repeat(31)]) expect(buildInjection({ typed }), typed).toHaveProperty("error");
});

test("escaping leaves nothing the browser could obey", () => {
  expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe("&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;");
});

test("a token bucket allows a rush, then a steady pace, and never overfills", () => {
  const allowed = (times: number[], size: number, every: number) => bucket(times, size, every).map((r) => Number(r.allowed)).join("");
  expect(allowed([0, 0, 0, 0, 0, 0, 0, 0, 12], 5, 12)).toBe("111110001");
  expect(allowed([0, 0, 0, 0, 1, 10, 12, 30], 3, 5)).toBe("11100111");
  expect(allowed([0, 0, 1000, 1000, 1000], 2, 5)).toBe("11110");
  expect([secondsWithout, hoursWith]).toEqual([100, 33]);
  expect(buildLimits({ times: "5, 3", size: "3", every: "5" })).toHaveProperty("error");
});
