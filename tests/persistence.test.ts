import { afterEach, expect, spyOn, test } from "bun:test";
import { get } from "idb-keyval";
import * as api from "@/graph/api";
import { detach, flush, load, wipe } from "@/store/persistence";
import { openAccount, openLocal } from "@/store/session";
import { EMPTY, useStore } from "@/store/store";
import * as engine from "@/store/sync";

const failNextWrite = () =>
  spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
    throw new DOMException("full", "QuotaExceededError");
  });

afterEach(async () => {
  await detach();
  useStore.setState(EMPTY);
  await wipe();
});

test("a failed write is reported and written by the next flush", async () => {
  const log = spyOn(console, "error").mockImplementation(() => {});
  const put = failNextWrite();
  try {
    await load();
    useStore.setState({ cursors: { list: "a" } });
    expect(await flush()).toBe(false);
    expect(await get("cursors")).toBeUndefined();

    // No further change to the slice is needed.
    expect(await flush()).toBe(true);
    expect(await get("cursors")).toEqual({ list: "a" });
  } finally {
    put.mockRestore();
    log.mockRestore();
  }
});

test("a failed last write is not retried after another tab took over", async () => {
  const log = spyOn(console, "error").mockImplementation(() => {});
  await load();
  useStore.setState({ cursors: { list: "a" } });
  const put = failNextWrite();
  const timeout = spyOn(globalThis, "setTimeout");
  try {
    await detach();
    expect(log).toHaveBeenCalled();
    expect(timeout.mock.calls.some(([fn]) => fn === flush)).toBe(false);
  } finally {
    timeout.mockRestore();
    put.mockRestore();
    log.mockRestore();
  }
});

test("storage is protected with and without an account", async () => {
  let calls = 0;
  const original = Object.getOwnPropertyDescriptor(navigator, "storage");
  Object.defineProperty(navigator, "storage", {
    value: { persist: async () => ++calls > 0 },
    configurable: true,
  });
  const account = spyOn(api, "getAccount").mockResolvedValue({
    id: "user-1",
    name: "M",
    email: "",
  });
  const start = spyOn(engine, "startSync").mockReturnValue(() => {});
  try {
    openLocal();
    expect(calls).toBe(1);
    await openAccount();
    expect(calls).toBe(2);
  } finally {
    account.mockRestore();
    start.mockRestore();
    if (original) Object.defineProperty(navigator, "storage", original);
    else Reflect.deleteProperty(navigator, "storage");
  }
});
