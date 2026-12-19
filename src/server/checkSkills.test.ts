import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { afterEach, describe, expect, it } from "vitest"

import { checkSkillsDirectory, readVendoredSkillNames } from "../../scripts/check-skills.mjs"

const tempDirs: string[] = []

async function createTempSkillsDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "manaaki-skills-test-"))
  tempDirs.push(dir)
  return dir
}

const VALID_SKILL = `---
name: sample-skill
description: >-
  Guides deployment steps for Manaaki. Use when deploying or checking service
  health.
---

# Sample Skill

Run \`pnpm check\` before deploying.
`

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
})

describe("checkSkillsDirectory", () => {
  it("passes a valid skill directory", async () => {
    const dir = await createTempSkillsDir()
    await mkdir(join(dir, "sample-skill"))
    await writeFile(join(dir, "sample-skill", "SKILL.md"), VALID_SKILL)

    const summary = await checkSkillsDirectory(dir)
    expect(summary.errorCount).toBe(0)
    expect(summary.results).toHaveLength(1)
    expect(summary.results[0].directory).toBe("sample-skill")
  })

  it("fails when a skill directory is missing SKILL.md", async () => {
    const dir = await createTempSkillsDir()
    await mkdir(join(dir, "missing-main"))
    await writeFile(join(dir, "missing-main", "AGENTS.md"), "# Notes only\n")

    const summary = await checkSkillsDirectory(dir)
    expect(summary.errorCount).toBe(1)
    expect(summary.results[0].errors[0].ruleId).toBe("missing-skill-file")
  })

  it("fails when SKILL.md has no YAML frontmatter", async () => {
    const dir = await createTempSkillsDir()
    await mkdir(join(dir, "no-frontmatter"))
    await writeFile(join(dir, "no-frontmatter", "SKILL.md"), "# Missing frontmatter\n\nBody.\n")

    const summary = await checkSkillsDirectory(dir)
    expect(summary.errorCount).toBeGreaterThan(0)
    expect(summary.results[0].errors.map(error => error.ruleId)).toContain("frontmatter-missing")
  })

  it("fails when frontmatter name does not match the directory", async () => {
    const dir = await createTempSkillsDir()
    await mkdir(join(dir, "wrong-folder"))
    await writeFile(join(dir, "wrong-folder", "SKILL.md"), VALID_SKILL)

    const summary = await checkSkillsDirectory(dir)
    expect(summary.errorCount).toBeGreaterThan(0)
    expect(summary.results[0].errors.map(error => error.ruleId)).toContain("name-matches-folder")
  })

  it("allows xml-tags on vendored skills while still rejecting broken frontmatter", async () => {
    const dir = await createTempSkillsDir()
    await mkdir(join(dir, "vendored-ok"))
    await writeFile(
      join(dir, "vendored-ok", "SKILL.md"),
      `---
name: vendored-ok
description: Guide for <ViewTransition> animations. Use when animating transitions.
---

# Vendored Skill

Use transitions sparingly.
`
    )
    await mkdir(join(dir, "vendored-broken"))
    await writeFile(join(dir, "vendored-broken", "SKILL.md"), "# Broken vendored skill\n")

    const summary = await checkSkillsDirectory(dir, {
      vendoredSkills: new Set(["vendored-ok", "vendored-broken"]),
    })
    const okResult = summary.results.find(result => result.directory === "vendored-ok")
    const brokenResult = summary.results.find(result => result.directory === "vendored-broken")

    expect(okResult?.errors).toEqual([])
    expect(brokenResult?.errors.map(error => error.ruleId)).toContain("frontmatter-missing")
  })

  it("validates all skills in this repository", async () => {
    const repoRoot = fileURLToPath(new URL("../..", import.meta.url))
    const vendoredSkills = await readVendoredSkillNames(join(repoRoot, "skills-lock.json"))
    const summary = await checkSkillsDirectory(join(repoRoot, ".agents", "skills"), {
      vendoredSkills,
    })

    expect(summary.results.length).toBeGreaterThan(0)
    expect(summary.errorCount).toBe(0)
  })
})
