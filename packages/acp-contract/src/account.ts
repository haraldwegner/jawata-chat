// The local account name a recording must not hold, decided in one place for both refusals (bin/promote and
// scripts/record-engine.mjs).
import { userInfo } from 'node:os';

/**
 * The machine's account name, or the empty string where it names no person: on a GitHub build machine the account is
 * the service account `runner`, an ordinary word that recorded text holds ("the test runner"), and refusing it refused
 * every recording there (v0.2.29's release run). That machine's home directory is still refused by the callers' path
 * checks; on any other machine the account name is returned and refused as before. The name and the environment are
 * parameters so a test can hand in GitHub's.
 */
export function localAccountName(name: string = userInfo().username, env: NodeJS.ProcessEnv = process.env): string {
  return env.GITHUB_ACTIONS === 'true' && name === 'runner' ? '' : name;
}
