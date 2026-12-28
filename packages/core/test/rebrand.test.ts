import { execFileSync } from "node:child_process";
import { lstat, mkdir, readFile, readlink, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "vitest";
import { memorySecrets, withLegacySecrets } from "../src/secrets";
import { bootCore, tempHome } from "./harness";

test("a Library from before the rename moves to ~/.backstage, and its Projects' Links and exclude blocks follow", async () => {
  const { home, libraryHome } = await tempHome();
  const legacy = join(home, ".dark-matter");
  const app = join(home, "code/app");
  const link = join(app, ".claude/skills/pdf");
  const exclude = join(app, ".git/info/exclude");
  await mkdir(join(legacy, "skills/local/pdf"), { recursive: true });
  await writeFile(join(legacy, "skills/local/pdf/SKILL.md"), "---\nname: pdf\ndescription: PDFs\n---\n");
  await mkdir(join(app, ".claude/skills"), { recursive: true });
  execFileSync("git", ["init", "-q", app]);
  const skills = { "local/pdf": { mode: "link", on: true } };
  await writeFile(
    join(legacy, "projects.json"),
    JSON.stringify({
      projects: { "/unmounted/gone": { agents: [], skills }, [app]: { agents: ["claude-code"], skills } },
    }),
  );
  await symlink(join(legacy, "skills/local/pdf"), link);
  await symlink(join(home, "elsewhere"), join(app, ".claude/skills/mine"));
  await writeFile(
    exclude,
    "# Dark Matter is mine\n\n# Dark Matter Links (managed by Dark Matter; edits inside this block are replaced)\n/.claude/skills/pdf\n# End of Dark Matter Links\n",
  );

  const core = await bootCore({ HOME: home });
  expect(core.libraryHome).toBe(libraryHome);
  expect((await lstat(libraryHome)).isDirectory()).toBe(true);
  expect(await readlink(legacy)).toBe(libraryHome);
  expect(await readlink(link)).toBe(join(libraryHome, "skills/local/pdf"));
  expect(await readlink(join(app, ".claude/skills/mine"))).toBe(join(home, "elsewhere"));
  expect(await readFile(exclude, "utf8")).toBe(
    "# Dark Matter is mine\n\n# Backstage Links (managed by Backstage; edits inside this block are replaced)\n/.claude/skills/pdf\n# End of Backstage Links\n",
  );
  await core.stop();

  // Starting again changes nothing.
  await bootCore({ HOME: home });
  expect(await readlink(link)).toBe(join(libraryHome, "skills/local/pdf"));
});

test("an old Library is left alone when ~/.backstage already exists or BACKSTAGE_HOME is set", async () => {
  const { home, libraryHome } = await tempHome();
  const legacy = join(home, ".dark-matter");
  await mkdir(legacy);
  await bootCore({ HOME: home, BACKSTAGE_HOME: join(home, "other") });
  expect((await lstat(legacy)).isDirectory()).toBe(true);
  await rm(libraryHome, { recursive: true, force: true });
  await mkdir(libraryHome);
  await bootCore({ HOME: home });
  expect((await lstat(legacy)).isDirectory()).toBe(true);
});

test("Secrets stored before the rename are still read, replaced and deleted", async () => {
  const store = memorySecrets();
  const legacy = memorySecrets(new Map([["TOKEN", "old"]]));
  const secrets = withLegacySecrets(store, legacy);
  expect(await secrets.get("TOKEN")).toBe("old");
  await secrets.set("TOKEN", "new");
  expect(await secrets.get("TOKEN")).toBe("new");
  await secrets.delete("TOKEN");
  expect(await secrets.get("TOKEN")).toBeNull();
});
