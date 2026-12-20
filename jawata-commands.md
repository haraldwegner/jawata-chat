# The commands of jawata-chat

One table: the build and test commands of this repository. An instruction that has someone build or run a test here names
a row's command word for word, with the text in `<angle brackets>` filled in, and the folder it runs in. A command that is
not in the table is not this repository's way of doing it.

`where` is the folder the command runs in, from the repository's root. `who` is who runs it: a worker runs the small
ones; the whole suite is the tester's; the release gate is the release manager's.

Every command goes through `build/with-node.sh`, which puts the Node of `.nvmrc` first on the PATH and says so plainly
when that Node is not on the machine. Without it a shell can find an older Node first, and the command fails on its
first option.

The packages are the folders of `packages/`: acp-contract, chat-core, chat-view, profile-view, project-view, screens,
vscode, vscode-java.

| name | where | command | who | what it is for |
|---|---|---|---|---|
| one-package | . | `bash build/with-node.sh npm test --workspace packages/<package>` | worker | Builds that package and runs its tests. For every package but `vscode`, whose tests start the editor (the suite row). |
| package-build | . | `bash build/with-node.sh npm run build --workspace packages/<package>` | worker | Compiles one package. |
| one-test-file | . | `bash build/with-node.sh node --test packages/<package>/test/<file>.test.mjs` | worker | One test file of a package, over what was last built: run package-build first after a change to the package's source. |
| typecheck | . | `bash build/with-node.sh npm run typecheck` | worker | Type-checks every package, without building. |
| build | . | `bash build/with-node.sh npm run build` | worker | Builds the extensions. |
| suite | . | `bash build/with-node.sh xvfb-run -a npm test` | tester | Everything: the commit hook's own test, the unused-code check, the root tests, and every package's tests. The `vscode` package starts the editor, which wants a display; `xvfb-run -a` gives it one on a machine without. At a checkpoint, not per step. |
| compile-tests | . | `bash build/with-node.sh npm run compile-tests --workspace packages/vscode` | worker | Compiles the editor tests of the `vscode` package (tsc, into packages/vscode/out), which `package-build` does not (it is webpack only). Needed before a run of `vscode-p2` after a change to a test. |
| vscode-p2 | . | `bash build/with-node.sh bash packages/vscode/p2/p2-proof.sh <break>` | worker | The P2 proof of interim cut B1: three scratch engines with stand-in agents, then two isolated editor windows (W1 on a folder without Java, W2 on the Java folder of another workspace), each on a virtual display with its own profile. `<break>` is `none` for the real run and `door-off` for the red run (the engines started without the door). It needs the rows `build` and `package-build` (packages/vscode) run first. It is not part of `suite`: it starts engines. Run it in the background under `nice -n 10`, its output kept in a file. |
| release-gate | . | `bash build/with-node.sh bash build/release-gate.sh <vX.Y.Z>` | release manager | The gate before a release: the versions are one version, and the one server reaches every workspace (it calls jawata-studio's gate). |
| install | . | `bash build/with-node.sh npm ci --ignore-scripts` | tester | Installs the dependencies into a fresh worktree (a worktree made with `git worktree add` holds no node_modules; `--ignore-scripts` because the repository's prepare script `scripts/install-hooks.sh` copies into `.git/hooks`, which is no folder in a worktree and makes a plain `npm ci` exit 1, seen 2026-12-20). Once per worktree, before the first package-build; run in the background with the output in a literal log. |
