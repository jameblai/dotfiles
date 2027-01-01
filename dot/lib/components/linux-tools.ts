import { Effect } from "effect"
import { installFromAptRepository } from "../apt-repositories.ts"
import type { AptRepository } from "../apt-repositories.ts"
import { complete, incomplete } from "../component.ts"
import { HomeFiles } from "../home-files.ts"
import { Machine } from "../machine.ts"
import { Processes } from "../processes.ts"
import { readLatestReleaseTag, unpackArchive } from "../release-downloads.ts"
import { installFromRpmRepository } from "../rpm-repositories.ts"
import { installFromTerra } from "../terra-repository.ts"
import { defineToolComponent } from "../tool-component.ts"

// Tools the Brewfile covers on macOS, but that Debian or Fedora lack or ship too old.

const githubCliRepository: AptRepository = {
  name: "GitHub CLI",
  keyUrl: "https://cli.github.com/packages/githubcli-archive-keyring.gpg",
  keyFile: "/etc/apt/keyrings/githubcli-archive-keyring.gpg",
  sourceFile: "/etc/apt/sources.list.d/github-cli.list",
  source: ({ architecture }) =>
    `deb [arch=${architecture} signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] ` +
    "https://cli.github.com/packages stable main\n",
  packages: ["gh"]
}

/** GitHub CLI from GitHub's apt repository. Fedora's own is new enough. The packages component upgrades it. */
export const gh = defineToolComponent({
  name: "gh",
  title: "GitHub CLI",
  target: "debian",
  requirement: "optional",
  location: { program: "gh" },
  installer: installFromAptRepository(githubCliRepository)
})

const dockerRepository: AptRepository = {
  name: "Docker",
  keyUrl: "https://download.docker.com/linux/debian/gpg",
  keyFile: "/etc/apt/keyrings/docker.asc",
  sourceFile: "/etc/apt/sources.list.d/docker.sources",
  source: ({ architecture, codename }) =>
    [
      "Types: deb",
      "URIs: https://download.docker.com/linux/debian",
      `Suites: ${codename}`,
      "Components: stable",
      `Architectures: ${architecture}`,
      "Signed-By: /etc/apt/keyrings/docker.asc",
      ""
    ].join("\n"),
  packages: ["docker-ce", "docker-ce-cli", "containerd.io", "docker-buildx-plugin", "docker-compose-plugin"]
}

/** Docker from Docker's apt repository. The packages component upgrades it. */
export const docker = defineToolComponent({
  name: "docker",
  title: "Docker",
  target: "debian",
  requirement: "optional",
  location: { program: "docker" },
  installer: installFromAptRepository(dockerRepository),
  // Run docker without sudo. Takes effect at the next login.
  configure: Effect.gen(function*() {
    const machine = yield* Machine
    const processes = yield* Processes
    const groups = yield* processes.capture("id", ["-nG", machine.user])
    if (!groups.stdout.trim().split(/\s+/u).includes("docker")) {
      yield* processes.run("sudo", ["usermod", "-aG", "docker", machine.user])
    }
    return complete
  })
})

const neovimDirectory = "nvim-linux-x86_64"

// Unpacks beside the old version and then swaps, so a failed download leaves the old one working.
const installNeovim = Effect.gen(function*() {
  const machine = yield* Machine
  const files = yield* HomeFiles
  const processes = yield* Processes
  const local = `${machine.home}/.local`
  const staging = `${local}/nvim-staging`
  yield* files.remove(staging)
  yield* unpackArchive(
    `https://github.com/neovim/neovim/releases/latest/download/${neovimDirectory}.tar.gz`,
    staging
  )
  yield* files.remove(`${local}/${neovimDirectory}`)
  yield* processes.run("mv", [`${staging}/${neovimDirectory}`, `${local}/${neovimDirectory}`])
  yield* files.remove(staging)
  yield* files.link(`${local}/${neovimDirectory}/bin/nvim`, `${local}/bin/nvim`)
})

const forgejoCliReleases = "https://codeberg.org/api/v1/repos/forgejo-contrib/forgejo-cli/releases/latest"

const installForgejoCli = Effect.gen(function*() {
  const machine = yield* Machine
  // Codeberg has no latest/download redirect, so ask the API for the tag.
  const tag = yield* readLatestReleaseTag(forgejoCliReleases)
  yield* unpackArchive(
    `https://codeberg.org/forgejo-contrib/forgejo-cli/releases/download/${tag}/forgejo-cli-x86_64-linux.tar.gz`,
    `${machine.home}/.local/bin`,
    ["fj"]
  )
})

const actionlintReleases = "https://api.github.com/repos/rhysd/actionlint/releases/latest"

const installActionlint = Effect.gen(function*() {
  const machine = yield* Machine
  // The asset name includes the version, so ask the API for the tag.
  const tag = yield* readLatestReleaseTag(actionlintReleases)
  yield* unpackArchive(
    `https://github.com/rhysd/actionlint/releases/download/${tag}/actionlint_${tag.replace(/^v/u, "")}_linux_amd64.tar.gz`,
    `${machine.home}/.local/bin`,
    ["actionlint"]
  )
})

// These tools have no updater of their own, so compare the version they print with the newest tag.
const updateFromRelease = <E, R>(
  release: { readonly url: string; readonly program: string; readonly versionArgs: ReadonlyArray<string> },
  install: Effect.Effect<void, E, R>
) =>
  Effect.gen(function*() {
    const processes = yield* Processes
    const tag = yield* readLatestReleaseTag(release.url)
    const installed = yield* processes.capture(release.program, release.versionArgs)
    const versions: ReadonlyArray<string> = installed.stdout.match(/\d+(?:\.\d+)+/gu) ?? []
    if (!versions.includes(tag.replace(/^v/u, ""))) yield* install
  })

/** Neovim from its own releases, because init.lua needs 0.11 or later. Fedora's own is new enough. */
export const neovim = defineToolComponent({
  name: "neovim",
  title: "Neovim",
  target: "debian",
  requirement: "optional",
  location: { program: "nvim" },
  installer: installNeovim,
  updater: updateFromRelease({
    url: "https://api.github.com/repos/neovim/neovim/releases/latest",
    program: "nvim",
    versionArgs: ["--version"]
  }, installNeovim)
})

/** Forgejo CLI from its own releases. */
export const forgejoCli = defineToolComponent({
  name: "forgejo-cli",
  title: "Forgejo CLI",
  target: "linux",
  requirement: "optional",
  location: { program: "fj" },
  installer: installForgejoCli,
  updater: updateFromRelease({ url: forgejoCliReleases, program: "fj", versionArgs: ["version"] }, installForgejoCli)
})

/** actionlint from its own releases. */
export const actionlint = defineToolComponent({
  name: "actionlint",
  title: "actionlint",
  target: "linux",
  requirement: "optional",
  location: { program: "actionlint" },
  installer: installActionlint,
  updater: updateFromRelease(
    { url: actionlintReleases, program: "actionlint", versionArgs: ["--version"] },
    installActionlint
  )
})

/** uv, the Python package manager. */
export const uv = defineToolComponent({
  name: "uv",
  title: "uv",
  target: "linux",
  requirement: "optional",
  location: { program: "uv" },
  installer: { url: "https://astral.sh/uv/install.sh", shell: "sh", env: { UV_NO_MODIFY_PATH: "1" } },
  updater: { program: "uv", args: ["self", "update"], env: { UV_NO_MODIFY_PATH: "1" } }
})

/** basedpyright from PyPI. */
export const basedpyright = defineToolComponent({
  name: "basedpyright",
  title: "basedpyright",
  target: "linux",
  requirement: "optional",
  location: { program: "basedpyright" },
  installer: Effect.flatMap(Processes, (processes) => processes.run("uv", ["tool", "install", "basedpyright"])),
  updater: { program: "uv", args: ["tool", "upgrade", "basedpyright"] }
})

/** Hunk, the diff viewer. */
export const hunk = defineToolComponent({
  name: "hunk",
  title: "Hunk",
  target: "linux",
  requirement: "optional",
  location: { program: "hunk" },
  installer: { url: "https://hunk.dev/install.sh", shell: "sh", env: { HUNK_NO_MODIFY_PATH: "1" } },
  // `hunk update` reruns the install script.
  updater: { program: "hunk", args: ["update"], env: { HUNK_NO_MODIFY_PATH: "1" } }
})

// Starship's own installer put it here before, where it would hide the package.
const removeDownloadedStarship = Effect.gen(function*() {
  const machine = yield* Machine
  const files = yield* HomeFiles
  yield* files.remove(`${machine.home}/.local/bin/starship`)
})

/** Starship, the prompt, from Terra, because Fedora does not package it. The packages component upgrades it. */
export const starship = defineToolComponent({
  name: "starship",
  title: "Starship",
  target: "fedora",
  requirement: "optional",
  location: { systemPath: "/usr/bin/starship" },
  installer: Effect.andThen(installFromTerra("starship"), removeDownloadedStarship)
})

/** Tailscale from its own rpm repository. The packages component upgrades it. Rex and T3 Code are reached through it. */
export const tailscale = defineToolComponent({
  name: "tailscale",
  title: "Tailscale",
  target: "fedora",
  requirement: "optional",
  location: { program: "tailscale" },
  installer: installFromRpmRepository({
    file: "/etc/yum.repos.d/tailscale.repo",
    text: [
      "[tailscale-stable]",
      "name=Tailscale stable",
      "baseurl=https://pkgs.tailscale.com/stable/fedora/$basearch",
      "enabled=1",
      "type=rpm",
      "repo_gpgcheck=1",
      "gpgcheck=1",
      "gpgkey=https://pkgs.tailscale.com/stable/fedora/repo.gpg",
      ""
    ].join("\n"),
    packages: ["tailscale"]
  }),
  configure: Effect.gen(function*() {
    const processes = yield* Processes
    const enabled = yield* processes.capture("systemctl", ["is-enabled", "tailscaled"])
    if (enabled.exitCode !== 0) yield* processes.run("sudo", ["systemctl", "enable", "--now", "tailscaled"])
    // Exits 1 when signed out or stopped. Signing in needs a browser, so leave it to the user.
    const status = yield* processes.capture("tailscale", ["status"])
    return status.exitCode === 0 ? complete : incomplete("Tailscale is not connected", "Run: sudo tailscale up")
  })
})
