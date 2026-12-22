// Unit tests for WAKE_AUTH normalization. Usage: node test/wake-auth.test.mjs
import { normalizeWakeAuth } from "../src/index.js";

let failed = 0;
const check = (name, actual, expected) => {
  const ok = actual === expected;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  got ${JSON.stringify(actual)}`}`);
  if (!ok) failed++;
};

check("undefined is empty", normalizeWakeAuth(undefined), "");
check("null is empty", normalizeWakeAuth(null), "");
check("empty string is empty", normalizeWakeAuth(""), "");
check("whitespace-only is empty", normalizeWakeAuth("   \t\n"), "");
check("bare key gets the Bearer scheme", normalizeWakeAuth("wake-test"), "Bearer wake-test");
check("bare key is trimmed before adding Bearer", normalizeWakeAuth("  wake-test  "), "Bearer wake-test");
check("Authorization: prefix with bare key gets Bearer", normalizeWakeAuth("Authorization: wake-test"), "Bearer wake-test");
check("Bearer value is unchanged", normalizeWakeAuth("Bearer wake-test"), "Bearer wake-test");
check("leading and trailing whitespace is trimmed", normalizeWakeAuth("  Bearer wake-test  "), "Bearer wake-test");
check("other schemes stay unchanged", normalizeWakeAuth("Basic dXNlcjpwYXNz"), "Basic dXNlcjpwYXNz");
check("strips Authorization: prefix", normalizeWakeAuth("Authorization: Bearer wake-test"), "Bearer wake-test");
check("prefix match is case-insensitive", normalizeWakeAuth("authorization: Bearer wake-test"), "Bearer wake-test");
check("AUTHORIZATION: with no space after colon", normalizeWakeAuth("AUTHORIZATION:Bearer wake-test"), "Bearer wake-test");
check("optional whitespace after the colon", normalizeWakeAuth("Authorization:   Bearer wake-test"), "Bearer wake-test");
check("trims around a pasted header line", normalizeWakeAuth("  Authorization: Bearer wake-test  "), "Bearer wake-test");
check("prefix with empty value is empty", normalizeWakeAuth("Authorization:"), "");
check("prefix with whitespace-only value is empty", normalizeWakeAuth("Authorization:   "), "");
check("Authorization: in the middle is kept", normalizeWakeAuth("Bearer Authorization: keep"), "Bearer Authorization: keep");

console.log(failed ? `\n${failed} FAILED` : "\nALL PASS");
process.exit(failed ? 1 : 0);
