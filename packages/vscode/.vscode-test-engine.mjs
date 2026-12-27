import * as path from 'node:path';

// Contract of engineJarReading({ env, defaultPath, exists, listFolder }):
// - the jar path is env.JAWATA_ENGINE_JAR when that is a non-empty string, else defaultPath;
// - found is exists(path);
// - when not found, version is null and line is "not run: engine jar missing at <path>";
// - when found, version is the number of the org.jawata.mcp-<version>.jar file in
//   listFolder(<folder of the jar> + '/bundles'), or 'unknown' when there is none or listFolder throws;
// - line is "engine jar: <path> version <version>".
export function engineJarReading({ env, defaultPath, exists, listFolder }) {
	const fromEnv = env.JAWATA_ENGINE_JAR;
	const jarPath = typeof fromEnv === 'string' && fromEnv !== '' ? fromEnv : defaultPath;
	const found = exists(jarPath);
	if (!found) {
		return { path: jarPath, found: false, version: null, line: `not run: engine jar missing at ${jarPath}` };
	}
	const version = mcpVersionIn(path.dirname(jarPath) + '/bundles', listFolder);
	return { path: jarPath, found: true, version, line: `engine jar: ${jarPath} version ${version}` };
}

const MCP_JAR_NAME = /^org\.jawata\.mcp-(\d+(?:\.\d+)*)\.jar$/;

function mcpVersionIn(folder, listFolder) {
	let names;
	try {
		names = listFolder(folder);
	} catch {
		return 'unknown';
	}
	for (const name of names) {
		const match = MCP_JAR_NAME.exec(name);
		if (match) return match[1];
	}
	return 'unknown';
}
