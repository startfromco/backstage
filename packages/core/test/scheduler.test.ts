import { expect, test } from "vitest";
import { Scheduler } from "../src/scheduler";
import { fakeClock, fakeNotifier, localTime } from "./harness";

test("a run still finishing when the next day's slot passes doesn't stand in for that day's run", async () => {
  const clock = fakeClock(localTime(20, 8));
  let last = { at: clock.now(), scheduled: false };
  let runs = 0;
  let finish = () => {};
  const scheduler = new Scheduler({
    clock,
    notifier: fakeNotifier(),
    time: () => "09:00",
    lastRun: () => last,
    jobs: [
      {
        name: "slow",
        run: async () => {
          runs++;
          await new Promise<void>((resolve) => {
            finish = resolve;
          });
          // Recorded when the job ends, as the Activity Log does.
          last = { at: clock.now(), scheduled: true };
        },
      },
    ],
    onChange: () => {},
  });
  scheduler.start();

  clock.set(localTime(20, 9));
  expect(runs).toBe(1);
  // The computer sleeps mid-run and wakes after the next slot.
  clock.set(localTime(21, 9, 5));
  finish();
  await expect.poll(() => last.scheduled).toBe(true);

  clock.set(localTime(21, 9, 6));
  expect(runs).toBe(2);

  finish();
  await scheduler.stop();
});
