import { describe, expect, test } from "bun:test"
import { mkdirSync, readlinkSync, symlinkSync } from "node:fs"
import { makeTestMachine, perlica } from "../../tests/test-machine.ts"
import { skills } from "./skills.ts"

const makeSkillsMachine = () => {
  const machine = makeTestMachine(perlica)
  machine.write("repo/agents/skills/rex/SKILL.md", "ours\n")
  machine.write("repo/agents/skills/worktrees/SKILL.md", "worktrees\n")
  machine.write("repo/agents/skills/worktrees/scripts/wt", "wt\n")
  machine.write("repo/agents/skills/.trash/old/SKILL.md", "old\n")
  return machine
}

describe("skills", () => {
  test("links every skill for each agent, and can run again", async () => {
    using machine = makeSkillsMachine()
    await machine.run(skills.install)
    await machine.run(skills.install)
    for (const directory of [".agents/skills", ".gemini/config/skills", ".claude/skills"]) {
      expect(machine.read(`home/${directory}/rex/SKILL.md`)).toBe("ours\n")
    }
    expect(machine.read("home/.local/bin/wt")).toBe("wt\n")
    expect(machine.exists("home/.agents/skills/synced")).toBe(true)
    expect(machine.exists("home/.agents/skills/.trash")).toBe(false)
    expect((await machine.run(skills.check))[0]?.status).toBe("passed")
  })

  test("the repo's skill replaces a copy a tool installed", async () => {
    using machine = makeSkillsMachine()
    machine.write("home/.agents/skills/rex/SKILL.md", "theirs\n")
    await machine.run(skills.install)
    expect(readlinkSync(`${machine.info.home}/.agents/skills/rex`)).toBe(`${machine.info.repo}/agents/skills/rex`)
    expect(machine.read("repo/agents/skills/rex/SKILL.md")).toBe("ours\n")
  })

  test("removes links to deleted skills, and leaves everything else alone", async () => {
    using machine = makeSkillsMachine()
    const directory = `${machine.info.home}/.agents/skills`
    machine.write("home/.agents/skills/mine/SKILL.md", "mine\n")
    symlinkSync(`${machine.info.repo}/agents/skills/deleted`, `${directory}/deleted`)
    symlinkSync("/somewhere/else", `${directory}/foreign`)
    await machine.run(skills.install)
    expect(() => readlinkSync(`${directory}/deleted`)).toThrow()
    expect(readlinkSync(`${directory}/foreign`)).toBe("/somewhere/else")
    expect(machine.read("home/.agents/skills/mine/SKILL.md")).toBe("mine\n")
  })

  test("does not replace a real ~/.claude/skills directory", async () => {
    using machine = makeSkillsMachine()
    mkdirSync(`${machine.info.home}/.claude/skills/personal`, { recursive: true })
    expect((await machine.runFailure(skills.install))._tag).toBe("LinkBlockedByDirectory")
    expect(machine.exists("home/.claude/skills/personal")).toBe(true)
  })

  test("the check reports missing links", async () => {
    using machine = makeSkillsMachine()
    expect((await machine.run(skills.check))[0]?.status).toBe("attention")
  })
})
