import { Effect, Option } from "effect"
import { attention, checkThat, complete, defineComponent } from "../component.ts"
import { HomeFiles } from "../home-files.ts"
import { Machine } from "../machine.ts"

interface SkillLink {
  readonly target: string
  readonly path: string
}

const skillsDirectories = Effect.map(Machine, (machine) => [
  `${machine.home}/.agents/skills`,
  // Antigravity discovers global skills here.
  `${machine.home}/.gemini/config/skills`
])

// Codex follows symlinked skill directories but ignores symlinked SKILL.md files,
// so link each directory rather than stowing individual files.
const skillLinks = Effect.gen(function*() {
  const machine = yield* Machine
  const files = yield* HomeFiles
  const source = `${machine.repo}/agents/skills`
  const names: Array<string> = []
  for (const name of yield* files.listDirectory(source)) {
    if (yield* files.exists(`${source}/${name}/SKILL.md`)) names.push(name)
  }
  const perSkill = (yield* skillsDirectories).flatMap((directory) =>
    names.map((name): SkillLink => ({ target: `${source}/${name}`, path: `${directory}/${name}` }))
  )
  return { source, perSkill }
})

// Links with one fixed place: Claude Code reads the whole directory, and skills synced
// from the Claude app land in agents/skills/synced through it, so other agents need that too.
const fixedLinks = Effect.map(Machine, (machine): ReadonlyArray<SkillLink> => [
  { target: `${machine.repo}/agents/skills`, path: `${machine.home}/.claude/skills` },
  { target: `${machine.repo}/agents/skills/synced`, path: `${machine.home}/.agents/skills/synced` },
  { target: `${machine.repo}/agents/skills/worktrees/scripts/wt`, path: `${machine.home}/.local/bin/wt` }
])

// Drops links to skills that were removed from the repo or moved.
const removeStaleLinks = Effect.gen(function*() {
  const machine = yield* Machine
  const files = yield* HomeFiles
  for (const directory of yield* skillsDirectories) {
    for (const name of yield* files.listDirectory(directory)) {
      const path = `${directory}/${name}`
      const target = yield* files.linkTarget(path)
      if (Option.isNone(target) || !target.value.startsWith(`${machine.repo}/`)) continue
      if (!(yield* files.exists(path))) yield* files.remove(path)
    }
  }
})

/** Agent skills in agents/skills, linked where Claude Code, Codex, Pi and Antigravity look. */
export const skills = defineComponent({
  name: "skills",
  title: "Agent skills",
  target: "all",
  requirement: "optional",
  install: Effect.gen(function*() {
    const files = yield* HomeFiles
    const { source, perSkill } = yield* skillLinks
    // Gitignored, so it does not exist where nothing has synced yet.
    yield* files.ensureDirectory(`${source}/synced`)
    yield* removeStaleLinks
    for (const { target, path } of perSkill) {
      // A tool such as `rex skill` may have installed its own copy of a skill the repo
      // ships. The repo's version wins.
      if ((yield* files.kindOf(path)) === "directory") yield* files.remove(path)
      yield* files.link(target, path)
    }
    for (const { target, path } of yield* fixedLinks) yield* files.link(target, path)
    return complete
  }),
  check: Effect.gen(function*() {
    const files = yield* HomeFiles
    const { perSkill } = yield* skillLinks
    const wrong: Array<string> = []
    for (const { target, path } of [...perSkill, ...(yield* fixedLinks)]) {
      if (!Option.contains(yield* files.linkTarget(path), target)) wrong.push(path)
    }
    return [
      checkThat(
        wrong.length === 0,
        "Every skill is linked",
        attention(`${wrong.length} skill links are missing or wrong, first ${wrong[0]}`, "Run: dot init --only skills")
      )
    ]
  })
})
