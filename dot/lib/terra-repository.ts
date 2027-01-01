import { installFromRpmRepository } from "./rpm-repositories.ts"

/**
 * Adds Terra, Fyra Labs' repository of packages Fedora lacks, and installs packages from it. The packages
 * component upgrades them.
 *
 * **Details**
 *
 * Terra's own terra-release package adds the same repository, but installs without a signature check. Terra
 * also has newer builds of a few packages from elsewhere, such as Steam, and dnf upgrades to those.
 */
export const installFromTerra = (...packages: ReadonlyArray<string>) =>
  installFromRpmRepository({
    file: "/etc/yum.repos.d/terra.repo",
    text: [
      "[terra]",
      "name=Terra $releasever",
      "metalink=https://tetsudou.fyralabs.com/metalink?repo=terra$releasever&arch=$basearch",
      "metadata_expire=6h",
      "type=rpm",
      "enabled=1",
      "gpgcheck=1",
      "gpgkey=https://repos.fyralabs.com/terra$releasever/key.asc",
      "skip_if_unavailable=1",
      ""
    ].join("\n"),
    packages
  })
