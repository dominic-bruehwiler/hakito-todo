import { afterAll, beforeEach, expect, test } from "bun:test";

const BUILT_IN = "11111111-1111-1111-1111-111111111111";
const OWN = "22222222-2222-2222-2222-222222222222";
const scope = globalThis as { HAKITO_CONFIG?: { clientId: string } };

/** A fresh copy of the module, as after an app start. */
let run = 0;
const start = (): Promise<typeof import("../src/lib/config")> =>
  import(`../src/lib/config?${run++}`);

beforeEach(() => {
  localStorage.clear();
  scope.HAKITO_CONFIG = { clientId: BUILT_IN };
});
afterAll(() => {
  localStorage.clear();
  delete scope.HAKITO_CONFIG;
});

test("uses the built-in client ID by default", async () => {
  const { config, customClientId } = await start();
  expect(config.clientId).toBe(BUILT_IN);
  expect(customClientId()).toBe("");
});
test("the user's own ID wins and survives a restart until it is cleared", async () => {
  const first = await start();
  first.saveClientId(` ${OWN} `);
  expect(first.config.clientId).toBe(OWN);
  const second = await start();
  expect(second.config.clientId).toBe(OWN);
  second.saveClientId("");
  expect(second.config.clientId).toBe(BUILT_IN);
  expect((await start()).config.clientId).toBe(BUILT_IN);
});
test("does not show an entered ID that equals the built-in one", async () => {
  localStorage.setItem("hakito.clientId", BUILT_IN);
  const { config, customClientId, saveClientId } = await start();
  expect(customClientId()).toBe("");
  expect(config.clientId).toBe(BUILT_IN);
  saveClientId(BUILT_IN);
  expect(localStorage.getItem("hakito.clientId")).toBeNull();
});
test("removes the built-in ID from error messages", async () => {
  const { hideClientId } = await start();
  expect(hideClientId(`Application '${BUILT_IN}' not found`)).toBe(
    "Application '…' not found",
  );
  expect(hideClientId(`Application '${OWN}' not found`)).toContain(OWN);
});
