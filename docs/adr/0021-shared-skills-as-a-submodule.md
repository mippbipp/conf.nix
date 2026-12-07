# `~/.agents` ships as a submodule of this repo

Status: accepted.

`mippbipp/.agents` is the user's `~/.agents`
directory. It is a public submodule at `modules/llm/.agents`, pinned by this
repo like every other dependency, and `modules/llm/hm.nix` links it to
`~/.agents` with `config.lib.file.mkOutOfStoreSymlink`, the same mechanism
`modules/hm/devenv/nvim` uses. The symlink points at the host's own
`~/conf.nix` checkout rather than a store copy, so editing the submodule
lands on the next activation without a rebuild, and the commit this repo
records is the version the host runs.

The submodule holds these skill sets:

- `skills/` is global. Agents read `~/.agents/skills` in every directory.
- `skills/mippmap/` is the user's own skill pack, inspired by Matt Pocock's
  skills and pstack and written for OpenCode. It is global like the rest of
  `skills/`, but every mippmap skill sets `disable-model-invocation: true`,
  so the model never sees it in its skill list and the user loads it with
  `@<skill-id>`. OpenCode finds the nested `SKILL.md` files without any
  `skills` config entry.
- `UPSTREAM.md` records the upstream path and commit of every copied or
  forked skill, global or mippmap, so upstream repos are not kept locally.
  `licenses/` holds their upstream licenses.

Pinning makes the skills a reviewed input like the rest of the
configuration: every host runs the same recorded commit, and a change to a
skill shows up as a pointer bump in this repo.

## Considered options

- **Clone the skills repo and pull `main` on a timer.** A mirror has no
  version: what a host ran would depend on when the timer last fired, hosts
  could differ by days, and a change to a skill would never be reviewable
  here. Rejected.
- **Copy the skills into the store** (a normal `home.file` source rather
  than an out-of-store symlink). The skills would be frozen at build time,
  so editing them needs a rebuild on every host, which is the property the
  `nvim` submodule was moved away from. Rejected.
- **Vendor the skills into this repo as plain files.** The skills have
  their own history, their own `skills-lock.json`, and their own upstream.
  Flattening them here loses that provenance and makes upstream updates a
  manual merge. Rejected.
- **Copy project skills into each project, or into the sourdough
  template.** Every project made from the template would freeze its own
  copy, and the copies would drift. Rejected.
- **Symlink project skills into each project's `.agents/skills`.** The link
  points into the user's home, so it breaks in fresh clones, CI, and
  projects created from the template elsewhere. Rejected.
- **Link only `~/.agents/skills` and the project packs, not all of
  `~/.agents`.** Tool files written to `~/.agents` (such as the `npx skills`
  installer's `.skill-lock.json`) would stay out of the repo, but every new
  top-level folder would need its own link. Rejected; a tool file shows up
  as untracked in the submodule, which is the signal to delete it.

## Consequences

- `~/.agents` is a symlink into the host's `~/conf.nix` checkout. If a
  host already has a real `~/.agents` directory, empty it before switching,
  or Home Manager backs it up to `~/.agents.backup`.
- Hiding a skill depends on the agent honoring `disable-model-invocation`.
  OpenCode does. Another agent that reads `~/.agents/skills` but ignores
  the flag, or doesn't search nested folders, may list mippmap skills or
  miss them.
- Updating the skills means bumping the submodule pointer in this repo.
  Hosts pick the change up with `git submodule sync` and
  `git submodule update --init`.
- Pulling an upstream change into mippmap is a manual review: compare each
  row of `UPSTREAM.md` with upstream head, take what is worth
  keeping, and update the row's commit. A newly imported mippmap skill needs
  `disable-model-invocation: true`.
- The Build gate's `checks` job leaves submodules uninitialized, because
  the paths resolve out of store at activation time and no check reads
  submodule content.
