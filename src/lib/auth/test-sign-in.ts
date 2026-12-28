import { shouldMigrate, type MigrationEnv } from "@/db/migrate-decision";
import type { Address } from "./validate";

/** Addresses that can belong to no real person (spec 00-test-sign-in, section 3). */
const TEST_ADDRESS = {
  email: /^[a-z0-9-]{1,40}@razom\.test$/,
  telegram: /^\+3800\d{8}$/,
} as const;

/** The fixed code, or null when test sign-in is off. It is on only in the deployment of the dev branch. */
export function testSignInCode(env: MigrationEnv): string | null {
  const code = env.TEST_SIGN_IN_CODE;
  return shouldMigrate(env) === "run" && code !== undefined && /^\d{4}$/.test(code) ? code : null;
}

/** The fixed code for a test address, or null for every other address and whenever test sign-in is off. */
export function testCodeFor({ flow, address }: Address): string | null {
  return TEST_ADDRESS[flow].test(address) ? testSignInCode(process.env) : null;
}
