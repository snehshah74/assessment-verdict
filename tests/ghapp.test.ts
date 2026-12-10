import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { appJwt } from "../lib/ghapp.ts";

const variants: [string, (k: string) => string][] = [
  ["as downloaded", (k) => k],
  ["newlines flattened to spaces", (k) => k.replace(/\n/g, " ")],
  ["literal backslash-n", (k) => k.replace(/\n/g, "\\n")],
  ["no BEGIN/END lines", (k) => k.split("\n").filter((l) => !l.startsWith("-----")).join("\n")],
  ["one long line, no headers", (k) => k.split("\n").filter((l) => !l.startsWith("-----")).join("")],
  ["extra blank lines and trailing spaces", (k) => k.replace(/\n/g, "  \n\n") + "   "],
];
for (const type of ["pkcs1", "pkcs8"] as const) for (const [name, f] of variants) {
  test(`private key (${type}) is accepted: ${name}`, () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    process.env.GH_APP_ID = "1";
    process.env.GH_APP_PRIVATE_KEY = f(privateKey.export({ type, format: "pem" }) as string);
    const [h, p, s] = appJwt().split(".");
    assert.ok(crypto.createVerify("RSA-SHA256").update(`${h}.${p}`).verify(publicKey, Buffer.from(s, "base64url")));
  });
}
test("a broken key gives a plain message, not an OpenSSL code", () => {
  process.env.GH_APP_PRIVATE_KEY = "x".repeat(300);
  assert.throws(() => appJwt(), /not a readable private key/);
  process.env.GH_APP_PRIVATE_KEY = "";
  assert.throws(() => appJwt(), /empty or too short/);
});
