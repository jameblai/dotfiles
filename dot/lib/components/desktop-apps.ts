import { Effect, Option } from "effect"
import { complete } from "../component.ts"
import { HomeFiles } from "../home-files.ts"
import { Machine, systemPath } from "../machine.ts"
import { Processes } from "../processes.ts"
import { readLatestReleaseTag, unpackArchive } from "../release-downloads.ts"
import { installFromRpmRepository } from "../rpm-repositories.ts"
import { replaceSystemText } from "../system-files.ts"
import { installFromTerra } from "../terra-repository.ts"
import { defineToolComponent } from "../tool-component.ts"

// Apps the Brewfile covers on macOS, for a Fedora desktop.

/** Helium from its developers' COPR repository. The packages component upgrades it. */
export const helium = defineToolComponent({
  name: "helium",
  title: "Helium",
  target: "fedora-desktop",
  requirement: "optional",
  location: { program: "helium" },
  installer: installFromRpmRepository({
    // The name "dnf copr enable imput/helium" uses, so dnf copr can manage it too.
    file: "/etc/yum.repos.d/_copr:copr.fedorainfracloud.org:imput:helium.repo",
    text: [
      "[copr:copr.fedorainfracloud.org:imput:helium]",
      "name=Copr repo for helium owned by imput",
      "baseurl=https://download.copr.fedorainfracloud.org/results/imput/helium/fedora-$releasever-$basearch/",
      "type=rpm-md",
      "skip_if_unavailable=True",
      "gpgcheck=1",
      "gpgkey=https://download.copr.fedorainfracloud.org/results/imput/helium/pubkey.gpg",
      "repo_gpgcheck=0",
      "enabled=1",
      "enabled_metadata=1",
      ""
    ].join("\n"),
    packages: ["helium-bin"]
  })
})

const allowedBrowsersFile = "/etc/1password/custom_allowed_browsers"

// 1Password only connects to browsers it knows, and Helium is not one of them.
const allowHeliumIn1Password = Effect.gen(function*() {
  const machine = yield* Machine
  const files = yield* HomeFiles
  const text = Option.getOrElse(yield* files.readText(systemPath(machine, allowedBrowsersFile)), () => "")
  const browsers = text.split("\n").filter((line) => line.trim() !== "")
  if (!browsers.some((browser) => browser.trim() === "helium")) {
    yield* replaceSystemText(allowedBrowsersFile, `${[...browsers, "helium"].join("\n")}\n`)
  }
  return complete
})

/** 1Password from its own rpm repository. The packages component upgrades it. */
export const onePassword = defineToolComponent({
  name: "1password",
  title: "1Password",
  target: "fedora-desktop",
  requirement: "optional",
  location: { program: "1password" },
  installer: installFromRpmRepository({
    file: "/etc/yum.repos.d/1password.repo",
    text: [
      "[1password]",
      "name=1Password Stable Channel",
      "baseurl=https://downloads.1password.com/linux/rpm/stable/$basearch",
      "enabled=1",
      "gpgcheck=1",
      "repo_gpgcheck=1",
      "gpgkey=https://downloads.1password.com/linux/keys/1password.asc",
      ""
    ].join("\n"),
    packages: ["1password"]
  }),
  configure: allowHeliumIn1Password
})

/** Grok Bot from its own rpm repository. The packages component upgrades it. */
export const grokBot = defineToolComponent({
  name: "grok-bot",
  title: "Grok Bot",
  target: "fedora-desktop",
  requirement: "optional",
  location: { program: "grok-bot" },
  installer: installFromRpmRepository({
    // The package rewrites this file with the same settings.
    file: "/etc/yum.repos.d/grok-bot.repo",
    text: [
      "[grok-bot]",
      "name=Grok Bot",
      "baseurl=https://downloads.cursor.com/yumrepo/grok-bot",
      "enabled=1",
      "gpgcheck=1",
      "repo_gpgcheck=1",
      "gpgkey=https://downloads.cursor.com/keys/anysphere.asc",
      "skip_if_unavailable=1",
      ""
    ].join("\n"),
    packages: ["grok-bot"]
  })
})

/** Hex, voice dictation. Its rpm is unsigned and has no repository; its installer checks a signature. Updates itself. */
export const hex = defineToolComponent({
  name: "hex",
  title: "Hex",
  target: "fedora-desktop",
  requirement: "optional",
  location: { program: "hex" },
  // Hex pastes with wl-copy on Wayland.
  beforeInstall: Effect.gen(function*() {
    const processes = yield* Processes
    if (!(yield* processes.isInstalled("wl-copy"))) {
      yield* processes.run("sudo", ["dnf", "install", "-y", "wl-clipboard"])
    }
  }),
  installer: { url: "https://anoma.ly/hex/install-linux.sh", shell: "sh" }
})

/** Discord from Terra. The packages component upgrades it. */
export const discord = defineToolComponent({
  name: "discord",
  title: "Discord",
  target: "fedora-desktop",
  requirement: "optional",
  location: { program: "discord" },
  installer: installFromTerra("discord")
})

/** Spotify from Terra, whose launcher gets the app from Spotify's own apt repository and updates it. */
export const spotify = defineToolComponent({
  name: "spotify",
  title: "Spotify",
  target: "fedora-desktop",
  requirement: "optional",
  location: { program: "spotify-launcher" },
  installer: installFromTerra("spotify-launcher")
})

/** T3 Code's desktop app from Terra. The packages component upgrades it. The t3code component is its server. */
export const t3codeDesktop = defineToolComponent({
  name: "t3code-desktop",
  title: "T3 Code desktop",
  target: "fedora-desktop",
  requirement: "optional",
  location: { program: "t3code" },
  installer: installFromTerra("t3code")
})

/** Steam from RPM Fusion when its repository is on, as Fedora's installer offers, and otherwise from Terra. */
export const steam = defineToolComponent({
  name: "steam",
  title: "Steam",
  target: "fedora-desktop",
  requirement: "optional",
  location: { program: "steam" },
  installer: installFromTerra("steam")
})

/** Symbols Nerd Font from Terra, which gives terminals the icons other fonts lack. */
export const symbolsNerdFont = defineToolComponent({
  name: "symbols-nerd-font",
  title: "Symbols Nerd Font",
  target: "fedora-desktop",
  requirement: "optional",
  location: { systemPath: "/usr/share/fonts/nerd-fonts/NerdFontsSymbolsOnly/SymbolsNerdFont-Regular.ttf" },
  installer: installFromTerra("nerdfontssymbolsonly-nerd-fonts")
})

/** Dropbox from RPM Fusion, whose helper downloads the app. Dropbox's own rpm needs GNOME's file manager. */
export const dropbox = defineToolComponent({
  name: "dropbox",
  title: "Dropbox",
  target: "fedora-desktop",
  requirement: "optional",
  location: { program: "dropbox" },
  installer: installFromRpmRepository({
    file: "/etc/yum.repos.d/rpmfusion-dropbox.repo",
    text: [
      "[rpmfusion-dropbox]",
      "name=RPM Fusion for Fedora $releasever - Nonfree - only Dropbox",
      "metalink=https://mirrors.rpmfusion.org/metalink?repo=nonfree-fedora-$releasever&arch=$basearch",
      "includepkgs=dropbox",
      "type=rpm-md",
      "enabled=1",
      "gpgcheck=1",
      "gpgkey=file:///usr/share/distribution-gpg-keys/rpmfusion/RPM-GPG-KEY-rpmfusion-nonfree-fedora-$releasever",
      "skip_if_unavailable=1",
      ""
    ].join("\n"),
    packages: ["dropbox"]
  })
})

const yubicoReleases = "https://api.github.com/repos/Yubico/yubioath-flutter/releases/latest"
const yubicoDirectory = ".local/share/yubico-authenticator"

// The app is a window without a --version, so keep the release's tag beside it.
const yubicoTagFile = Effect.map(Machine, (machine) => `${machine.home}/${yubicoDirectory}/dot-release-tag`)

// Unpacks beside the old version and then swaps, so a failed download leaves the old one working.
const installYubicoAuthenticator = Effect.gen(function*() {
  const machine = yield* Machine
  const files = yield* HomeFiles
  const processes = yield* Processes
  const tag = yield* readLatestReleaseTag(yubicoReleases)
  const name = `yubico-authenticator-${tag}-linux-x64`
  const directory = `${machine.home}/${yubicoDirectory}`
  const staging = `${directory}-staging`
  yield* files.remove(staging)
  yield* unpackArchive(
    `https://github.com/Yubico/yubioath-flutter/releases/download/${tag}/${name}.tar.gz`,
    staging
  )
  yield* files.remove(directory)
  yield* processes.run("mv", [`${staging}/${name}`, directory])
  yield* files.remove(staging)
  // Writes the launcher entry, with the paths of the directory it is in.
  yield* files.ensureDirectory(`${machine.home}/.local/share/applications`)
  yield* processes.run("bash", [`${directory}/desktop_integration.sh`, "--install"])
  yield* files.replaceText(yield* yubicoTagFile, `${tag}\n`, { newFileMode: 0o644 })
})

/** Yubico Authenticator from its own releases, which do not update themselves. */
export const yubicoAuthenticator = defineToolComponent({
  name: "yubico-authenticator",
  title: "Yubico Authenticator",
  target: "fedora-desktop",
  requirement: "optional",
  location: { homePath: `${yubicoDirectory}/authenticator` },
  installer: installYubicoAuthenticator,
  updater: Effect.gen(function*() {
    const files = yield* HomeFiles
    const installed = Option.getOrElse(yield* files.readText(yield* yubicoTagFile), () => "").trim()
    if (installed !== (yield* readLatestReleaseTag(yubicoReleases))) yield* installYubicoAuthenticator
  })
})
