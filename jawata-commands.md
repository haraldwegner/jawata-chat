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
| install | . | `bash build/with-node.sh npm ci --ignore-scripts` | worker | Installs every package's dependencies from the lock file. `--ignore-scripts` because the root `prepare` script copies a hook into `.git/hooks`, which fails in a worktree where `.git` is a file. |
| relock | . | `bash build/with-node.sh npm install --ignore-scripts` | worker | Brings the lock file and the workspace links in line after a package was added or a dependency line changed; run it once, then `install` is valid again. |
| compile-tests-java | . | `bash build/with-node.sh npm run compile-tests --workspace packages/vscode-java` | worker | Compiles the node tests' modules of the `vscode-java` package (tsc, into packages/vscode-java/out); the `vscode-java` tests read `out/`. Run it before `one-test-file` of a `vscode-java` test after a change to its source. |
| release-gate | . | `bash build/with-node.sh bash build/release-gate.sh <vX.Y.Z>` | release manager | The gate before a release: the versions are one version, and the one server reaches every workspace (it calls jawata-studio's gate). |
| install-heavy | . | `flock /tmp/jawata-heavy.lock bash build/with-node.sh npm ci --ignore-scripts` | worker | The row `install` under the machine-wide lock: one heavy install or build runs at a time across repositories (main's rule of 2026-12-25). |
| build-heavy | . | `flock /tmp/jawata-heavy.lock bash build/with-node.sh npm run build` | worker | The row `build` under the machine-wide lock. |
| root-test-file | . | `bash build/with-node.sh node --test test/<file>.test.mjs` | worker | One test file of the repository root's `test/` folder. |
| pack-closure | . | `bash build/with-node.sh bash scripts/pack-closure.sh <package-name> <out-dir>` | worker | Builds and packs a workspace package together with every workspace package it depends on, into `<out-dir>`, at the checked-out commit (S7pre). |
| install-locked | . | `flock /tmp/jawata-heavy.lock flock /tmp/jawata-chat-build.lock bash build/with-node.sh npm ci --ignore-scripts` | worker | The row `install` under the machine-wide lock first and the chat's own build lock second (sprint 28l S7, worktree row added by the chief engineer; not committed by the chief engineer). |
| relock-locked | . | `flock /tmp/jawata-heavy.lock flock /tmp/jawata-chat-build.lock bash build/with-node.sh npm install --ignore-scripts` | worker | The row `relock` under the same two locks. |
| build-locked | . | `flock /tmp/jawata-heavy.lock flock /tmp/jawata-chat-build.lock bash build/with-node.sh npm run build` | worker | The row `build` under the same two locks. |
| package-build-locked | . | `flock /tmp/jawata-heavy.lock flock /tmp/jawata-chat-build.lock bash build/with-node.sh npm run build --workspace packages/<package>` | worker | The row `package-build` under the same two locks. |
| pack-closure-locked | . | `flock /tmp/jawata-heavy.lock flock /tmp/jawata-chat-build.lock bash build/with-node.sh bash scripts/pack-closure.sh <package-name> <out-dir>` | worker | The row `pack-closure` under the same two locks (it builds the closure). |
| plain-test-file | . | `bash build/with-node.sh node --test packages/vscode/test-plain/<file>.test.mjs` | worker | One plain node test of the `vscode` package (no editor window), in test-plain. It compiles the one module it tests on its own (sprint 28l S7, worktree row added by the chief engineer). |
| typecheck-locked | . | `flock /tmp/jawata-heavy.lock flock /tmp/jawata-chat-build.lock bash build/with-node.sh npm run typecheck` | worker | The row `typecheck` under the same two locks. |
| knip-heavy | . | `flock /tmp/jawata-heavy.lock flock /tmp/jawata-chat-build.lock bash build/with-node.sh npm run knip` | worker | The unused-code check (the first part of `npm test` at the root) under the same two locks. Added by the chief engineer of S7 piece e, to be run once after the screens view provider exists: a finding about the adapter or the page having no caller is expected until then. |
| screens-reach-locked | . | `flock /tmp/jawata-heavy.lock flock /tmp/jawata-chat-build.lock bash build/with-node.sh bash packages/vscode/screens-proof/screens-proof.sh <break>` | tester | The row for a real answer in a real view (S7 e3): an isolated editor window opens the screens view against a stand-in studio, stand-in door and stand-in engine and reads one answer from the page. `<break>` is `none` (setting `jawataChat.screens` true; expected green), `default-setting` (setting left out; the screens view must be absent; expected green), `door-refuses` or `engine-off` (setting true; each expected red). It needs the rows `package-build-locked` (packages/vscode) and `compile-tests` run first. It starts an editor window: not part of `suite`, a tester's run, in the background under `nice -n 10`, alone on the machine. |
| editor-fetch-heavy | . | `flock /tmp/jawata-heavy.lock flock /tmp/jawata-chat-build.lock bash build/with-node.sh bash -c 'timeout 900 node -e "require(\"@vscode/test-electron\").downloadAndUnzipVSCode({version:\"1.148.0\",cachePath:\"/tmp/28l-chat-s7/packages/vscode/.vscode-test\"}).then(p=>console.log(p))" > /tmp/c4-editor-fetch.log 2>&1; echo EXIT=$? >> /tmp/c4-editor-fetch.log'` | worker | The ONLY place that downloads the editor (sprint 28l S7 e3b, row added by the chief engineer; main's pm decided it: the window row `screens-reach-locked` never downloads, it stops with exit 2 when the editor is not cached). Fetches editor 1.148.0 with @vscode/test-electron's `downloadAndUnzipVSCode` into `packages/vscode/.vscode-test` of this worktree, the folder the window row reads, under `timeout 900`, under the same two locks. Run it once, in the background; the log `/tmp/c4-editor-fetch.log` ends with the line `EXIT=<code>`. |
