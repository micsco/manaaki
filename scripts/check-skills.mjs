import { readdir, readFile, stat } from "node:fs/promises"
import { join, posix, resolve } from "node:path"
import process from "node:process"
import { fileURLToPath, pathToFileURL } from "node:url"

import { skillNameOf, validateSkill } from "@skillland/validator"

const VENDORED_IGNORED_ERROR_RULES = new Set(["xml-tags"])

export async function readVendoredSkillNames(lockfilePath) {
  try {
    const raw = await readFile(lockfilePath, "utf8")
    const parsed = JSON.parse(raw)
    return new Set(Object.keys(parsed.skills ?? {}))
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return new Set()
    }
    throw error
  }
}

async function isDirectoryEntry(parentDir, entry) {
  if (entry.isDirectory()) return true
  if (!entry.isSymbolicLink()) return false
  try {
    return (await stat(join(parentDir, entry.name))).isDirectory()
  } catch {
    return false
  }
}

async function collectSiblingFiles(dir, mainFileName, prefix = "") {
  const files = {}
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue
    if (!prefix && entry.name === mainFileName) continue
    const fullPath = join(dir, entry.name)
    const relativePath = prefix ? posix.join(prefix, entry.name) : entry.name
    if (entry.isDirectory()) {
      Object.assign(files, await collectSiblingFiles(fullPath, mainFileName, relativePath))
    } else if (entry.isFile()) {
      files[relativePath] = await readFile(fullPath, "utf8")
    }
  }
  return files
}

async function loadSkillEntry(skillsDir, directory) {
  const skillPath = join(skillsDir, directory)
  const entries = await readdir(skillPath, { withFileTypes: true })
  const mainFile = entries.find(entry => entry.isFile() && entry.name.toLowerCase() === "skill.md")
  if (!mainFile) {
    return { directory, fileName: null, skillMd: null, files: {} }
  }
  const skillMd = await readFile(join(skillPath, mainFile.name), "utf8")
  const files = await collectSiblingFiles(skillPath, mainFile.name)
  return { directory, fileName: mainFile.name, skillMd, files }
}

export async function checkSkillsDirectory(skillsDir, options = {}) {
  const vendoredSkills = options.vendoredSkills ?? new Set()
  const dirEntries = await readdir(skillsDir, { withFileTypes: true })
  const directories = []
  for (const entry of dirEntries) {
    if (entry.name.startsWith(".")) continue
    if (await isDirectoryEntry(skillsDir, entry)) {
      directories.push(entry.name)
    }
  }
  directories.sort()

  const loaded = await Promise.all(
    directories.map(directory => loadSkillEntry(skillsDir, directory))
  )

  const skillIndex = loaded
    .filter(item => item.skillMd !== null)
    .map(item => ({
      name: skillNameOf(item.skillMd) || item.directory,
      path: item.directory,
    }))

  const results = loaded.map(item => {
    const vendored = vendoredSkills.has(item.directory)
    if (item.skillMd === null) {
      return {
        directory: item.directory,
        vendored,
        score: 0,
        grade: "F",
        errors: [
          {
            ruleId: "missing-skill-file",
            severity: "error",
            message: `Skill directory "${item.directory}" is missing SKILL.md`,
            fix: "Add a SKILL.md file with YAML frontmatter containing name and description.",
          },
        ],
        warnings: [],
      }
    }

    const report = validateSkill({
      skillMd: item.skillMd,
      folderName: item.directory,
      fileName: item.fileName,
      files: item.files,
      otherSkills: skillIndex.filter(other => other.path !== item.directory),
    })

    const errors = report.findings.filter(
      finding =>
        finding.severity === "error" &&
        !(vendored && VENDORED_IGNORED_ERROR_RULES.has(finding.ruleId))
    )
    const warnings = report.findings.filter(finding => finding.severity === "warning")

    return {
      directory: item.directory,
      vendored,
      score: report.score,
      grade: report.grade,
      errors,
      warnings,
    }
  })

  const errorCount = results.reduce((sum, result) => sum + result.errors.length, 0)
  const warningCount = results.reduce((sum, result) => sum + result.warnings.length, 0)

  return { results, errorCount, warningCount }
}

function formatFinding(directory, finding) {
  const location = finding.line ? `${directory}/SKILL.md:${finding.line}` : `${directory}/SKILL.md`
  return `  [${finding.ruleId}] ${location}: ${finding.message}\n    Fix: ${finding.fix}`
}

async function runCli() {
  const repoRoot = fileURLToPath(new URL("..", import.meta.url))
  const skillsDir = process.argv[2] ? resolve(process.argv[2]) : join(repoRoot, ".agents", "skills")
  const vendoredSkills = await readVendoredSkillNames(join(repoRoot, "skills-lock.json"))
  const { results, errorCount } = await checkSkillsDirectory(skillsDir, { vendoredSkills })

  for (const result of results) {
    const status = result.errors.length === 0 ? "PASS" : "FAIL"
    const tag = result.vendored ? " [vendored]" : ""
    console.log(`${status} ${result.directory}${tag} (${result.score}/100, grade ${result.grade})`)
    for (const error of result.errors) {
      console.error(formatFinding(result.directory, error))
    }
  }

  console.log(`\nChecked ${results.length} skill(s): ${errorCount} error(s).`)
  if (errorCount > 0) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await runCli()
}
