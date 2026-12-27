import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import type { ActivityLog } from "../src/activity";
import { Scans } from "../src/scans";
import { tempHome } from "./harness";

test("closing waits for the running Scan and never starts one that was queued behind it", async () => {
  const { home, libraryHome } = await tempHome();
  const cache = new DatabaseSync(":memory:");
  cache.exec("CREATE TABLE scan (id INTEGER PRIMARY KEY, result TEXT NOT NULL)");
  let started = 0;
  const scans = new Scans({
    env: { home, systemRoot: libraryHome },
    cache,
    activity: {} as ActivityLog,
    projectPaths: () => {
      started++;
      return [];
    },
    onChange: () => {},
  });

  const running = scans.refresh();
  while (started === 0) await Promise.resolve();
  // Like a folder change during a Scan, just before the core stops.
  const queued = scans.refresh().catch((error: unknown) => String(error));
  await scans.close();
  cache.close();

  await expect(running).resolves.toMatchObject({ globalSkills: [] });
  await expect(queued).resolves.toContain("the core is stopping");
  expect(started).toBe(1);
});
