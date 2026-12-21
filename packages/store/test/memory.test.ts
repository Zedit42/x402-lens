import { traceStoreContract } from "./contract/trace-store-contract.js";
import { InMemoryTraceStore } from "../src/index.js";

traceStoreContract("memory", () => {
  const store = new InMemoryTraceStore();
  return Promise.resolve({ store, done: () => store.close() });
});
