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
| plain-test-file | . | `bash build/with-node.sh node --test packages/vscode/test-plain/<file>.test.mjs` | worker | One plain test file of the `vscode` package (the tests that start no editor, in `packages/vscode/test-plain/`; they compile the source they test with `tsc` into a scratch folder, so no build comes first). The package's `test` script runs them all, then starts the editor (the suite row). Added by the chief engineer of B2-3 at step C3. |
| typecheck | . | `bash build/with-node.sh npm run typecheck` | worker | Type-checks every package, without building. |
| build | . | `bash build/with-node.sh npm run build` | worker | Builds the extensions. |
| suite | . | `bash build/with-node.sh xvfb-run -a npm test` | tester | Everything: the commit hook's own test, the unused-code check, the root tests, and every package's tests. The `vscode` package starts the editor, which wants a display; `xvfb-run -a` gives it one on a machine without. At a checkpoint, not per step. |
| compile-tests | . | `bash build/with-node.sh npm run compile-tests --workspace packages/vscode` | worker | Compiles the editor tests of the `vscode` package (tsc, into packages/vscode/out), which `package-build` does not (it is webpack only). Needed before a run of `vscode-p2` after a change to a test. |
| install | . | `bash build/with-node.sh npm ci --ignore-scripts` | worker | Installs every package's dependencies into a fresh checkout or worktree (no `node_modules` before), from the lock file. `--ignore-scripts` because the root `prepare` script (scripts/install-hooks.sh) copies a git hook into `.git/hooks`, and in a worktree `.git` is a file, so a plain `npm ci` fails there (`cp: failed to access '.git/hooks/commit-msg': Not a directory`, seen 2026-12-20). Its first run in a worktree is the first row to run there: once per worktree, before the first package-build, run in the background with the output in a literal log. |
| editor-tests | packages/vscode | `bash ../../build/with-node.sh xvfb-run -a npx vscode-test --label editor` | worker | The editor tests of the `vscode` package, the `editor` label of `.vscode-test.mjs` (the compiled tests under `out/test`), on a virtual display: run compile-tests and package-build first. Not the whole `suite`. |
| editor-test-label | . | `JAWATA_ENGINE_JAR=<absolute path of an engine jawata.jar> bash build/with-node.sh sh -c 'cd packages/vscode && xvfb-run -a npx vscode-test --label <label>'` | tester | One editor test configuration of the `vscode` package by its label (`editor`, `webview`, `start`, `start-unreachable`; packages/vscode/.vscode-test.mjs), over what `compile-tests` and `package-build` (`<package>` = vscode) last made: run both rows first. `JAWATA_ENGINE_JAR` must name an engine jar that exists: without it `.vscode-test.mjs` looks for `../../../jawata-mcp/build/dist/target/dist/jawata.jar`, which a worktree under /tmp does not have (the `start-unreachable` red of checkpoint C-B2-3 run 3 is probably this; not yet measured). Needs a display (`xvfb-run -a`). Added by the pm of B2 on the chief engineer's reading, not yet run. |
| vscode-p2 | . | `bash build/with-node.sh bash packages/vscode/p2/p2-proof.sh <break>` | worker | The P2 proof of interim cut B1: three scratch engines with stand-in agents, then two isolated editor windows (W1 on a folder without Java, W2 on the Java folder of another workspace), each on a virtual display with its own profile. `<break>` is `none` for the real run and `door-off` for the red run (the engines started without the door). It needs the rows `build` and `package-build` (packages/vscode) run first. It is not part of `suite`: it starts engines. Run it in the background under `nice -n 10`, its output kept in a file. |
| release-gate | . | `bash build/with-node.sh bash build/release-gate.sh <vX.Y.Z>` | release manager | The gate before a release: the versions are one version, and the one server reaches every workspace (it calls jawata-studio's gate). |
| install | . | `bash build/with-node.sh npm ci --ignore-scripts` | tester | Installs the dependencies into a fresh worktree (a worktree made with `git worktree add` holds no node_modules; `--ignore-scripts` because the repository's prepare script `scripts/install-hooks.sh` copies into `.git/hooks`, which is no folder in a worktree and makes a plain `npm ci` exit 1, seen 2026-12-20). Once per worktree, before the first package-build; run in the background with the output in a literal log. |
