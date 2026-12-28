import { AppError } from '../shared/app-error.js';

export function listFlags(settings) {
  return Object.keys(settings.flags ?? {});
}

export function isFeatureEnabled(settings, flagName) {
  const flags = settings.flags ?? {};
  if (!(flagName in flags)) {
    throw new AppError('flags.unknown-flag', `The feature flag ${flagName} is not defined in the settings.`, { flagName });
  }
  return flags[flagName] === true;
}

export function requireFeature(settings, flagName) {
  if (!isFeatureEnabled(settings, flagName)) {
    throw new AppError('flags.disabled', `The feature flag ${flagName} is switched off.`, { flagName });
  }
  return true;
}
