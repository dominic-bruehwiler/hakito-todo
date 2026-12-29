/** Browser globals the modules expect. */
import "fake-indexeddb/auto";

class MemoryStorage {
  #data = new Map<string, string>();
  getItem = (key: string) => this.#data.get(key) ?? null;
  setItem = (key: string, value: string) =>
    void this.#data.set(key, String(value));
  removeItem = (key: string) => void this.#data.delete(key);
  clear = () => this.#data.clear();
}
process.env.TZ = "Europe/Berlin";
Object.assign(globalThis, {
  localStorage: new MemoryStorage(),
  sessionStorage: new MemoryStorage(),
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: clearTimeout,
});
Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
