import {authenticatedUser} from '../authorization';
import {scenarioPreviewConfig} from './scenario-preview';

export async function scenarioPreviewAccess() {
  const config = scenarioPreviewConfig();
  if (!config) return null;
  if (!config.previewOrigin) return {config, cookie: 'trycove-scenario-owner'};
  const user = await authenticatedUser();
  if (!user || !config.eligibleUsers.includes(user.id)) return null;
  return {config, cookie: `trycove-scenario-${user.id}`};
}
