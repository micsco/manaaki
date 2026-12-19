export interface SkillFinding {
  ruleId: string
  severity: "error" | "warning" | "info" | "note"
  message: string
  fix: string
  line?: number
}

export interface SkillCheckResult {
  directory: string
  vendored: boolean
  score: number
  grade: string
  errors: SkillFinding[]
  warnings: SkillFinding[]
}

export interface SkillsCheckSummary {
  results: SkillCheckResult[]
  errorCount: number
  warningCount: number
}

export function readVendoredSkillNames(lockfilePath: string): Promise<Set<string>>

export function checkSkillsDirectory(
  skillsDir: string,
  options?: { vendoredSkills?: ReadonlySet<string> }
): Promise<SkillsCheckSummary>
