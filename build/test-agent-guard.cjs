'use strict';
/**
 * The test-side guard: it refuses a test run to start a known agent program found outside /tmp.
 *
 * Loaded into every node process of a test run with `node --require build/test-agent-guard.cjs` (the launcher
 * build/with-test-path.sh sets NODE_OPTIONS to do so). It imports nothing from packages/ and changes no source file.
 *
 * When JAWATA_TEST_RUN is 1 at load time it wraps child_process.spawn, spawnSync, execFile, execFileSync, exec and execSync:
 * before the real call it decides the program, and a refusal throws an Error carrying the refusal text. The program is the
 * file argument; for exec and execSync, or for a shell file (sh, bash, zsh, dash, ksh) given -c (also -lc and -l -c), or for
 * spawn with shell true, it is the first word of the command line with its quotes removed.
 */
const path = require('path');
const fs = require('fs');
const childProcess = require('child_process');

const KNOWN_AGENT_PROGRAMS = ['cursor-agent', 'claude', 'claude-agent-acp', 'agy', 'copilot', 'codex'];
const SHELLS = ['sh', 'bash', 'zsh', 'dash', 'ksh'];
const REFUSAL_START = 'A test run refuses to start the agent program';

/**
 * True when a full path lies under /tmp, the folder a test run may start an agent program from.
 * @param {string} full an absolute path
 * @returns {boolean}
 */
function underTmp(full) {
  return full.startsWith('/tmp/');
}

/**
 * The refusal text for an agent program found at a path outside /tmp.
 * @param {string} where the path the program was found at
 * @returns {string}
 */
function refusalAt(where) {
  return `${REFUSAL_START} ${where}: a test run starts agent programs only from /tmp.`;
}

/**
 * Says why a test run must not start the command, or answers nothing when the start may go on.
 * Only a test run (env.JAWATA_TEST_RUN is 1) is refused, only for a known agent program, and only when it lies outside /tmp.
 * @param {string} command the command the process would start
 * @param {Record<string, string | undefined>} env the environment, its PATH and JAWATA_TEST_RUN
 * @param {(path: string) => boolean} isFile true when the path is an existing file
 * @returns {string | undefined} the refusal text, or undefined when the start is allowed
 */
function knownAgentRefusal(command, env, isFile) {
  if (env.JAWATA_TEST_RUN !== '1') {
    return undefined;
  }
  const name = path.basename(command);
  if (!KNOWN_AGENT_PROGRAMS.includes(name)) {
    return undefined;
  }
  if (path.isAbsolute(command)) {
    const full = path.resolve(command);
    return underTmp(full) ? undefined : refusalAt(full);
  }
  for (const entry of (env.PATH || '').split(':')) {
    const candidate = `${entry}/${name}`;
    if (isFile(candidate)) {
      return underTmp(candidate) ? undefined : refusalAt(candidate);
    }
  }
  return `${REFUSAL_START} ${name}: no folder of the PATH holds it, and a login shell would look in the person's own folders.`;
}

/**
 * The first word of a command line, with its quotes removed.
 * @param {string} line a command line
 * @returns {string | undefined}
 */
function firstWord(line) {
  const match = /^\s*("[^"]*"|'[^']*'|\S+)/.exec(String(line));
  if (!match) {
    return undefined;
  }
  const word = match[1];
  if ((word.startsWith('"') && word.endsWith('"')) || (word.startsWith("'") && word.endsWith("'"))) {
    return word.slice(1, -1);
  }
  return word;
}

/**
 * The command line a shell file runs when it is given -c (also -lc and -l -c), or undefined.
 * @param {string} file the program
 * @param {unknown[]} args its arguments
 * @returns {string | undefined}
 */
function shellCommandLine(file, args) {
  if (!SHELLS.includes(path.basename(String(file)))) {
    return undefined;
  }
  const at = args.findIndex(a => /^-[a-zA-Z]*c[a-zA-Z]*$/.test(String(a)));
  return at >= 0 ? String(args[at + 1]) : undefined;
}

/**
 * Throws the refusal for a word when the guard refuses it.
 * @param {string | undefined} word the program to check
 * @param {Record<string, string | undefined>} env the environment the start uses
 */
function check(word, env) {
  if (word === undefined) {
    return;
  }
  const text = knownAgentRefusal(word, env, fs.existsSync);
  if (text) {
    throw new Error(text);
  }
}

/**
 * Decides a spawn-style start (spawn, spawnSync, execFile, execFileSync) before the real call.
 * @param {string} file the program
 * @param {unknown[]} args its arguments
 * @param {object} options the options of the start
 */
function decideProgram(file, args, options) {
  const env = (options && options.env) || process.env;
  const line = shellCommandLine(file, args);
  let word;
  if (line !== undefined) {
    word = firstWord(line);
  } else if (options && options.shell) {
    word = firstWord([file, ...args].join(' '));
  } else {
    word = file;
  }
  check(word, env);
}

/**
 * Splits the optional arguments and options of a spawn-style call.
 * @param {unknown} args the second argument, the arguments or the options
 * @param {unknown} options the third argument, when given
 * @returns {[unknown[], object]}
 */
function argsAndOptions(args, options) {
  if (Array.isArray(args)) {
    return [args, options || {}];
  }
  return [[], args || {}];
}

if (process.env.JAWATA_TEST_RUN === '1') {
  const realSpawn = childProcess.spawn;
  const realSpawnSync = childProcess.spawnSync;
  const realExecFile = childProcess.execFile;
  const realExecFileSync = childProcess.execFileSync;
  const realExec = childProcess.exec;
  const realExecSync = childProcess.execSync;

  childProcess.spawn = function guardedSpawn(file, args, options) {
    const [a, o] = argsAndOptions(args, options);
    decideProgram(file, a, o);
    return realSpawn.apply(this, arguments);
  };
  childProcess.spawnSync = function guardedSpawnSync(file, args, options) {
    const [a, o] = argsAndOptions(args, options);
    decideProgram(file, a, o);
    return realSpawnSync.apply(this, arguments);
  };
  childProcess.execFile = function guardedExecFile(file, args, options) {
    const [a, o] = argsAndOptions(args, options);
    decideProgram(file, a, o);
    return realExecFile.apply(this, arguments);
  };
  childProcess.execFileSync = function guardedExecFileSync(file, args, options) {
    const [a, o] = argsAndOptions(args, options);
    decideProgram(file, a, o);
    return realExecFileSync.apply(this, arguments);
  };
  childProcess.exec = function guardedExec(command, options) {
    check(firstWord(command), (options && options.env) || process.env);
    return realExec.apply(this, arguments);
  };
  childProcess.execSync = function guardedExecSync(command, options) {
    check(firstWord(command), (options && options.env) || process.env);
    return realExecSync.apply(this, arguments);
  };
}

module.exports = { knownAgentRefusal, KNOWN_AGENT_PROGRAMS, REFUSAL_START };
