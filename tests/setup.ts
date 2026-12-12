// Bun's test runner may finish without emitting Node's process exit event.
import { afterAll } from "bun:test";
import { finishTestRun } from "../scripts/lib/test-work.mjs";

afterAll(finishTestRun);
