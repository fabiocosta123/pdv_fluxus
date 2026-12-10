import { describe, expect, it } from "vitest";
import { signBody, verifyHmac } from "./hmac";

describe("delivery HMAC", () => {
  const secret = "test-secret";

  it("signs timestamp.body as sha256 hex", () => {
    const hex = signBody(secret, '{"a":1}', "1700000000000");
    expect(hex).toMatch(/^[0-9a-f]{64}$/);
    expect(hex).toBe(signBody(secret, '{"a":1}', "1700000000000"));
  });

  it("verifies sha256= prefix and empty GET body", () => {
    const timestamp = "1700000000000";
    const body = "";
    const signature = `sha256=${signBody(secret, body, timestamp)}`;
    expect(
      verifyHmac({
        secret,
        body,
        timestamp,
        signature,
        nowMs: 1700000000000,
      }),
    ).toBe(true);
  });

  it("rejects skewed timestamps", () => {
    const timestamp = "1700000000000";
    const body = "{}";
    const signature = `sha256=${signBody(secret, body, timestamp)}`;
    expect(
      verifyHmac({
        secret,
        body,
        timestamp,
        signature,
        nowMs: 1700000000000 + 6 * 60 * 1000,
      }),
    ).toBe(false);
  });

  it("rejects tampered body", () => {
    const timestamp = "1700000000000";
    const signature = `sha256=${signBody(secret, "{}", timestamp)}`;
    expect(
      verifyHmac({
        secret,
        body: '{"hacked":true}',
        timestamp,
        signature,
        nowMs: 1700000000000,
      }),
    ).toBe(false);
  });
});
