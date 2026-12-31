import { lstat, mkdir, mkdtemp, readFile, readlink, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { afterEach, describe, expect, it, vi } from "vitest"

import { linkEnvFiles, resolveProjectRoot, setupWorktree } from "../../scripts/setup-worktree.mjs"

const tempDirs: string[] = []

async function createTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
})

describe("resolveProjectRoot", () => {
  it("returns resolved T3CODE_PROJECT_ROOT when set in env", () => {
    const readGitCommonDir = vi.fn(() => "/ignored/.git")
    const result = resolveProjectRoot("/tmp/worktree", {
      env: { T3CODE_PROJECT_ROOT: "  /tmp/main-repo  " },
      readGitCommonDir,
    })

    expect(result).toBe(resolve("/tmp/main-repo"))
    expect(readGitCommonDir).not.toHaveBeenCalled()
  })

  it("falls back to the parent of git common dir when env var is unset", () => {
    const result = resolveProjectRoot("/tmp/some/worktree", {
      env: {},
      readGitCommonDir: () => "/tmp/main-repo/.git",
    })

    expect(result).toBe(resolve("/tmp/main-repo"))
  })

  it("returns null when both env var and git lookup fail", () => {
    const result = resolveProjectRoot("/tmp/some/worktree", {
      env: {},
      readGitCommonDir: () => {
        throw new Error("not a git repository")
      },
    })

    expect(result).toBeNull()
  })
})

describe("linkEnvFiles", () => {
  it("symlinks .env and .env.local from projectRoot into worktreeRoot", async () => {
    const projectRoot = await createTempDir("manaaki-project-")
    const worktreeRoot = await createTempDir("manaaki-worktree-")
    await writeFile(join(projectRoot, ".env"), "MEALIE_INTERNAL_URL=http://mealie:9000\n")
    await writeFile(join(projectRoot, ".env.local"), "SESSION_SECRET=local-secret\n")

    const result = await linkEnvFiles({ projectRoot, worktreeRoot })

    expect(result).toEqual({ linked: [".env", ".env.local"], skipped: [] })
    expect(await readlink(join(worktreeRoot, ".env"))).toBe(join(resolve(projectRoot), ".env"))
    expect(await readFile(join(worktreeRoot, ".env"), "utf8")).toBe(
      "MEALIE_INTERNAL_URL=http://mealie:9000\n"
    )
    expect(await readlink(join(worktreeRoot, ".env.local"))).toBe(
      join(resolve(projectRoot), ".env.local")
    )
    expect(await readFile(join(worktreeRoot, ".env.local"), "utf8")).toBe(
      "SESSION_SECRET=local-secret\n"
    )
  })

  it("skips missing source files", async () => {
    const projectRoot = await createTempDir("manaaki-project-")
    const worktreeRoot = await createTempDir("manaaki-worktree-")

    const result = await linkEnvFiles({ projectRoot, worktreeRoot })

    expect(result).toEqual({
      linked: [],
      skipped: [
        { file: ".env", reason: "missing-source" },
        { file: ".env.local", reason: "missing-source" },
      ],
    })
  })

  it("preserves an existing regular file in worktreeRoot", async () => {
    const projectRoot = await createTempDir("manaaki-project-")
    const worktreeRoot = await createTempDir("manaaki-worktree-")
    await writeFile(join(projectRoot, ".env"), "FROM=project\n")
    await writeFile(join(worktreeRoot, ".env"), "FROM=worktree\n")

    const result = await linkEnvFiles({ projectRoot, worktreeRoot, files: [".env"] })

    expect(result).toEqual({
      linked: [],
      skipped: [{ file: ".env", reason: "existing-file" }],
    })
    const targetStat = await lstat(join(worktreeRoot, ".env"))
    expect(targetStat.isSymbolicLink()).toBe(false)
    expect(await readFile(join(worktreeRoot, ".env"), "utf8")).toBe("FROM=worktree\n")
  })

  it("replaces an existing symlink in worktreeRoot with one pointing to projectRoot", async () => {
    const projectRoot = await createTempDir("manaaki-project-")
    const oldRoot = await createTempDir("manaaki-old-")
    const worktreeRoot = await createTempDir("manaaki-worktree-")
    await writeFile(join(oldRoot, ".env"), "FROM=old\n")
    await writeFile(join(projectRoot, ".env"), "FROM=project\n")
    await symlink(join(oldRoot, ".env"), join(worktreeRoot, ".env"))

    const result = await linkEnvFiles({ projectRoot, worktreeRoot, files: [".env"] })

    expect(result).toEqual({ linked: [".env"], skipped: [] })
    expect(await readlink(join(worktreeRoot, ".env"))).toBe(join(resolve(projectRoot), ".env"))
    expect(await readFile(join(worktreeRoot, ".env"), "utf8")).toBe("FROM=project\n")
  })

  it("skips non-file sources such as directories", async () => {
    const projectRoot = await createTempDir("manaaki-project-")
    const worktreeRoot = await createTempDir("manaaki-worktree-")
    await mkdir(join(projectRoot, ".env"))

    const result = await linkEnvFiles({ projectRoot, worktreeRoot, files: [".env"] })

    expect(result).toEqual({
      linked: [],
      skipped: [{ file: ".env", reason: "not-a-file" }],
    })
  })

  it("skips linking when projectRoot and worktreeRoot are the same directory", async () => {
    const repoRoot = await createTempDir("manaaki-same-")
    await writeFile(join(repoRoot, ".env"), "KEEP=true\n")

    const result = await linkEnvFiles({ projectRoot: repoRoot, worktreeRoot: repoRoot })

    expect(result).toEqual({
      linked: [],
      skipped: [
        { file: ".env", reason: "same-directory" },
        { file: ".env.local", reason: "same-directory" },
      ],
    })
    const envStat = await lstat(join(repoRoot, ".env"))
    expect(envStat.isSymbolicLink()).toBe(false)
    expect(await readFile(join(repoRoot, ".env"), "utf8")).toBe("KEEP=true\n")
  })
})

describe("setupWorktree", () => {
  it("links env files and invokes install with the resolved worktreeRoot", async () => {
    const projectRoot = await createTempDir("manaaki-project-")
    const worktreeRoot = await createTempDir("manaaki-worktree-")
    await writeFile(join(projectRoot, ".env"), "MEALIE_INTERNAL_URL=http://mealie:9000\n")
    const install = vi.fn(async () => {})

    const result = await setupWorktree({
      projectRoot,
      worktreeRoot,
      install,
    })

    expect(install).toHaveBeenCalledTimes(1)
    expect(install).toHaveBeenCalledWith(resolve(worktreeRoot))
    expect(result).toEqual({
      projectRoot,
      worktreeRoot: resolve(worktreeRoot),
      linked: [".env"],
      skipped: [{ file: ".env.local", reason: "missing-source" }],
    })
  })

  it("still invokes install when projectRoot cannot be resolved", async () => {
    const worktreeRoot = await createTempDir("manaaki-worktree-")
    const install = vi.fn(async () => {})

    const result = await setupWorktree({
      worktreeRoot,
      env: {},
      readGitCommonDir: () => "",
      install,
    })

    expect(install).toHaveBeenCalledTimes(1)
    expect(install).toHaveBeenCalledWith(resolve(worktreeRoot))
    expect(result).toEqual({
      projectRoot: null,
      worktreeRoot: resolve(worktreeRoot),
      linked: [],
      skipped: [],
    })
  })
})

describe("t3.json contract", () => {
  const allowedScriptKeys = new Set([
    "name",
    "command",
    "icon",
    "runOnWorktreeCreate",
    "runOnSettle",
    "stopOnSettle",
    "async",
    "previewUrl",
    "autoOpenPreview",
  ])
  const allowedIcons = new Set(["play", "test", "lint", "configure", "build", "debug"])

  it("defines valid project configuration referencing existing icon and setup script", async () => {
    const repoRoot = fileURLToPath(new URL("../..", import.meta.url))
    const raw = await readFile(join(repoRoot, "t3.json"), "utf8")
    const config = JSON.parse(raw) as {
      $schema: string
      iconPath: string
      defaultThreadEnvMode: string
      scripts: Record<string, unknown>[]
    }

    expect(config.$schema).toBe("https://t3.codes/schema/t3.json")
    expect(config.defaultThreadEnvMode).toBe("worktree")

    const iconStat = await lstat(join(repoRoot, config.iconPath))
    expect(iconStat.isFile()).toBe(true)

    expect(config.scripts.length).toBeGreaterThan(0)
    for (const script of config.scripts) {
      for (const key of Object.keys(script)) {
        expect(allowedScriptKeys.has(key)).toBe(true)
      }
      expect(script).not.toHaveProperty("id")
      expect(typeof script.name).toBe("string")
      expect(typeof script.command).toBe("string")
      expect(
        script.icon === undefined ||
          (typeof script.icon === "string" && allowedIcons.has(script.icon))
      ).toBe(true)
    }

    const setupScripts = config.scripts.filter(script => script.runOnWorktreeCreate === true)
    expect(setupScripts).toHaveLength(1)
    expect(setupScripts[0].async).toBe(false)
    expect(setupScripts[0].command).toBe("node scripts/setup-worktree.mjs")

    const setupScriptStat = await lstat(join(repoRoot, "scripts", "setup-worktree.mjs"))
    expect(setupScriptStat.isFile()).toBe(true)
  })
})
