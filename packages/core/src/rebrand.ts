import { randomBytes } from "node:crypto";
import { readdir, readFile, readlink, rename, rm, symlink } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import type { CoreEnv } from "@backstage/contracts/paths";
import { writeFileAtomic } from "./atomic";
import { allDeliveryFolders, gitExcludeFile } from "./delivery";
import { asObject, exists, readJson } from "./fs-util";
import { log } from "./log";

/**
 * Carries an install from before the product was renamed from Dark Matter to
 * Backstage. Keychain entries are handled in `secrets.ts`.
 */
const legacyHome = (env: CoreEnv) => join(env.HOME || homedir(), ".dark-matter");

/**
 * Moves `~/.dark-matter` to `~/.backstage` when only the old one exists, and
 * leaves a symlink behind: Links in Projects, and an old core still running,
 * reach the Library through it. Throws rather than let the core start an empty
 * Library beside the old one.
 */
export const moveLegacyLibrary = async (env: CoreEnv, libraryHome: string): Promise<void> => {
  const legacy = legacyHome(env);
  if (env.BACKSTAGE_HOME || (await exists(libraryHome)) || !(await exists(legacy))) return;
  try {
    await rename(legacy, libraryHome);
  } catch (error) {
    // Another core starting at the same time moved it first.
    if ((error as NodeJS.ErrnoException).code === "ENOENT" && (await exists(libraryHome))) return;
    throw error;
  }
  try {
    await symlink(libraryHome, legacy, "dir");
  } catch (error) {
    await rename(libraryHome, legacy);
    throw error;
  }
  log(`moved the Library from ${legacy} to ${libraryHome}`);
};

/**
 * Points each Project's Links at the Library's new path and renames the
 * markers of its info/exclude blocks. Runs under `core.lock` on every start, so a
 * Project that was unreachable last time (an unmounted disk) is caught up too.
 */
export const updateLegacyProjects = async (env: CoreEnv, libraryHome: string): Promise<void> => {
  const legacy = legacyHome(env);
  const target = await readlink(legacy).catch(() => null);
  if (target === null || resolve(dirname(legacy), target) !== libraryHome) return;
  await Promise.all(
    ["", "-wal", "-shm"].map((end) => rm(join(libraryHome, "state", `dark-matter.db${end}`), { force: true })),
  );

  const { projects } = asObject(await readJson(join(libraryHome, "projects.json")));
  for (const project of Object.keys(asObject(projects))) {
    try {
      for (const folder of allDeliveryFolders()) await relink(join(project, folder), legacy, libraryHome);
      await renameExcludeMarkers(project);
    } catch (error) {
      log(`updating ${project} after the rename: ${String(error)}`);
    }
  }
};

const relink = async (folder: string, legacy: string, libraryHome: string) => {
  for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isSymbolicLink()) continue;
    const path = join(folder, entry.name);
    const target = resolve(folder, await readlink(path));
    if (!target.startsWith(legacy + sep)) continue;
    // Made beside the Link, then renamed over it, so the Skill never goes missing.
    const temp = join(folder, `.backstage-link-${randomBytes(6).toString("hex")}`);
    await symlink(libraryHome + target.slice(legacy.length), temp, "dir");
    await rename(temp, path);
  }
};

const renameExcludeMarkers = async (project: string) => {
  const path = await gitExcludeFile(project);
  const text = path && (await readFile(path, "utf8").catch(() => null));
  if (!path || !text) return;
  const renamed = text.replace(
    /^# (?:End of )?Dark Matter (?:Links|Personal MCP Servers)(?: \(managed by Dark Matter; .*\))?$/gm,
    (marker) => marker.replaceAll("Dark Matter", "Backstage"),
  );
  if (renamed !== text) await writeFileAtomic(path, renamed);
};
