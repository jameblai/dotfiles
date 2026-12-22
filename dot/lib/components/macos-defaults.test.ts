import { describe, expect, test } from "bun:test"
import { makeTestMachine, perlica } from "../../tests/test-machine.ts"
import { macosDefaults } from "./macos-defaults.ts"

// Keeps each setting in a file and prints booleans as 1 and 0, like the real command.
const defaultsScript = `
file="$TEST_ROOT/defaults/$2.$3"
case "$1" in
  read) cat "$file" 2>/dev/null || exit 1 ;;
  write)
    [ -f "$TEST_ROOT/managed" ] && exit 0
    mkdir -p "$TEST_ROOT/defaults"
    case "$4 $5" in "-bool true") echo 1 ;; "-bool false") echo 0 ;; *) echo "$5" ;; esac > "$file" ;;
esac
`

const makeDefaultsMachine = (settings: string) => {
  const machine = makeTestMachine(perlica)
  machine.program("defaults", defaultsScript)
  machine.write("repo/macos/defaults.conf", settings)
  return machine
}

const changes = (calls: ReadonlyArray<string>) => calls.filter((call) => !call.startsWith("defaults read"))

describe("macos-defaults", () => {
  test("writes only settings that differ, and restarts only their app", async () => {
    using machine = makeDefaultsMachine(
      "# Dock\ncom.apple.dock autohide bool true\ncom.apple.dock tilesize int 64\ncom.apple.finder ShowPathbar bool true\n"
    )
    machine.write("defaults/com.apple.finder.ShowPathbar", "1\n")
    machine.write("defaults/com.apple.dock.tilesize", "64\n")
    expect(await machine.run(macosDefaults.install)).toEqual({ status: "complete" })
    expect(changes(machine.calls())).toEqual([
      "defaults write com.apple.dock autohide -bool true",
      "killall Dock"
    ])
  })

  test("a second run writes and restarts nothing", async () => {
    using machine = makeDefaultsMachine("com.apple.dock autohide bool true\n")
    await machine.run(macosDefaults.install)
    const afterFirst = changes(machine.calls()).length
    await machine.run(macosDefaults.install)
    expect(changes(machine.calls()).length).toBe(afterFirst)
    expect((await machine.run(macosDefaults.check)).map((result) => result.status)).toEqual(["passed", "passed"])
  })

  test("reports a value that a management profile keeps", async () => {
    using machine = makeDefaultsMachine("com.apple.dock autohide bool true\n")
    machine.write("managed", "")
    expect(await machine.run(macosDefaults.install)).toMatchObject({
      status: "incomplete",
      problem: "macOS kept its own value for com.apple.dock autohide"
    })
  })

  test("reports a line it cannot read, and still applies the others", async () => {
    using machine = makeDefaultsMachine("com.apple.dock autohide bool maybe\ncom.apple.dock tilesize int 64\n")
    expect(await machine.run(macosDefaults.install)).toMatchObject({ status: "incomplete" })
    expect(machine.read("defaults/com.apple.dock.tilesize")).toBe("64\n")
  })
})
