import type {preparedResources} from '../schema';

export const preparedResourceStates = ['available','allocated','disabled','unavailable','expired','retired'] as const;
export type PreparedResourceState = typeof preparedResourceStates[number];

type PreparedResource = Pick<typeof preparedResources.$inferSelect,'assignedSessionId'|'expiresAt'|'retired'|'enabled'|'providerReady'>;

export function preparedResourceState(resource: PreparedResource, integrated: boolean, now = new Date()): PreparedResourceState {
  if (resource.assignedSessionId && (!resource.expiresAt || resource.expiresAt > now)) return 'allocated';
  if (resource.retired) return 'retired';
  if (resource.assignedSessionId && resource.expiresAt && resource.expiresAt <= now) return 'expired';
  if (!resource.enabled) return 'disabled';
  if (integrated && !resource.providerReady) return 'unavailable';
  return 'available';
}

export function countPreparedResourceStates(resources: PreparedResource[], integrated: boolean, now = new Date()) {
  return preparedResourceStates.reduce((counts, state) => {
    counts[state] = resources.filter(resource => preparedResourceState(resource, integrated, now) === state).length;
    return counts;
  }, {} as Record<PreparedResourceState, number>);
}
