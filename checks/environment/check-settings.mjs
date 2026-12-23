import { existsSync } from 'node:fs';
import { SETTINGS_FILE, SettingsError } from '../settings.mjs';
import { settingsFor } from '../settings-for.mjs';
import { asObject } from './text-files.mjs';

export function readCheckSettings(project) {
  if (!existsSync(project.pathOf(SETTINGS_FILE))) {
    return { isThere: false, settings: null, given: {}, problem: null };
  }
  try {
    const settings = settingsFor(project.repository, 'fast');
    return { isThere: true, settings, given: asObject(project.readObject(SETTINGS_FILE)), problem: null };
  } catch (error) {
    const problem = error instanceof SettingsError ? error.message : `${SETTINGS_FILE} could not be read.`;
    return { isThere: true, settings: null, given: {}, problem };
  }
}
