import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const { ENGINE_SETTING_KEYS, engineSettingsOf, sendEngineSettings, engineSettingsChanged } =
  createRequire(import.meta.url)('../out/engineSettings.js');

const PROFILE = '/home/me/team-format.xml';
const RUNTIME = { name: 'JavaSE-21', path: '/usr/lib/jvm/java-21-openjdk', default: true };
const METHOD = 'workspace/didChangeConfiguration';

/** A reader that answers the given values for their full keys and undefined for the rest. */
function readerOf(values) {
  return (key) => values[key];
}

/**
 * The nested example of the engine's notification shape: a profile path, processing on, and one runtime.
 */
test('engineSettingsOf with a profile, processing on and one runtime answers the nested example shape', () => {
  const message = engineSettingsOf(
    readerOf({
      'jawata.formatter.profile': PROFILE,
      'jawata.annotation.processing': true,
      'jawataJava.runtimes': [RUNTIME],
    }),
  );
  assert.deepEqual(message, {
    settings: {
      jawata: { formatter: { profile: PROFILE }, annotation: { processing: true } },
      jawataJava: { runtimes: [RUNTIME] },
    },
  });
});

/**
 * A reader that knows nothing still yields all three keys, with the defaults.
 */
test('engineSettingsOf with a reader that knows nothing carries all three keys with the defaults', () => {
  const { settings } = engineSettingsOf(readerOf({}));
  assert.equal(settings.jawata.formatter.profile, '');
  assert.equal(settings.jawata.annotation.processing, false);
  assert.deepEqual(settings.jawataJava.runtimes, []);
});

/**
 * Values of the wrong type are replaced by the defaults, not passed on.
 */
test('engineSettingsOf replaces a non-string profile, a non-boolean processing and a non-array runtimes with the defaults', () => {
  const { settings } = engineSettingsOf(
    readerOf({
      'jawata.formatter.profile': 42,
      'jawata.annotation.processing': 'yes',
      'jawataJava.runtimes': { name: 'JavaSE-21' },
    }),
  );
  assert.equal(settings.jawata.formatter.profile, '');
  assert.equal(settings.jawata.annotation.processing, false);
  assert.deepEqual(settings.jawataJava.runtimes, []);
});

/**
 * sendEngineSettings makes exactly one sendNotification call with the method and the message.
 */
test('sendEngineSettings makes exactly one sendNotification call with workspace/didChangeConfiguration and the message', async () => {
  const sent = [];
  const client = {
    sendNotification: async (method, params) => {
      sent.push({ method, params });
    },
  };
  const read = readerOf({ 'jawata.annotation.processing': true });
  await sendEngineSettings(client, read, () => {});
  assert.equal(sent.length, 1);
  assert.equal(sent[0].method, METHOD);
  assert.deepEqual(sent[0].params, engineSettingsOf(read));
});

/**
 * A sendNotification that rejects does not make sendEngineSettings reject, and writes one log line.
 */
test('sendEngineSettings does not reject when sendNotification rejects, and writes one log line', async () => {
  const client = {
    sendNotification: async () => {
      throw new Error('connection closed');
    },
  };
  const logged = [];
  await sendEngineSettings(client, readerOf({}), (line) => logged.push(line));
  assert.equal(logged.length, 1);
  assert.match(logged[0], /connection closed/);
});

/**
 * engineSettingsChanged answers true when only the runtimes key is affected.
 */
test('engineSettingsChanged answers true when only jawataJava.runtimes is affected', () => {
  assert.equal(engineSettingsChanged((key) => key === 'jawataJava.runtimes'), true);
});

/**
 * engineSettingsChanged answers true when only the annotation processing key is affected.
 */
test('engineSettingsChanged answers true when only jawata.annotation.processing is affected', () => {
  assert.equal(engineSettingsChanged((key) => key === 'jawata.annotation.processing'), true);
});

/**
 * engineSettingsChanged answers false when none of the three keys is affected, and asks with the three names.
 */
test('engineSettingsChanged answers false when none of the three keys is affected, asking with the three names', () => {
  const asked = [];
  const changed = engineSettingsChanged((key) => {
    asked.push(key);
    return false;
  });
  assert.equal(changed, false);
  assert.deepEqual(asked.sort(), [...ENGINE_SETTING_KEYS].sort());
  assert.equal(asked.length, 3);
});

/**
 * ENGINE_SETTING_KEYS holds exactly the three names.
 */
test('ENGINE_SETTING_KEYS holds exactly the three names', () => {
  assert.deepEqual(
    [...ENGINE_SETTING_KEYS].sort(),
    ['jawata.annotation.processing', 'jawata.formatter.profile', 'jawataJava.runtimes'],
  );
});
