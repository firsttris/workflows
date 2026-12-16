<div align="center">

<h1>workflows</h1>

**Build, release and keep up to date: once, for every project.**

Shared GitHub Actions workflows, composite actions, Renovate settings, checks and templates for the projects of
[firsttris](https://github.com/firsttris) and the [Speicherstadt](https://github.com/Speicherstadt). Each project
keeps its own CI and calls these for everything that is the same everywhere.

[![Lint](https://github.com/firsttris/workflows/actions/workflows/lint.yml/badge.svg)](https://github.com/firsttris/workflows/actions/workflows/lint.yml)
[![Tag: v1](https://img.shields.io/badge/tag-v1-3a9a83?logo=github)](#versions)
[![Renovate preset](https://img.shields.io/badge/Renovate-shared%20preset-1a1f6c?logo=renovatebot&logoColor=white)](#renovate-in-every-project)

[Why?](#why-workflows) •
[What's inside](#whats-inside) •
[Quick start](#quick-start) •
[FAQ](#faq) •
[Reference](#reference) •
[Development](#development)

</div>

## Why workflows?

**The same release, the same checks and the same updates in every project, maintained in one place.**

Building a multi-arch image, raising the version, creating the GitHub release, taking screenshots for the README,
keeping dependencies current: every project needs the same steps, and copies drift apart. Here each step exists once,
tested, and every project calls it with a pinned tag.

**For whom?** Every project of firsttris and the Speicherstadt, whatever it is written in: Bun, Node, Go, Rust,
ESPHome or Python. How the Speicherstadt projects work together (pull request rules, board, skills) lives in the
[Werkbank](https://github.com/Speicherstadt/werkbank); code the apps share at runtime lives in
[Bausteine](https://github.com/Speicherstadt/bausteine).

- **One release scheme everywhere:** tag `vX.Y.Z`, image, GitHub release, done; release candidates and `edge` builds included
- **Native ARM builds:** `arm64` on GitHub's ARM runner, far faster than emulation
- **Updates without noise:** one Renovate pull request a month, merged by itself when CI is green; majors on request
- **Pinned, not floating:** callers use `@v1`, a breaking change gets `v2`

## What's inside

| Part | What it does |
|---|---|
| 🐳 [Docker release](#docker-release) | Multi-arch image to Docker Hub (and GHCR), Docker Hub description from the README, GitHub release |
| 🧪 [Tested on main](#tested-on-main) | Tells a release whether the commit already passed CI on `main` |
| 🔨 [Docker build for the CI](#docker-build-for-the-ci) · [apt install](#apt-install) | Composite actions for the image check and cached Ubuntu packages |
| 🔢 [Bump version](#bump-version) | Raises the version from a button in Actions and pushes the tag |
| 🏷️ [GitHub release](#github-release) | GitHub release for projects without an image |
| 🧩 [Browser extension stores](#browser-extension-stores) · [VS Code extension publish](#vs-code-extension-publish) | Publishes to the Chrome, Firefox and Edge stores and to the VS Code Marketplace and Open VSX |
| 📸 [Screenshots](#screenshots) · [Playwright image and commit changes](#actions-playwright-image-and-commit-changes) | Screenshots for README and docs, committed back by the workflow |
| ♻️ [Renovate](#renovate-in-every-project) | The shared preset `renovate/default.json5` every project extends |
| 📏 [Checks](#checks) | File size, function length, import cycles, i18n, pages and PR rules as one CLI |
| 📄 [Templates](#templates-claudemd-and-readme) · [Tech stack](#tech-stack) · [Licenses](#licenses) | `CLAUDE.md` and README templates, the preferred technologies, which license a project gets |

Conventions every project follows: [Releases](#releases-in-every-project), [CI](#ci-in-every-project) and the
[README footer](#readme-footer-in-every-project).

## Quick start

A project's release workflow calls its own CI first, then the shared workflow, pinned to `@v1`:

```yaml
jobs:
  checks:
    uses: ./.github/workflows/ci.yml
  docker:
    needs: checks
    uses: firsttris/workflows/.github/workflows/docker-release.yml@v1
    with:
      image: tristanteu/namarr
    secrets: inherit
```

Renovate takes the shared settings with one line in `.github/renovate.json5`:

```json5
{ extends: ["github>firsttris/workflows//renovate/default.json5"] }
```

All inputs, secrets and examples are in the [Reference](#reference) below.

> [!IMPORTANT]
> Pin `@v1`, never `@main`. `main` changes with every merge; `v1` only moves after a compatible change, see
> [Versions](#versions).

## FAQ

<details>
<summary><b>Why does this live under firsttris and not in the Speicherstadt?</b></summary>

Because projects outside the Speicherstadt use it too (namarr, prefixr, the VS Code extensions and others). The
Speicherstadt projects call it like any other project.
</details>

<details>
<summary><b>What belongs here, and what in the Werkbank?</b></summary>

Here: how things are built, released and kept up to date, the same for any project. In the
[Werkbank](https://github.com/Speicherstadt/werkbank): how the Speicherstadt works together, such as pull request
rules, the board, `/übernehmen` and the skills for agents.
</details>

<details>
<summary><b>Why does Renovate merge by itself?</b></summary>

Only minor and patch updates, only once CI is green, and only once a month. Majors wait in the Dependency Dashboard
until someone ticks them; a project's own rules for what it builds on (an engine, Bun, Tauri) never merge by
themselves. A project without CI turns automerge off. Details: [Renovate in every project](#renovate-in-every-project).
</details>

<details>
<summary><b>What happens on a breaking change?</b></summary>

It gets a new major tag (`v2`); projects move when they are ready. Compatible changes move `v1` with the
*Move major tag* workflow.
</details>

## Reference
### Secrets in the environment release

The secrets that publish or push past a ruleset (`DOCKER_PAT`, `BUMP_DEPLOY_KEY`) belong in the
environment `release`, not among the repository's secrets. Anyone who may push a branch can run a
workflow of their own on it, and that workflow reads every repository secret; an environment hands
its secrets only to the branches and tags it allows. The jobs of [Docker release](#docker-release),
[Bump version](#bump-version) and [Screenshots](#screenshots) that need a secret run in `release`
(input `environment`), so they also run only on those branches and tags. The caller still passes
the secret by name, `DOCKER_PAT: ${{ secrets.DOCKER_PAT }}`, even though it exists only in the
environment; a secret it does not pass is empty, without an error
([GitHub docs](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows#using-inputs-and-secrets-in-a-reusable-workflow)).

1. *Settings → Environments → New environment* `release`.
2. *Deployment branches and tags*: *Selected branches and tags*, the branch `main` and the tag `v*`.
   Any further branch only while it is needed (e.g. `release/0.17` for a fix): whoever may push can
   create a branch matching a pattern like `release/*`, and its workflow gets the secrets.
   Optionally *Required reviewers*: then every job of these workflows waits for a click.
3. The secrets there; then delete them under *Settings → Secrets and variables → Actions*.
4. A ruleset for the tags `v*` that lets only the maintainers and the deploy key of
   [Bump version](#bump-version) create, move or delete them. Otherwise a tag pushed from any branch
   passes the environment's rule.

Without such an environment the first run creates an empty one, and the jobs take the secrets the
caller passes, as before.

### Docker release

[`.github/workflows/docker-release.yml`](.github/workflows/docker-release.yml) builds a multi-arch
image, pushes it to Docker Hub (and optionally GHCR), updates the Docker Hub description from the
README and creates the GitHub release. Each project keeps its own CI and calls this after it.

Each platform builds in its own job: `amd64` on a normal runner, `arm64` on GitHub's native ARM
runner (free for public repositories, far faster than emulation, which matters for Rust). A merge job
joins them into one multi-arch tag, so `docker pull` picks the right one on a PC, a NAS or a
Raspberry Pi.

| Run | Image tags | GitHub release |
|---|---|---|
| tag `vX.Y.Z` pushed | `x.y.z`, `x.y`, `latest` | yes, with generated notes, after the image is out |
| tag `vX.Y.Z-rc.N` pushed (any version with a `-`) | `x.y.z-rc.N`, `next` | yes, as a pre-release; the Docker Hub description stays |
| run by hand on a branch | `edge` | no |

On a tag, the tag must match the version in `package.json` (or `Cargo.toml`), otherwise nothing is
published.

`build-args` passes build arguments to the image, one `KEY=value` per line, e.g. the commit for an
`ARG` in the Dockerfile (`build-args: APP_COMMIT=${{ github.sha }}`). `actions/docker-build` takes
the same input. Put such an `ARG` after the expensive steps: a value that changes on every commit
only rebuilds the layers after it.

The secret `BUILD_SECRETS` passes build secrets, one `id=value` per line, for a
`RUN --mount=type=secret,id=<id>` in the Dockerfile
(`BUILD_SECRETS: product_id=${{ secrets.PRODUCT_ID }}`). Unlike a build argument, such a value does
not show in `docker history` or `docker inspect`; what the `RUN` writes into the image is still
readable there. Without the secret the mount is missing, so the `RUN` has to cope with that (builds
of forks, the CI's image check).

#### Usage

`.github/workflows/release.yml` in a project:

```yaml
name: Release

on:
  push:
    tags: ["v*"]
  workflow_dispatch:

jobs:
  checks:
    uses: ./.github/workflows/ci.yml   # the project's CI, with `workflow_call:` as a trigger

  docker:
    needs: checks
    uses: firsttris/workflows/.github/workflows/docker-release.yml@v1
    with:
      image: tristanteu/namarr
      description: FileBot-style media matching and ReNamer-style rule renaming in one self-hosted web UI
      ghcr: true
    secrets: inherit
    permissions:
      contents: write
      packages: write
```

A new version is then the button from [Bump version](#bump-version), or on a checkout
`npm version minor && git push --follow-tags` (or `bun run release:minor` with the scripts below in
`package.json`):

```json
"release:patch": "npm version patch",
"release:minor": "npm version minor",
"release:major": "npm version major",
"postversion": "git push --follow-tags"
```

#### Inputs

| Input | Default | |
|---|---|---|
| `image` | – | Docker Hub image, e.g. `tristanteu/namarr` (required) |
| `description` | `""` | Docker Hub short description (max. 100 characters); empty keeps the current one |
| `dockerfile` | `docker/Dockerfile` | |
| `context` | `.` | |
| `platforms` | `linux/amd64,linux/arm64` | comma-separated; anything but amd64 and arm64 (e.g. `linux/arm/v7`) builds under QEMU |
| `native-runners` | `true` | build `arm64` on the ARM runner; `false` builds it under QEMU (private repositories without ARM runners) |
| `ghcr` | `false` | also push `ghcr.io/<owner>/<repo>` (or `ghcr-image`) |
| `ghcr-image` | `""` | GHCR image without `ghcr.io/` for a second image of the repository, e.g. `firsttris/haben-backup`; also names its build cache |
| `cache` | `true` | keep the build cache in `ghcr.io/<ghcr image>-buildcache` (the job needs `packages: write`) |
| `version-file` | `package.json` | `package.json` or `Cargo.toml` that must match the tag; `""` skips the check |
| `readme` | `README.md` | README for Docker Hub, relative links and images made absolute; `""` skips it |
| `github-release` | `true` | create the GitHub release on a version tag; `false` for a second image, so only one call creates it |
| `release-artifact` | `""` | name of an artifact uploaded earlier in the same run; its files are attached to the release |
| `dockerhub-user` | `tristanteu` | |
| `environment` | `release` | environment the jobs that log in to Docker Hub run in ([Secrets in the environment release](#secrets-in-the-environment-release)) |

Secret: `DOCKER_PAT`, a Docker Hub access token, best in the environment `release`. Pass it by name
(`DOCKER_PAT: ${{ secrets.DOCKER_PAT }}`) or with `secrets: inherit`.

**Build cache.** Each platform keeps its cache in the registry,
`ghcr.io/<owner>/<repo>-buildcache:linux-amd64` and `:linux-arm64`, not in the Actions cache. An
Actions cache written on tag `v1.2.3` can't be read on `v1.2.4` (only the same ref and the default
branch are), so before, every release compiled everything again, and arm64, which nothing on `main`
ever wrote, always did. The CI's image check shares the amd64 cache through
[`actions/docker-build`](#docker-build-for-the-ci).
Outputs: `version`, the published `x.y.z` or `x.y.z-rc.N` (empty for `edge`), and `prerelease`
(`'true'` for a version with a `-`).

#### Examples

**Rust project** (haul): the version comes from `Cargo.toml`, the browser extension is attached
to the release, `arm64` compiles on the native ARM runner.

```yaml
jobs:
  checks:
    uses: ./.github/workflows/ci.yml
  extension:
    uses: ./.github/workflows/extension.yml   # uploads the artifact "haul-extension"
  docker:
    needs: [checks, extension]
    uses: firsttris/workflows/.github/workflows/docker-release.yml@v1
    with:
      image: tristanteu/haul
      description: Self-hosted download manager for file hosters, with web UI, plugins and auto-extract
      version-file: Cargo.toml
      release-artifact: haul-extension
    secrets: inherit
    permissions:
      contents: write
      packages: write
```

**Without a version file** (the tag alone is the version): `version-file: ""`.

### Tested on main

[`.github/workflows/tested-on-main.yml`](.github/workflows/tested-on-main.yml) tells a release
whether `main`'s CI already tested the code, so it doesn't run the whole CI again before building.
A release commit from *Bump version* changes only version numbers (and starts no CI, unless pushed
with a deploy key), so the green
push runs of the commit before it count, also over several release commits in a row without CI runs
of their own (`1.3.0-rc.1`, then `1.3.0`); any other commit needs green push runs of its own, even
one that only bumps a dependency's version.

```yaml
jobs:
  tested:
    uses: firsttris/workflows/.github/workflows/tested-on-main.yml@v1
    # with:
    #   workflows: build.yml, playwright-e2e.yml   # default ci.yml
    permissions:
      actions: read
      contents: read

  checks:
    needs: tested
    if: needs.tested.outputs.tested != 'true'
    uses: ./.github/workflows/ci.yml

  docker:
    needs: [tested, checks]
    # The checks either passed or were not needed
    if: ${{ !cancelled() && needs.tested.result == 'success' && needs.checks.result != 'failure' }}
    uses: firsttris/workflows/.github/workflows/docker-release.yml@v1
    # ...
```

### Docker build for the CI

[`actions/docker-build`](actions/docker-build/action.yml) builds the image in the CI's image check
and loads it into the local Docker, with the same registry cache as the release's amd64 build:

```yaml
  docker:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      packages: write   # keeps the cache
    steps:
      - uses: actions/checkout@v4
      - uses: firsttris/workflows/actions/docker-build@v1
        with:
          dockerfile: docker/Dockerfile
          tags: namarr:ci
      - run: docker run --rm namarr:ci --version
```

### apt install

[`actions/apt-install`](actions/apt-install/action.yml) installs Ubuntu packages with the downloaded
packages and the package lists in the Actions cache, and without the man-db trigger. The mirror the
runners use is sometimes very slow (100 MB at 130 kB/s, 13 minutes for the FFmpeg headers); with
the cache only a changed package list downloads everything again; after a new runner image the
cache of the image before is restored, and only the packages that changed are downloaded.

```yaml
      - uses: firsttris/workflows/actions/apt-install@v1
        with:
          packages: libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev
          # recommends: false   # --no-install-recommends
```

### Releases in every project

The same scheme everywhere, whatever is published:

- The version lives in the project's version file (`package.json`, `Cargo.toml`, a Kodi
  `addon.xml`); the tag is `v` + that version.
- Only a tag starts a release. `release.yml` runs on `push: tags: ["v*"]` (and `workflow_dispatch`),
  first the project's CI (`ci.yml` with `workflow_call:`) unless [main already tested
  it](#tested-on-main), then the build and the publishing, last the GitHub release.
- The tag comes either from a checkout (`npm run release:minor`) or, without one, from the
  *Bump version* button in the Actions tab.

### CI in every project

The checks themselves differ per project (Bun, Node, Go, Rust, ESPHome, Python), so each project
keeps its own `ci.yml`. A reusable workflow cannot set its caller's triggers or concurrency, so the
part that keeps runs few is the same header, copied into every `ci.yml`:

```yaml
on:
  push:
    branches: [main]            # not every branch, pull requests build through pull_request
    paths-ignore: ["**.md", "docs/**", "LICENSE"]
  pull_request:
    types: [opened, synchronize, reopened, ready_for_review]
    paths-ignore: ["**.md", "docs/**", "LICENSE"]
  workflow_call:                # release.yml runs the same checks before publishing
  workflow_dispatch:

permissions:
  contents: read

# A new push to a pull request cancels its outdated run; runs on main and tags finish
concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}

jobs:
  check:
    # Draft pull requests do not build; "Ready for review" starts the run
    if: ${{ !github.event.pull_request.draft }}
    runs-on: ubuntu-latest
    timeout-minutes: 20
```

- **Draft while work is in progress.** An agent (or you) pushes as often as it likes to a draft pull
  request without a single run; marking it ready builds once, later pushes build again.
- Every job in the file gets the same `if:`, and jobs with `needs:` inherit the skip.
- Under `workflow_call` (from `release.yml`) there is no pull request, so the `if:` lets the jobs run.
- Several CI files in one project: give each its own group (`e2e-${{ github.ref }}`, ...), otherwise
  a release that calls them all cancels one of them.
- `paths-ignore` skips the whole workflow, so a required status check would wait forever on a
  docs-only pull request; leave it out where checks are required. The draft `if:` has no such
  problem, a skipped job counts as passed.
- Slow extras (Windows/macOS matrix, firmware compiles, E2E) can run only when the pull request is
  ready or only on `main`, not on every push.

### README footer in every project

Every README ends the same way: first an invitation to star the project and to report bugs or ideas,
then the small print with the license, the copyright, the other language version and the trademarks
the project is not affiliated with.

```html
---

<div align="center">

⭐ Like namarr? A [star on GitHub](https://github.com/firsttris/namarr) helps others find it.<br>
🐛 [Report a bug](https://github.com/firsttris/namarr/issues/new) · 💡 [Request a feature](https://github.com/firsttris/namarr/issues/new)

<sub>License: <a href="LICENSE">AGPL-3.0</a> · © Tristan Teufel and contributors · <a href="README.de.md">Deutsche Version</a><br>
Changed versions you pass on or run for others must offer their source code under the AGPL; a commercial license without these obligations is available via <a href="https://teufel-it.de">teufel-it.de</a>.<br>
namarr is not affiliated with TMDB, TheTVDB, TVmaze or AniDB.</sub>

</div>
```

In German:

```html
⭐ Gefällt dir MUI? Ein [Stern auf GitHub](https://github.com/firsttris/ccu-addon-mui) hilft anderen, es zu finden.<br>
🐛 [Fehler melden](https://github.com/firsttris/ccu-addon-mui/issues/new) · 💡 [Idee vorschlagen](https://github.com/firsttris/ccu-addon-mui/issues/new)

<sub>Lizenz: <a href="LICENSE">AGPL-3.0</a> · © Tristan Teufel und Mitwirkende · <a href="README.en.md">English version</a><br>
Wer eine veränderte Version weitergibt oder für andere betreibt, muss ihren Quellcode unter der AGPL anbieten; eine kommerzielle Lizenz ohne diese Pflichten gibt es über <a href="https://teufel-it.de">teufel-it.de</a>.<br>
Homematic und Homematic IP sind Marken der eQ-3 AG. Dieses Projekt steht in keiner Verbindung zu eQ-3 oder OpenCCU.</sub>
```

- Every project has a `LICENSE` file, and the footer links it; there is no separate `## License`
  section.
- A copyleft license (GPL, AGPL) gets half a sentence on what it means for the reader and the link
  to a commercial license (teufel-it.de), as above. Only the current license is named, not earlier
  ones.
- Personal sites (CV, website): MIT covers the code only; one line says the texts and photos are
  "© Tristan Teufel, all rights reserved".
- Customer projects are private and get no open-source license and no footer.
- The language link only where a second README exists.
- One "not affiliated with" line for the third-party names the project uses (Kodi, Homematic,
  Steam, ...), plus any disclaimer the project needs ("not tax advice").
- With issue templates the links open them directly (`issues/new?template=bug_report.md`).
- The empty lines inside the `<div>` matter: without them GitHub does not render the Markdown links.

### Renovate in every project

Every project's `.github/renovate.json5` (the Renovate GitHub App) starts from the shared settings in
[`renovate/default.json5`](renovate/default.json5):

```json5
{
  $schema: "https://docs.renovatebot.com/renovate-schema.json",
  extends: ["github>firsttris/workflows//renovate/default.json5"],
  packageRules: [ /* what the project builds on */ ],
}
```

| What | When | Merged |
|---|---|---|
| Ordinary packages (npm/Bun, Cargo, pip, Go, Deno, actions, images), minor and patch | on the 1st of the month, one pull request per project | by Renovate, once CI is green |
| Lock file maintenance (the indirect dependencies) | on the 1st of the month | by Renovate, once CI is green |
| 0.x minor updates (may break) | on the 1st of the month, one pull request | by a person |
| Major updates: one pull request for the packages, one for the workflows (actions, runner images) | when ticked in the project's Dependency Dashboard issue | by a person |
| Security fixes | after one day (pnpm refuses younger packages) | by a person |
| What the project builds on (its own rules) | at once, one pull request per upstream with a checklist | by a person |

Renovate learns of a security fix from the repository's **Dependabot alerts** and from the
[OSV database](https://osv.dev) (`osvVulnerabilityAlerts`). The alerts must be switched on in every
repository (only the alerts; Dependabot's own security updates stay off, Renovate opens the pull
request): account-wide at <https://github.com/settings/security_analysis>, "Enable all" and
"Automatically enable for new repositories". Without them a vulnerability shows up neither in the
Security tab nor in an e-mail from GitHub; OSV still brings the pull request.

A release is taken only after three days, a security fix after one day. At most five Renovate pull requests are open per project and two new ones come an hour, and a branch is rebased only when it conflicts, so the CI is not flooded. A project's own rules (an engine, SnapRAID, ESPHome, Bun,
Tauri, ...) come after the shared ones and win; each sets its own `groupName`,
`schedule: ["at any time"]`, `automerge: false` and `dependencyDashboardApproval: false`, so that
upstream keeps its own pull request, majors included. A project whose pull requests run no CI also
sets `automerge: false` and `lockFileMaintenance: { automerge: false }`.

Everything open across the projects: the pull requests with the label `dependencies`
(`is:pr is:open label:dependencies user:firsttris`). A change here applies to every project with
Renovate's next run; no tag needs to move.

### Tech stack

[`tech-stack.md`](tech-stack.md) lists the technologies the projects use and which one is
preferred: React with TanStack, shadcn/ui-style components with Tailwind, Paraglide for
translations, Biome, TypeScript on both ends unless performance calls for Rust or Go, and so on.
A new project or a new part starts from it; the CLAUDE.md template points there.

### Templates: CLAUDE.md and README

Two templates for every project, in `templates/`. Each project keeps one filled-in file; nothing
is loaded from here at run time.

- [`CLAUDE.template.md`](templates/CLAUDE.template.md): the notes Claude reads in every session:
  documentation, reference implementations, what goes with every change, checks, pull requests,
  working rules and code style. Tell Claude: *"Look at the CLAUDE.md template in
  firsttris/workflows and create a CLAUDE.md for this repository."*
- [`README.template.md`](templates/README.template.md): the README, taken from the best ones
  (quadeck, haul, fernsicht, snapraid-ui, vscode-jest-runner): a title and tagline in the words
  people search for, badges, the install command and a screenshot at the top, then Why,
  Install, Features, Screenshots, Alternatives, FAQ, Documentation, Development, Contributing
  and the [footer](#readme-footer-in-every-project). The comment at its top lists the rules,
  including the repository settings (description, website, topics, social preview). Tell
  Claude: *"Look at the README template in firsttris/workflows and write the README for this
  repository."*

### Licenses

Which license a project gets:

| License | For | Projects |
|---|---|---|
| AGPL-3.0-only | web apps people host themselves: nobody may sell or host a changed version without publishing its source; a closed one needs a commercial license | ccu-addon-mui, namarr, quadeck, snapraid-ui, haul, haben, reactive-volcano-app |
| GPL-3.0-only | programs installed on a machine (no network use to cover) | prefixr, oneclickhistorycleaner |
| MIT | small tools and configurations, where reach matters more than protection, and projects with many outside contributors | vscode-jest-runner, the SendToKodi projects, the VS Code helpers, the ESP32/ESPHome configurations, gong-second-hand-dashboard |
| MIT for the code, content reserved | personal sites | astro-cv, teufel-it-astro |
| none | customer projects, private | gaiser-lager |

A GPL or AGPL project has, next to `LICENSE` (the unchanged license text, so GitHub recognises it),
a `NOTICE` with the copyright, an additional term under section 7(b) (modified versions keep "<name>
by Tristan Teufel" with the link to the repository in the legal notices they show), the commercial
license (teufel-it.de). The license lives in `LICENSE`, `NOTICE`,
the README footer, the license field of `package.json`/`Cargo.toml` and the docs site's copyright
line; the apps themselves stay untouched.

### Bump version

[`.github/workflows/bump-version.yml`](.github/workflows/bump-version.yml) raises the version
(patch, minor or major) in the version file, commits it as `Release vX.Y.Z`, tags it and pushes
both. Then it starts the project's `release.yml` on the new tag, which runs exactly as for a tag
pushed from a checkout.

The detour over `workflow_dispatch` is needed because a tag pushed with the `GITHUB_TOKEN` starts no
`on: push` workflow; starting a workflow by hand is the one thing the token may trigger. So no
personal access token is needed, but `release.yml` must have `workflow_dispatch:` as a trigger.

`.github/workflows/bump.yml` in a project:

```yaml
name: Bump version

on:
  workflow_dispatch:
    inputs:
      bump:
        type: choice
        options: [patch, minor, major]   # add prepatch, preminor, premajor, prerelease for pre-releases
        default: patch

jobs:
  bump:
    uses: firsttris/workflows/.github/workflows/bump-version.yml@v1
    with:
      bump: ${{ inputs.bump }}
    permissions:
      contents: write
      actions: write
```

| Input | Default | |
|---|---|---|
| `bump` | `patch` | `patch`, `minor` or `major`; on a pre-release like `npm version` (`1.3.0-rc.1`: `patch` and `minor` give `1.3.0`). Pre-releases (need a version file): `prepatch`, `preminor`, `premajor` (`1.2.0` → `1.3.0-rc.1`), `prerelease` (`1.3.0-rc.1` → `1.3.0-rc.2`) |
| `preid` | `rc` | identifier of a pre-release, e.g. `beta` |
| `version-file` | `package.json` | `package.json`, `Cargo.toml` (also `[workspace.package]`) or a Kodi `addon.xml`; `""`: the tag alone is the version (see below) |
| `extra-files` | `""` | further files with the same version, one per line, e.g. `src-tauri/tauri.conf.json` |
| `tag-prefix` | `v` | |
| `release-workflow` | `release.yml` | started on the new tag; `""` starts nothing |
| `only-if-changed` | `""` | paths or globs, one per line: when another workflow starts the run (not by hand), take pictures only if one of them changed since the last commit to `paths`; empty: always |
| `environment` | `release` | environment the job runs in ([Secrets in the environment release](#secrets-in-the-environment-release)) |

| Secret | |
|---|---|
| `deploy-key` | private key of a deploy key with write access, for a branch behind a ruleset (see below); then the tag starts the release workflow by itself |
| `BUMP_DEPLOY_KEY` | the same, under the name it has as a secret of the environment `release`: `BUMP_DEPLOY_KEY: ${{ secrets.BUMP_DEPLOY_KEY }}` |

A `package-lock.json` next to a `package.json` and a `Cargo.lock` next to a `Cargo.toml` (the
workspace's own crates) are updated along with it. In a Bun workspace the `bun.lock` in the
`package.json`'s folder or the nearest one above it (up to the repository root) carries the version
of a member, e.g. `apps/web/package.json` under `"workspaces"` → `"apps/web"`: that entry is updated
too, so the next `bun install` changes nothing. The root package gets no version in `bun.lock`, so
there the lock stays as it is. Outputs: `version`, `tag`.

`tests/bump-version/test.sh` runs the step's Python on fixtures (in the Lint workflow).

**Release candidates** on the default branch, no extra branch: `preminor` tags `v1.3.0-rc.1` and
the [Docker release](#docker-release) pushes `:next`, while `:latest` stays on `1.2.x`; fixes go
out as `prerelease` (`v1.3.0-rc.2`), and `patch` finally releases `v1.3.0`. The numbering starts
at `.1`; `npm version preminor --preid rc` on a checkout would start at `.0`.

**Without a version file** (`version-file: ""`, e.g. snapraid-ui, or the Kodi add-on whose
`addon.xml` gets the version at build time) the highest `vX.Y.Z` tag is raised and the current
commit tagged; nothing is committed. Without any such tag the first one is `v0.0.1` (patch).

The commit is pushed to the branch the workflow runs on, so that branch must accept pushes from
GitHub Actions (no rule that requires a pull request for every change), or the push needs a deploy key.

**Behind a ruleset** that asks for a pull request or status checks on the branch, the push with the
`GITHUB_TOKEN` is refused (`GH013: Repository rule violations`), and the token cannot be put on the
ruleset's bypass list. A deploy key can:

1. `ssh-keygen -t ed25519 -N "" -C bump -f bump` on any machine.
2. *Settings → Deploy keys → Add deploy key*: the content of `bump.pub`, *Allow write access*.
3. *Settings → Environments → release*: a secret `BUMP_DEPLOY_KEY` with the content of `bump`
   ([Secrets in the environment release](#secrets-in-the-environment-release)).
4. The ruleset's *Bypass list*: *Deploy keys*, *Always*. Then delete both files.
5. In `bump.yml`, next to `with:`:

   ```yaml
       secrets:
         BUMP_DEPLOY_KEY: ${{ secrets.BUMP_DEPLOY_KEY }}
   ```

A push with the deploy key starts `on: push` workflows like one from a checkout: the release
workflow then starts on the tag by itself (it needs `on: push: tags`), and the release commit runs
the CI on the branch.

### GitHub release

[`.github/workflows/github-release.yml`](.github/workflows/github-release.yml) creates the GitHub
release for the tag it runs on, for projects that publish no Docker image (the Docker release does
this itself). It checks the tag against the version file, attaches the files of an artifact from
the same run and generates the notes from the pull requests since the previous release. A version
with a `-` (`1.2.0-rc.1`) becomes a pre-release.

```yaml
jobs:
  checks:
    uses: ./.github/workflows/ci.yml   # uploads the artifact "dist"

  release:
    needs: checks
    if: startsWith(github.ref, 'refs/tags/v')   # run by hand on a branch: only the checks
    uses: firsttris/workflows/.github/workflows/github-release.yml@v1
    with:
      release-artifact: dist
    permissions:
      contents: write
```

| Input | Default | |
|---|---|---|
| `version-file` | `package.json` | `package.json`, `Cargo.toml` or a Kodi `addon.xml` that must match the tag; `""` skips the check |
| `tag-prefix` | `v` | |
| `release-artifact` | `""` | name of an artifact uploaded earlier in the same run; its files are attached |
| `notes` | `""` | text above the generated notes |

Output: `version`, the released `x.y.z`.

### Browser extension stores

[`.github/workflows/browser-extension-stores.yml`](.github/workflows/browser-extension-stores.yml)
publishes a browser extension from an artifact of the same run: uploaded to the Chrome Web Store
(published by hand there), published to Mozilla Add-ons with a source ZIP (`git archive`) for the
review and to Microsoft Edge Add-ons with the Chrome build. The artifact (default `extension`) holds
`<name>-chrome-<version>.zip` and `<name>-firefox-<version>.zip`; the version comes from the tag.

```yaml
on:
  push:
    tags: ["v*"]
  workflow_dispatch:
    inputs:
      chrome: { type: boolean, default: true }
      firefox: { type: boolean, default: true }
      edge: { type: boolean, default: true }

jobs:
  checks:
    uses: ./.github/workflows/check_build.yml   # uploads the artifact "extension"

  release:
    needs: checks
    if: startsWith(github.ref, 'refs/tags/v')
    uses: firsttris/workflows/.github/workflows/github-release.yml@v1
    with:
      release-artifact: extension
    permissions:
      contents: write

  stores:
    needs: release
    uses: firsttris/workflows/.github/workflows/browser-extension-stores.yml@v1
    with:
      name: sendToKodi
      firefox-addon-guid: sendtokodi@firsttris.github.io
      # A tag push has no inputs: then every store
      chrome: ${{ github.event_name == 'push' || inputs.chrome }}
      firefox: ${{ github.event_name == 'push' || inputs.firefox }}
      edge: ${{ github.event_name == 'push' || inputs.edge }}
    secrets: inherit
```

Started by hand on an existing tag, the same workflow publishes that version again (e.g. to one
store only); the GitHub release then only gets its files replaced.

Secrets: `CHROME_EXTENSION_ID`, `CHROME_CLIENT_ID`, `CHROME_CLIENT_SECRET`, `CHROME_REFRESH_TOKEN`,
`AMO_JWT_ISSUER`, `AMO_JWT_SECRET`, `EDGE_PRODUCT_ID`, `EDGE_API_KEY`, `EDGE_CLIENT_ID`.

### VS Code extension publish

[`.github/workflows/vscode-extension-publish.yml`](.github/workflows/vscode-extension-publish.yml)
publishes the `.vsix` from an artifact of the same run (default `vsix`, from `vsce package`) to the
Visual Studio Marketplace and to Open VSX. A version that is already there is skipped.

```yaml
jobs:
  checks:
    uses: ./.github/workflows/ci.yml   # runs `vsce package` and uploads the artifact "vsix"

  release:
    needs: checks
    if: startsWith(github.ref, 'refs/tags/v')
    uses: firsttris/workflows/.github/workflows/github-release.yml@v1
    with:
      release-artifact: vsix
    permissions:
      contents: write

  publish:
    needs: release
    uses: firsttris/workflows/.github/workflows/vscode-extension-publish.yml@v1
    secrets: inherit
```

Inputs `marketplace` and `open-vsx` (both `true`). Secrets: `VSCE_PAT`, `OVSX_PAT`.

### Actions: Playwright image and commit changes

Two building blocks for jobs a reusable workflow can't cover, because they need their own tools
(Go, Deno, Rust, a cache, packages): the job stays in the project, these two steps come from here.
*Screenshots* below uses them too.

[`actions/playwright-image`](actions/playwright-image/action.yml) gives the official Playwright
image of the `@playwright/test` version in the lockfile (`package-lock.json`, `bun.lock`,
`pnpm-lock.yaml`, also in a subfolder). A job in that container needs no `playwright install`, and
screenshots and visual baselines come out the same on every run. Outputs `image` and `version`.

[`actions/commit-changes`](actions/commit-changes/action.yml) commits what changed under `paths`
(one path or glob per line) with `message` as `github-actions[bot]` and pushes it to the branch the
workflow runs on; nothing changed, nothing is committed. Output `changed`.

```yaml
jobs:
  image:
    runs-on: ubuntu-latest
    outputs:
      image: ${{ steps.playwright.outputs.image }}
    steps:
      - id: playwright
        uses: firsttris/workflows/actions/playwright-image@v1
        with:
          lockfile: e2e/package-lock.json

  screenshots:
    needs: image
    runs-on: ubuntu-latest
    container:
      image: ${{ needs.image.outputs.image }}
      options: --ipc=host
    permissions:
      contents: write
    steps:
      - uses: actions/checkout@v4
      - uses: denoland/setup-deno@v2      # whatever the project needs
      - run: npm ci && npm run screenshots
      - uses: firsttris/workflows/actions/commit-changes@v1
        with:
          paths: docs/screenshots
```

### Screenshots

[`.github/workflows/screenshots.yml`](.github/workflows/screenshots.yml) takes a project's
screenshots (README, documentation, social preview) and commits the ones that changed to the branch
it runs on. It runs in the official Playwright image of the `@playwright/test` version from the
lockfile, so browser and fonts are the same on every run: an unchanged page gives an unchanged
picture, and only real changes end up in the commit. It is the two actions above with
installing and running in between; a project that needs more than Bun or a Postgres database
writes that job itself with the actions. Start it by hand after a change to the look, or let it
run after each release (below); the commit, pushed with the `GITHUB_TOKEN`, runs no checks.

`.github/workflows/screenshots.yml` in a project:

```yaml
name: Update screenshots

on:
  workflow_dispatch:

jobs:
  screenshots:
    uses: firsttris/workflows/.github/workflows/screenshots.yml@v1
    with:
      command: npm run screenshots
      paths: |
        docs/*.png
        public/screenshots
    permissions:
      contents: write
```

| Input | Default | |
|---|---|---|
| `command` | – | takes the screenshots, e.g. `npm run screenshots` (required) |
| `install` | `npm ci` | e.g. `bun install --frozen-lockfile` or `corepack enable && pnpm install --frozen-lockfile` |
| `bun` | `false` | install Bun first |
| `bun-version` | `latest` | e.g. `1.4.x` |
| `lockfile` | `package-lock.json` | `package-lock.json`, `bun.lock` or `pnpm-lock.yaml` with the `@playwright/test` version |
| `paths` | `docs` | what is committed, one path or glob per line |
| `commit-message` | `Update screenshots` | |
| `postgres` | `""` | Postgres image, e.g. `postgres:16`, for a database next to the job; its URL is in `$POSTGRES_URL` |
| `postgres-db` | `screenshots` | name of that database |
| `only-if-changed` | `""` | paths or globs, one per line: when another workflow starts the run (not by hand), take pictures only if one of them changed since the last commit to `paths`; empty: always |
| `environment` | `release` | environment the job runs in ([Secrets in the environment release](#secrets-in-the-environment-release)) |

| Secret | |
|---|---|
| `deploy-key` | private key of a deploy key with write access, for a branch behind a ruleset; set up as for [Bump version](#bump-version) (the same key can serve both) |
| `BUMP_DEPLOY_KEY` | the same, under the name it has as a secret of the environment `release` |

The command starts whatever the pictures need (a dev server, a production build with demo data, a
mock) and stops it again. Like *Bump version*, the branch must accept pushes from GitHub Actions,
or the push needs the deploy key; that commit then runs the branch's CI.

#### After each release

So nobody has to remember the button, the pictures can follow each release: `workflow_run` on the
project's release workflow, by its `name:`. The run is on the default branch. A failed release
starts no pictures, and with `only-if-changed` a release that changed nothing of the look (a server
fix) ends after a few seconds, without pictures and without a commit: a project whose pictures show
times relative to the run would otherwise commit every picture anew on each release, megabytes
that stay in the history. The button stays and always takes the pictures. With the deploy key the
commit starts the `on: push` workflows, e.g. the one that publishes the docs with the new pictures.

```yaml
on:
  workflow_dispatch:
  workflow_run:
    workflows: [Release]
    types: [completed]

jobs:
  screenshots:
    uses: firsttris/workflows/.github/workflows/screenshots.yml@v1
    with:
      command: npm run screenshots
      paths: docs/screenshots
      only-if-changed: |
        src
        public
    secrets:
      BUMP_DEPLOY_KEY: ${{ secrets.BUMP_DEPLOY_KEY }}
    permissions:
      contents: write
```

### Checks

The rules every project writes into its CLAUDE.md (a file past ~400 lines and a function past ~80
get split, every page in the accessibility test, every text translated), checked by one package
instead of a copy per project: `@firsttris/checks` in [`checks/`](checks), run with Bun.

| Command | Checks | Fails |
|---|---|---|
| `checks file-size` | files past `max` lines (400) that are not on the allowlist | yes |
| `checks pages` | every page of the TanStack Router route tree is opened by the given spec files | yes |
| `checks i18n` | Paraglide: every locale has the base locale's messages with the same placeholders, every message is used, no text a person reads in the code (JSX text, labels, German strings; `// i18n-ignore` for one that only looks like text) | yes |
| `checks cycles` | no ring of imports between modules, the folders `modules` names (`server/*`, `src/features/*`); rings inside a module do not count | yes |
| `checks let` | no `let` outside tests, found with oxc-parser: first extract a function that returns the value, else `const` with expressions, map/filter/reduce or Array.from; where a loop with a cursor reads clearer, `// let: <reason>` in the comments directly above it; a file that cannot be parsed aborts | yes |
| `checks props` | inventory of components over the configured prop limit | no |
| `checks pr` | the branch against its base: a function new or grown past 80 lines, a component new or grown past the prop limit, an allowlisted file grown by 20 lines or more, code without docs, a fix without a test | no, hints only |
| `checks` | all configured checks except `props` and `pr` | |

What was too long before the check stays allowed and listed in `.checks/` (`large-files.txt`,
`pages.txt`, `texts.txt`, `cycles.txt`, `let.txt`): old files may grow but are split in a pull request of their own, a file's
count of texts in the code may only go down. `let.txt` holds `<count> <file> <declaration>` (`2 src/a.ts let i`): a
`let` may move within its file, the count may only go down. A `let` on purpose is marked in the code instead, not
listed: `// let: <reason>` in the comments on the lines directly above it, no empty line in between. That is for a
cursor that a loop moves (search the next working day, walk up a chain, a parser's position), where recursion, a
`reduce` that mutates its accumulator or `Array.from({ length: n })` without an early end would read worse. `--init` writes today's state into the list when a
project takes up a check, `--clean` drops what is fixed since; the check says when to run it.

#### Usage

```sh
bun add -d github:firsttris/workflows#v1
```

`checks.json` in the project's root; only `include` is needed, the rest are defaults:

```json
{
  "fileSize": { "include": ["src/**/*.{ts,tsx}", "server/**/*.ts", "crates/*/src/**/*.rs"] },
  "pages": { "routeTree": "src/routeTree.gen.ts", "specs": ["e2e/accessibility.spec.ts"] },
  "i18n": { "project": "project.inlang", "include": ["src/**/*.{ts,tsx}"] },
  "let": {}
}
```

- `fileSize`: `max` (400), `exclude` (tests, e2e, generated code, `paraglide/`), `allowlist`,
  `files`: `git` (the files git knows, the default) or `disk` (every file in the folders of the
  globs, also ignored ones, without `node_modules`; for a lint that runs where git is missing),
  `requireList` (`false`: a missing allowlist is empty; `true`: the check aborts, also with `--init`
  and `--clean`).
  The functions are counted in the JavaScript and TypeScript files of the same globs (`functions`
  with `max`, `include` and `exclude` for other ones).
- `props` opts into PR hints for function components over `max` (12). It inherits `include`, `exclude`
  and `files` from `fileSize`. List form controls by component name in `ignore`.
  In JSX and TSX files the check looks for capitalized functions with a single parameter.
  It counts top-level destructured keys and named members of object
  types, including local aliases, interfaces, intersections and relative named imports with an
  explicit extension. It does not evaluate arbitrary TypeScript types.
  `checks props --init` records existing cases in `allowlist` (default `.checks/props.txt`).
  `checks props --clean` removes resolved cases and lowers counts.
  `checks pr` compares changed JSX/TSX files and direct importers of changed types against the
  merge base. The inventory never suppresses a hint.
- `pages`: `ignore` (regular expressions, default `^/api/`), `exceptions`, `requireList` (as for
  `fileSize`). A page left out on purpose
  goes into `.checks/pages.txt` as `<spec> <page> <reason>`.
- `language`: `en` (the default) or `de`, the messages of `file-size`, `pages` and `let`. `de` behaves as
  Haben's own checks did before the package, also in their corner cases: a line of `pages.txt` for a
  spec that `specs` does not name fails the check, route keys count only in single quotes.
- `i18n`: `exclude`, `allowlist`, `dynamicPrefixes` for keys built at run time (`server_${code}`).
- `cycles`: `modules` (required), `aliases` such as `{ "@/": "src/" }` for the paths of tsconfig, `include`
  (the TypeScript globs of `fileSize`), `exclude`, `allowlist`. Every import counts, type imports too;
  imports into files outside every module (a shared `lib/`) are not followed.
- `let`: `include` (the globs of `fileSize`, else every file), `exclude`, `allowlist`, `files` and `requireList` as
  for `fileSize`; only JavaScript and TypeScript files are read. An own `exclude` replaces the default, so it
  repeats the patterns it keeps and adds the project's test helpers.
- `pr`: `docs` (`docs/**`), `tests`, `code` (the globs of `fileSize`), `grownLines` (20).

In `package.json` and the CI:

```json
"lint": "biome check --error-on-warnings . && checks"
```

```yaml
      # pull_request only, with fetch-depth: 0 at the checkout
      - if: github.event_name == 'pull_request'
        run: bun checks pr
```

Long functions also show in the editor through Biome, as a note that does not fail the CI, and in
Rust through clippy:

```jsonc
// biome.json, linter.rules
"complexity": {
  "noExcessiveLinesPerFunction": { "level": "info", "options": { "maxLines": 80, "skipBlankLines": true } }
}
```

```toml
# clippy.toml; and in Cargo.toml [workspace.lints.clippy] too_many_lines = "warn"
too-many-lines-threshold = 80
```

A change to `checks/` needs *Move major tag* like the workflows; the projects take it with
`bun update @firsttris/checks` or with Renovate's lock file maintenance.

### Versions

Callers pin `@v1`. After a compatible change, run *Move major tag* (Actions → Run workflow on
`main`), which points `v1` at the current `main`. A breaking change (renamed inputs, other defaults)
gets a new major tag, `v2`, instead.

## Development

[![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Bun](https://img.shields.io/badge/Bun-000000?logo=bun&logoColor=white)](https://bun.sh)
[![GitHub Actions](https://img.shields.io/badge/GitHub%20Actions-2088ff?logo=githubactions&logoColor=white)](https://docs.github.com/actions)

```bash
bun install
bun run lint
bun run test
```

The checks live in `checks/` with their tests next to them; the workflows in `.github/workflows/`, the composite
actions in `actions/`.

## Contributing

Issues and pull requests welcome. A change here reaches every project once `v1` moves, so keep it compatible or
give it a new major tag.

---

<div align="center">

Used by the apps of the **[Speicherstadt](https://speicherstadt.org)** and the projects of **[firsttris](https://github.com/firsttris)**

<sub>© Tristan Teufel</sub>

</div>
