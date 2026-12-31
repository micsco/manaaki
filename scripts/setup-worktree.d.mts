export const DEFAULT_ENV_FILES: readonly string[]

export type SkippedEnvFileReason =
  | "same-directory"
  | "missing-source"
  | "not-a-file"
  | "existing-file"

export interface SkippedEnvFile {
  file: string
  reason: SkippedEnvFileReason
}

export interface LinkEnvFilesResult {
  linked: string[]
  skipped: SkippedEnvFile[]
}

export interface SetupWorktreeResult extends LinkEnvFilesResult {
  projectRoot: string | null
  worktreeRoot: string
}

export interface ResolveProjectRootOptions {
  env?: Readonly<Record<string, string | undefined>>
  readGitCommonDir?: (worktreeRoot: string) => string
}

export interface LinkEnvFilesOptions {
  projectRoot: string
  worktreeRoot: string
  files?: readonly string[]
}

export interface SetupWorktreeOptions {
  worktreeRoot?: string
  projectRoot?: string | null
  env?: Readonly<Record<string, string | undefined>>
  readGitCommonDir?: (worktreeRoot: string) => string
  files?: readonly string[]
  install?: (worktreeRoot: string) => Promise<void>
}

export function resolveProjectRoot(
  worktreeRoot: string,
  options?: ResolveProjectRootOptions
): string | null

export function linkEnvFiles(options: LinkEnvFilesOptions): Promise<LinkEnvFilesResult>

export function installDependencies(worktreeRoot: string): Promise<void>

export function setupWorktree(options?: SetupWorktreeOptions): Promise<SetupWorktreeResult>
