import { describe, expect, test } from "bun:test";
import { singleFlight } from "../single-flight";

/** A task that stays in flight until the test finishes it. */
function manualTask() {
  const open: Array<{ resolve: () => void; reject: (err: Error) => void }> = [];
  let started = 0;

  return {
    task: () => {
      started++;
      return new Promise<void>((resolve, reject) => open.push({ resolve, reject }));
    },
    started: () => started,
    finish: async () => {
      open.shift()?.resolve();
      await Bun.sleep(0);
    },
    fail: async () => {
      open.shift()?.reject(new Error("boom"));
      await Bun.sleep(0);
    },
  };
}

describe("singleFlight", () => {
  test("does not start a second task while one is in flight", () => {
    const fake = manualTask();
    const gate = singleFlight(fake.task);

    gate.run();
    gate.run();
    gate.run();

    expect(fake.started()).toBe(1);
  });

  test("runs once more after the flight, however many calls arrived", async () => {
    const fake = manualTask();
    const gate = singleFlight(fake.task);

    gate.run();
    gate.run();
    gate.run();
    await fake.finish();
    await fake.finish();

    expect(fake.started()).toBe(2);
  });

  test("accepts new calls after a task fails", async () => {
    const fake = manualTask();
    const gate = singleFlight(async () => {
      await fake.task().catch(() => {});
    });

    gate.run();
    await fake.fail();
    gate.run();

    expect(fake.started()).toBe(2);
  });

  test("cancel drops the queued run", async () => {
    const fake = manualTask();
    const gate = singleFlight(fake.task);

    gate.run();
    gate.run();
    gate.cancel();
    await fake.finish();

    expect(fake.started()).toBe(1);
  });
});
