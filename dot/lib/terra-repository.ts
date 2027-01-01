import { installFromRpmRepository } from "./rpm-repositories.ts"

/**
 * Adds Terra, Fyra Labs' repository of packages Fedora lacks, and installs packages from it. The packages
 * component upgrades them.
 *
 * **Details**
 *
 * Terra's own terra-release package adds the same repository, but installs without a signature check. Terra
 * also builds packages that other repositories have, such as 1Password and Steam. Its priority is below their
 * default of 99, so dnf takes a package from Terra only when no other repository has it.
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
      "priority=100",
      ""
    ].join("\n"),
    packages
  })
