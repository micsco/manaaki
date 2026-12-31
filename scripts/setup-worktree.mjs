import { execFileSync, spawn } from "node:child_process"
import { lstat, rm, stat, symlink } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import process from "node:process"
import { fileURLToPath, pathToFileURL } from "node:url"

export const DEFAULT_ENV_FILES = [".env", ".env.local"]

const FORWARDED_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"]

function isNotFoundError(error) {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "ENOENT")
}

function defaultReadGitCommonDir(worktreeRoot) {
  return execFileSync("git", ["rev-parse", "--git-common-dir"], {
    cwd: worktreeRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim()
}

export function resolveProjectRoot(worktreeRoot, options = {}) {
  const env = options.env ?? process.env
  const fromEnv = env.T3CODE_PROJECT_ROOT?.trim()
  if (fromEnv) return resolve(fromEnv)

  const readGitCommonDir = options.readGitCommonDir ?? defaultReadGitCommonDir
  try {
    const commonDir = readGitCommonDir(worktreeRoot)?.trim()
    if (!commonDir) return null
    return dirname(resolve(worktreeRoot, commonDir))
  } catch {
    return null
  }
}

async function readExistingEntry(path) {
  try {
    return await lstat(path)
  } catch (error) {
    if (isNotFoundError(error)) return null
    throw error
  }
}

export async function linkEnvFiles({ projectRoot, worktreeRoot, files = DEFAULT_ENV_FILES }) {
  const resolvedProjectRoot = resolve(projectRoot)
  const resolvedWorktreeRoot = resolve(worktreeRoot)

  if (resolvedProjectRoot === resolvedWorktreeRoot) {
    return {
      linked: [],
      skipped: files.map(file => ({ file, reason: "same-directory" })),
    }
  }

  const linked = []
  const skipped = []

  for (const file of files) {
    const source = join(resolvedProjectRoot, file)
    const target = join(resolvedWorktreeRoot, file)

    let sourceStat
    try {
      sourceStat = await stat(source)
    } catch (error) {
      if (isNotFoundError(error)) {
        skipped.push({ file, reason: "missing-source" })
        continue
      }
      throw error
    }

    if (!sourceStat.isFile()) {
      skipped.push({ file, reason: "not-a-file" })
      continue
    }

    const existing = await readExistingEntry(target)
    if (existing && !existing.isSymbolicLink()) {
      skipped.push({ file, reason: "existing-file" })
      continue
    }

    if (existing) {
      await rm(target)
    }

    await symlink(source, target)
    linked.push(file)
  }

  return { linked, skipped }
}

export function installDependencies(worktreeRoot) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn("pnpm", ["install", "--frozen-lockfile", "--prefer-offline"], {
      cwd: worktreeRoot,
      shell: process.platform === "win32",
      stdio: ["ignore", "inherit", "inherit"],
    })

    const signalHandlers = FORWARDED_SIGNALS.map(signal => {
      const handler = () => {
        child.kill(signal)
      }
      process.on(signal, handler)
      return [signal, handler]
    })

    const cleanup = () => {
      for (const [signal, handler] of signalHandlers) {
        process.removeListener(signal, handler)
      }
    }

    child.once("error", error => {
      cleanup()
      rejectPromise(new Error(`Failed to run pnpm install: ${error.message}`, { cause: error }))
    })

    child.once("close", (code, signal) => {
      cleanup()
      if (code === 0) {
        resolvePromise()
        return
      }
      const detail = signal ? `signal ${signal}` : `exit code ${code}`
      rejectPromise(new Error(`pnpm install failed with ${detail}`))
    })
  })
}

export async function setupWorktree(options = {}) {
  const worktreeRoot = resolve(
    options.worktreeRoot ??
      process.env.T3CODE_WORKTREE_PATH ??
      fileURLToPath(new URL("..", import.meta.url))
  )
  const projectRoot =
    options.projectRoot !== undefined
      ? options.projectRoot
      : resolveProjectRoot(worktreeRoot, {
          env: options.env,
          readGitCommonDir: options.readGitCommonDir,
        })

  const envResult = projectRoot
    ? await linkEnvFiles({ projectRoot, worktreeRoot, files: options.files })
    : { linked: [], skipped: [] }

  const install = options.install ?? installDependencies
  await install(worktreeRoot)

  return {
    projectRoot,
    worktreeRoot,
    ...envResult,
  }
}

async function runCli() {
  const result = await setupWorktree()
  if (!result.projectRoot) {
    console.warn("Could not resolve main project root; skipped env file linking.")
  } else if (result.linked.length > 0) {
    console.log(`Linked env file(s): ${result.linked.join(", ")}`)
  }
  console.log("Worktree setup complete.")
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runCli().catch(error => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  })
}
