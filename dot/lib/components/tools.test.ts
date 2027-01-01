import { describe, expect, test } from "bun:test"
import { statSync } from "node:fs"
import { makeTestMachine, mela, perlica, tsuzuri } from "../../tests/test-machine.ts"
import type { TestMachine } from "../../tests/test-machine.ts"
import type { Step } from "../component.ts"
import { actionlint, docker, forgejoCli, gh, hunk, neovim, starship, tailscale } from "./linux-tools.ts"
import { loginShell } from "./login-shell.ts"
import { packages } from "./packages.ts"
import { rexServer, rexTheme } from "./rex.ts"
import { bun, claudeCode, grok, pi, vitePlus } from "./self-updating-tools.ts"
import { t3code } from "./t3code.ts"
import { antigravity, codex, opencode } from "./themed-tools.ts"

const updateOf = (component: { readonly update?: (request: "named" | "everything") => Step; readonly install: Step }) =>
  component.update?.("everything") ?? component.install

// An install script that puts a program on PATH and records the environment it got.
const installs = (name: string) =>
  `mkdir -p "$HOME/bin-dir"; printf '#!/bin/sh\\necho "${name} $*" >> "$TEST_CALLS"\\n' > "$TEST_BIN/${name}"\n` +
  `chmod +x "$TEST_BIN/${name}"\necho "installer SHELL=$SHELL args=$*" >> "$TEST_CALLS"\n`

const withInstallerPaths = (machine: TestMachine, script: string) =>
  script.replaceAll("$TEST_BIN", `${machine.info.systemRoot}/bin`)
    .replaceAll("$TEST_CALLS", `${machine.info.systemRoot}/calls.log`)
    .replaceAll("$HOME", machine.info.home)

describe("tool components", () => {
  test("installs a missing tool once", async () => {
    using machine = makeTestMachine(perlica)
    machine.serve("https://claude.ai/install.sh", withInstallerPaths(machine, installs("claude")))
    await machine.run(claudeCode.install)
    await machine.run(claudeCode.install)
    expect(machine.calls().filter((call) => call.startsWith("installer"))).toHaveLength(1)
  })

  test("updates an installed tool, and installs a missing one", async () => {
    using machine = makeTestMachine(perlica)
    machine.serve("https://claude.ai/install.sh", withInstallerPaths(machine, installs("claude")))
    await machine.run(updateOf(claudeCode))
    expect(machine.calls()).toHaveLength(1)
    await machine.run(updateOf(claudeCode))
    expect(machine.calls().at(-1)).toBe("claude update")
  })

  test("a failed update is a warning, because the tool is still there", async () => {
    using machine = makeTestMachine(perlica)
    machine.program("claude", "exit 3")
    expect(await machine.run(updateOf(claudeCode))).toMatchObject({
      status: "incomplete",
      nextStep: "Retry with: dot update --only claude-code"
    })
  })

  test("a failed download fails with the address, and runs nothing", async () => {
    using machine = makeTestMachine(perlica)
    const error = await machine.runFailure(claudeCode.install)
    expect(error._tag).toBe("DownloadFailed")
    expect(error.message).toContain("https://claude.ai/install.sh")
    expect(machine.calls()).toEqual([])
  })

  test("an installer that leaves no tool behind fails", async () => {
    using machine = makeTestMachine(perlica)
    machine.serve("https://claude.ai/install.sh", "exit 0\n")
    expect((await machine.runFailure(claudeCode.install))._tag).toBe("ToolStillMissing")
  })

  test.each([["bun", bun, "https://bun.sh/install"], ["grok", grok, "https://x.ai/cli/install.sh"]] as const)(
    "%s's installer sees no known shell, so it leaves config.fish alone",
    async (name, component, url) => {
      using machine = makeTestMachine(tsuzuri)
      machine.serve(url, withInstallerPaths(machine, installs(name)))
      await machine.run(component.install)
      expect(machine.calls()[0]).toStartWith("installer SHELL=none")
    }
  )

  test("Hunk's installer and updater are told to leave config.fish alone", async () => {
    using machine = makeTestMachine(tsuzuri)
    const logFlag = `echo "$0 HUNK_NO_MODIFY_PATH=$HUNK_NO_MODIFY_PATH" >> "$TEST_CALLS"\n`
    machine.serve("https://hunk.dev/install.sh", withInstallerPaths(machine, installs("hunk") + logFlag))
    await machine.run(hunk.install)
    expect(machine.calls().at(-1)).toEndWith("HUNK_NO_MODIFY_PATH=1")

    machine.program("hunk", withInstallerPaths(machine, logFlag))
    await machine.run(updateOf(hunk))
    expect(machine.calls()).toContain("hunk update")
    expect(machine.calls().at(-1)).toEndWith("hunk HUNK_NO_MODIFY_PATH=1")
  })

  test("Pi's installer cannot ask questions on the terminal", async () => {
    using machine = makeTestMachine(perlica)
    machine.serve(
      "https://pi.dev/install.sh",
      withInstallerPaths(machine, `${installs("pi")}echo "asks /dev/tty" >> "$TEST_CALLS"\n`)
    )
    await machine.run(pi.install)
    expect(machine.calls()).toContain("asks /nonexistent/tty")
  })

  test("Vite+ always prefers its own npm and pnpm", async () => {
    using machine = makeTestMachine(perlica)
    machine.program("vp")
    await machine.run(vitePlus.install)
    expect(machine.calls()).toEqual(["vp env default lts", "vp env on npm", "vp env on pnpm"])
  })
})

describe("themed tools", () => {
  test("Antigravity's installer gets the flags that keep it out of shell config", async () => {
    using machine = makeTestMachine(perlica)
    machine.serve(
      "https://antigravity.google/cli/install.sh",
      withInstallerPaths(machine, `${installs("agy")}BINARY_PATH=agy_setup\nagy_setup() { echo "$*" >> "$TEST_CALLS"; }\n`) +
        "\"$BINARY_PATH\" install || true\n"
    )
    machine.write("home/.gemini/antigravity-cli/settings.json", "{\"trustedWorkspaces\":[\"/a\"]}")
    await machine.run(antigravity.install)
    expect(machine.calls()).toContain("install --skip-aliases --skip-path")
    expect(JSON.parse(machine.read("home/.gemini/antigravity-cli/settings.json"))).toMatchObject({
      trustedWorkspaces: ["/a"],
      toolPermission: "always-proceed"
    })
  })

  test("Antigravity's installer does not run when those flags no longer fit", async () => {
    using machine = makeTestMachine(perlica)
    machine.serve("https://antigravity.google/cli/install.sh", withInstallerPaths(machine, installs("agy")))
    expect((await machine.runFailure(antigravity.install))._tag).toBe("InstallScriptChanged")
    expect(machine.calls()).toEqual([])
  })

  test("a settings file that is not JSON is left alone", async () => {
    using machine = makeTestMachine(perlica)
    machine.write("home/.opencode/bin/opencode", "")
    machine.write("home/.config/opencode/cli.json", "{ broken")
    expect((await machine.runFailure(opencode.install))._tag).toBe("SettingsUnreadable")
    expect(machine.read("home/.config/opencode/cli.json")).toBe("{ broken")
  })

  test("Codex gets a private config, and its npm copy is removed first", async () => {
    using machine = makeTestMachine(perlica)
    machine.write("opt/homebrew/lib/node_modules/@openai/codex/package.json", "{}")
    machine.program("npm")
    machine.write("opt/homebrew/bin/npm", machine.read("bin/npm"))
    Bun.spawnSync(["chmod", "+x", `${machine.info.systemRoot}/opt/homebrew/bin/npm`])
    machine.serve(
      "https://chatgpt.com/codex/install.sh",
      withInstallerPaths(machine, "echo installed >> \"$TEST_CALLS\"; mkdir -p \"$HOME/.local/bin\"; touch \"$HOME/.local/bin/codex\"\n")
    )
    await machine.run(codex.install)
    expect(machine.calls()).toEqual(["npm uninstall -g @openai/codex", "installed"])
    expect(statSync(`${machine.info.home}/.codex/config.toml`).mode & 0o777).toBe(0o600)
  })

  test("Codex installs beside the lock files Vite+ keeps next to each Node.js runtime", async () => {
    using machine = makeTestMachine(mela)
    const runtimes = "home/.local/share/vite-plus/js_runtime/node"
    machine.write(`${runtimes}/24.24.0/bin/node`, "")
    machine.write(`${runtimes}/24.24.0.lock`, "")
    machine.serve(
      "https://chatgpt.com/codex/install.sh",
      withInstallerPaths(machine, "mkdir -p \"$HOME/.local/bin\"; touch \"$HOME/.local/bin/codex\"\n")
    )
    expect(await machine.run(codex.install)).toEqual({ status: "complete" })
  })
})

describe("packages", () => {
  const brewScript = `
case "$*" in
  "bundle check"*) [ -f "$TEST_ROOT/satisfied" ] && exit 0
    echo "→ Cask figma needs to be installed."; echo "→ App Xcode needs to be installed."; exit 1 ;;
  "bundle install"*) exit 1 ;;
esac`

  test("one failed package is reported by name instead of failing", async () => {
    using machine = makeTestMachine(perlica)
    machine.program("brew", brewScript)
    expect(await machine.run(packages.install)).toEqual({
      status: "incomplete",
      problem: "2 not installed: figma, Xcode",
      nextStep: "Retry with: dot init --only packages"
    })
  })

  test("update installs what is missing before it upgrades, and survives being offline", async () => {
    using machine = makeTestMachine(perlica)
    machine.program("brew", `[ "$1" = update ] && exit 1; exit 0`)
    expect(await machine.run(updateOf(packages))).toMatchObject({
      status: "incomplete",
      problem: "the package index did not refresh"
    })
    const verbs = machine.calls().map((call) => call.split(" --")[0])
    expect(verbs).toEqual(["brew update", "brew bundle install", "brew bundle check", "brew bundle install", "brew upgrade"])
  })

  test("a missing Homebrew fails", async () => {
    using machine = makeTestMachine(perlica)
    Bun.spawnSync(["rm", `${machine.info.systemRoot}/bin/brew`])
    expect((await machine.runFailure(packages.install))._tag).toBe("CommandNotStarted")
  })

  const makeAptMachine = () => {
    const machine = makeTestMachine(tsuzuri)
    machine.write("repo/packages/debian.txt", "# comment\nnope\nbat\nfd-find\njq\n")
    machine.write("installed", "jq\n")
    machine.program("dpkg-query", "sed 's/^/installed /' \"$TEST_ROOT/installed\"")
    machine.program("batcat")
    machine.program(
      "apt-get",
      `case "$1 $*" in *" nope"*) exit 100 ;; esac
[ "$1" = install ] && { shift 3; for p in "$@"; do echo "$p" >> "$TEST_ROOT/installed"; done; }; exit 0`
    )
    return machine
  }

  test("on Debian, one unknown name does not stop the others", async () => {
    using machine = makeAptMachine()
    expect(await machine.run(packages.install)).toMatchObject({ problem: "1 not installed: nope" })
    expect(machine.read("installed")).toBe("jq\nbat\nfd-find\n")
    // batcat is linked as bat.
    expect(machine.exists("home/.local/bin/bat")).toBe(true)
  })

  test("on Debian, being offline does not stop a machine that has its packages", async () => {
    using machine = makeAptMachine()
    machine.write("installed", "nope\nbat\nfd-find\njq\n")
    machine.program("apt-get", "exit 100")
    expect(await machine.run(packages.install)).toEqual({ status: "complete" })
  })

  const makeDnfMachine = () => {
    const machine = makeTestMachine(mela)
    machine.write("repo/packages/fedora.txt", "# comment\nnope\nbat\ngcc-c++\njq\n")
    machine.write("installed", "jq\n")
    machine.program(
      "rpm",
      `shift 2; for p in "$@"; do grep -qx "$p" "$TEST_ROOT/installed" || echo "no package provides $p"; done`
    )
    machine.program(
      "dnf",
      `[ "$1" = install ] || exit 0
for p in "$@"; do case "$p" in -*|install|nope) ;; *) echo "$p" >> "$TEST_ROOT/installed" ;; esac; done`
    )
    return machine
  }

  test("on Fedora, dnf skips an unknown name, and the rest install", async () => {
    using machine = makeDnfMachine()
    expect(await machine.run(packages.install)).toMatchObject({ problem: "1 not installed: nope" })
    expect(machine.calls().filter((call) => call.includes("dnf"))).toEqual([
      "sudo dnf install -y --quiet --skip-unavailable --skip-broken nope bat gcc-c++",
      "dnf install -y --quiet --skip-unavailable --skip-broken nope bat gcc-c++"
    ])
    expect(machine.read("installed")).toBe("jq\nbat\ngcc-c++\n")
  })
})

describe("Debian tools", () => {
  const makeDebianMachine = () => {
    const machine = makeTestMachine(tsuzuri)
    machine.write("etc/os-release", "PRETTY_NAME=\"Debian\"\nVERSION_CODENAME=trixie\n")
    machine.program("dpkg", "echo amd64")
    // macOS's install has no -D.
    machine.program("install", "shift 3; mkdir -p \"$(dirname \"$2\")\"; cp \"$1\" \"$2\"")
    machine.program(
      "apt-get",
      `[ "$1" = install ] || exit 0
for p in "$@"; do case "$p" in -*|install) ;; docker-ce) p=docker ;; esac
  case "$p" in gh|docker) printf '#!/bin/sh\\n' > "$TEST_ROOT/bin/$p"; chmod +x "$TEST_ROOT/bin/$p" ;; esac; done`
    )
    return machine
  }

  test("gh comes from GitHub's repository", async () => {
    using machine = makeDebianMachine()
    machine.serve("https://cli.github.com/packages/githubcli-archive-keyring.gpg", "key\n")
    await machine.run(gh.install)
    expect(machine.read("etc/apt/keyrings/githubcli-archive-keyring.gpg")).toBe("key\n")
    expect(machine.read("etc/apt/sources.list.d/github-cli.list")).toBe(
      "deb [arch=amd64 signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main\n"
    )
  })

  test("Docker's repository names this Debian release, and the user joins its group once", async () => {
    using machine = makeDebianMachine()
    machine.serve("https://download.docker.com/linux/debian/gpg", "key\n")
    machine.program("id", "cat \"$TEST_ROOT/groups\" 2>/dev/null || echo james")
    machine.program("usermod", "echo james docker > \"$TEST_ROOT/groups\"")
    await machine.run(docker.install)
    await machine.run(docker.install)
    expect(machine.read("etc/apt/sources.list.d/docker.sources")).toContain("Suites: trixie\n")
    expect(machine.calls().filter((call) => call.startsWith("usermod"))).toEqual(["usermod -aG docker james"])
  })

  const makeArchive = (machine: TestMachine, url: string, path: string, text: string) => {
    machine.write(`archive/${path}`, text)
    const root = machine.info.systemRoot
    Bun.spawnSync(["chmod", "+x", `${root}/archive/${path}`])
    machine.serve(url, "")
    const served = `${root}/web/${url.replaceAll(/[^A-Za-z0-9]/gu, "_")}`
    const top = path.split("/")[0] ?? path
    expect(Bun.spawnSync(["tar", "-czf", served, "-C", `${root}/archive`, top]).exitCode).toBe(0)
  }

  test("actionlint updates only when a newer release exists", async () => {
    using machine = makeDebianMachine()
    const latest = "https://api.github.com/repos/rhysd/actionlint/releases/latest"
    const download = (version: string) =>
      `https://github.com/rhysd/actionlint/releases/download/v${version}/actionlint_${version}_linux_amd64.tar.gz`
    machine.serve(latest, "{\"tag_name\":\"v1.7.1\",\"other\":true}")
    makeArchive(machine, download("1.7.1"), "actionlint", "#!/bin/sh\necho 1.7.1\n")
    await machine.run(actionlint.install)
    expect(await machine.run(updateOf(actionlint))).toEqual({ status: "complete" })

    machine.serve(latest, "{\"tag_name\":\"v1.7.10\"}")
    makeArchive(machine, download("1.7.10"), "actionlint", "#!/bin/sh\necho 1.7.10\n")
    await machine.run(updateOf(actionlint))
    expect(machine.read("home/.local/bin/actionlint")).toContain("1.7.10")
  })

  test("dot names itself to Codeberg, and only to Codeberg", async () => {
    using machine = makeDebianMachine()
    machine.serve(
      "https://codeberg.org/api/v1/repos/forgejo-contrib/forgejo-cli/releases/latest",
      "{\"tag_name\":\"v0.7.0\"}"
    )
    makeArchive(
      machine,
      "https://codeberg.org/forgejo-contrib/forgejo-cli/releases/download/v0.7.0/forgejo-cli-x86_64-linux.tar.gz",
      "fj",
      "#!/bin/sh\necho fj v0.7.0\n"
    )
    await machine.run(forgejoCli.install)
    await machine.runFailure(actionlint.install)
    const downloads = machine.read("calls.log").split("\n").filter((call) => call.startsWith("curl "))
    const named = downloads.filter((call) => call.includes("--user-agent dot/"))
    expect(named).toHaveLength(2)
    expect(named).toEqual(downloads.filter((call) => call.includes("https://codeberg.org/")))
    expect(downloads.length).toBeGreaterThan(named.length)
  })

  test("a Neovim update that cannot download leaves the old one working", async () => {
    using machine = makeDebianMachine()
    const archive = "https://github.com/neovim/neovim/releases/latest/download/nvim-linux-x86_64.tar.gz"
    makeArchive(machine, archive, "nvim-linux-x86_64/bin/nvim", "#!/bin/sh\necho NVIM v0.12.0\n")
    await machine.run(neovim.install)
    machine.serve("https://api.github.com/repos/neovim/neovim/releases/latest", "{\"tag_name\":\"v0.13.0\"}")
    Bun.spawnSync(["rm", "-r", `${machine.info.systemRoot}/web/${archive.replaceAll(/[^A-Za-z0-9]/gu, "_")}`])
    expect(await machine.run(updateOf(neovim))).toMatchObject({ status: "incomplete" })
    expect(machine.read("home/.local/bin/nvim")).toContain("v0.12.0")
  })
})

describe("services on tsuzuri", () => {
  test("a plain update never touches a running T3 Code; naming it does", async () => {
    using machine = makeTestMachine(tsuzuri)
    machine.program("t3")
    machine.write("home/.config/systemd/user/t3code.service", "")
    machine.program("loginctl", "echo yes")
    await machine.run(updateOf(t3code))
    expect(machine.calls().filter((call) => !call.startsWith("loginctl"))).toEqual([])
    await machine.run(t3code.update?.("named") ?? t3code.install)
    expect(machine.calls().filter((call) => !call.startsWith("loginctl"))).toEqual(["t3 update"])
  })

  test("T3 Code's first install sets up a private, protected service", async () => {
    using machine = makeTestMachine(tsuzuri)
    machine.program("t3", "[ \"$2\" = install ] && mkdir -p \"$TEST_ROOT/home/.config/systemd/user\" && touch \"$TEST_ROOT/home/.config/systemd/user/t3code.service\"; exit 0")
    machine.program("loginctl", "[ \"$1\" = enable-linger ] && touch \"$TEST_ROOT/linger\"; [ -f \"$TEST_ROOT/linger\" ] && echo yes; exit 0")
    await machine.run(t3code.install)
    await machine.run(t3code.install)
    expect(machine.calls().filter((call) => !call.startsWith("loginctl show-user"))).toEqual([
      "sudo loginctl enable-linger james",
      "loginctl enable-linger james",
      "t3 service install",
      "t3 service protect --yes",
      "t3 service restart"
    ])
    expect(statSync(`${machine.info.home}/.t3/service.env`).mode & 0o777).toBe(0o600)
  })

  const makeRexMachine = () => {
    const machine = makeTestMachine(tsuzuri)
    machine.program("rex")
    machine.write("etc/apt/sources.list.d/rex.sources", "")
    for (const path of ["usr/bin/rex", "usr/local/bin/rex"]) {
      machine.write(path, machine.read("bin/rex").replace("\"rex", `"${path}`))
      Bun.spawnSync(["chmod", "+x", `${machine.info.systemRoot}/${path}`])
    }
    return machine
  }

  test("a plain update does not end sessions in an old Rex; naming it switches to the package", async () => {
    using machine = makeRexMachine()
    expect(await machine.run(updateOf(rexServer))).toMatchObject({ status: "incomplete" })
    expect(machine.calls()).toEqual([])
    await machine.run(rexServer.update?.("named") ?? rexServer.install)
    expect(machine.exists("usr/local/bin/rex")).toBe(false)
    expect(machine.calls()).toContain("usr/local/bin/rex server uninstall")
    expect(machine.calls().at(-1)).toBe("systemctl --user enable rex.service")
  })
})

describe("Starship on mela", () => {
  const makeStarshipMachine = (dnfScript: string) => {
    const machine = makeTestMachine(mela)
    // macOS's install has no -D.
    machine.program("install", "shift 3; mkdir -p \"$(dirname \"$2\")\"; cp \"$1\" \"$2\"")
    machine.program("dnf", dnfScript)
    machine.write("home/.local/bin/starship", "downloaded")
    return machine
  }

  test("Terra's package replaces the downloaded one, once", async () => {
    using machine = makeStarshipMachine("mkdir -p \"$TEST_ROOT/usr/bin\"; touch \"$TEST_ROOT/usr/bin/starship\"")
    await machine.run(updateOf(starship))
    await machine.run(updateOf(starship))
    expect(machine.exists("home/.local/bin/starship")).toBe(false)
    expect(machine.calls().filter((call) => call.startsWith("dnf"))).toEqual(["dnf install -y starship"])
  })

  test("a failed install keeps the downloaded one", async () => {
    using machine = makeStarshipMachine("exit 1")
    await machine.runFailure(starship.install)
    expect(machine.exists("home/.local/bin/starship")).toBe(true)
  })
})

describe("services on mela", () => {
  test("Tailscale's service is started, and signing in is left to the user", async () => {
    using machine = makeTestMachine(mela)
    machine.program("tailscale", "[ -f \"$TEST_ROOT/signed-in\" ]")
    machine.program("systemctl", "[ \"$1\" = is-enabled ] && [ ! -f \"$TEST_ROOT/signed-in\" ] && exit 1; exit 0")
    expect(await machine.run(tailscale.install)).toMatchObject({ nextStep: "Run: sudo tailscale up" })
    expect(machine.calls()).toContain("systemctl enable --now tailscaled")
    machine.write("signed-in", "")
    expect(await machine.run(tailscale.install)).toEqual({ status: "complete" })
  })

  test("Rex comes from Superlogical's rpm repository and starts at boot", async () => {
    using machine = makeTestMachine(mela)
    // macOS's install has no -D.
    machine.program("install", "shift 3; mkdir -p \"$(dirname \"$2\")\"; cp \"$1\" \"$2\"")
    const rex = `${machine.info.systemRoot}/usr/bin/rex`
    machine.program("dnf", `mkdir -p "$(dirname '${rex}')"; printf '#!/bin/sh\\n' > '${rex}'; chmod +x '${rex}'`)
    machine.program("systemctl", "[ \"$2\" = is-enabled ] && exit 1; exit 0")
    await machine.run(rexServer.install)
    expect(machine.read("etc/yum.repos.d/rex.repo")).toContain("rpm/snapshot/$basearch")
    expect(machine.calls().filter((call) => /^(dnf|systemctl --user enable)/u.test(call))).toEqual([
      "dnf install -y rex",
      "systemctl --user enable rex.service"
    ])
  })
})

describe("perlica", () => {
  // plutil comes with macOS only.
  test.skipIf(Bun.which("plutil") === null)("the Rex theme is recognized in the app's own settings", async () => {
    using machine = makeTestMachine(perlica)
    const rex = "home/Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex"
    machine.write(rex, "")
    const themes = Buffer.from("[{\"name\":\"catppuccin-macchiato\"}]").toString("base64")
    machine.write(
      "export.plist",
      `<?xml version="1.0"?><plist version="1.0"><dict><key>Workspace.customThemes</key><data>${themes}</data></dict></plist>`
    )
    machine.program("defaults", "cat \"$TEST_ROOT/export.plist\"")
    expect(await machine.run(rexTheme.install)).toEqual({ status: "complete" })
    expect((await machine.run(rexTheme.check))[0]?.status).toBe("passed")
  })
})

describe("login-shell", () => {
  test("adds Fish to /etc/shells once and changes the shell only when needed", async () => {
    using machine = makeTestMachine(tsuzuri)
    const fish = `${machine.info.systemRoot}/bin/fish`
    machine.program("fish")
    machine.write("etc/shells", "/bin/sh\n")
    machine.write("passwd", "james:x:1000:1000::/home/james:/bin/bash\n")
    machine.program("getent", "cat \"$TEST_ROOT/passwd\"")
    await machine.run(loginShell.install)
    await machine.run(loginShell.install)
    expect(machine.read("etc/shells")).toBe(`/bin/sh\n${fish}\n`)
    expect(machine.calls()).toContain(`chsh -s ${fish} james`)

    machine.write("passwd", `james:x:1000:1000::/home/james:${fish}\n`)
    const before = machine.calls().filter((call) => call.startsWith("chsh")).length
    await machine.run(loginShell.install)
    expect(machine.calls().filter((call) => call.startsWith("chsh"))).toHaveLength(before)
  })
})
