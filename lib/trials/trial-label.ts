/** What sets two trials of the same app apart, in a couple of words. Only needed once an app has more than one. */
const SHORT_NAMES: Record<string, string> = {
  'crowdcell-campaign-creation': 'Create a campaign',
  'crowdcell-pledge-test': 'Back a campaign',
  'quotacell-pocket-walkthrough': 'Shared budget',
  'quotacell-pudge-feedback': 'Public demo',
};

type Room = {id: string; product: {id: string; name: string}; application: {name: string}};

/** A name of its own for a trial, or nothing when the app's name says it all. */
export function trialLabel(room: Room): string | undefined {
  return SHORT_NAMES[room.id] ?? (room.application.name === room.product.name ? undefined : room.application.name);
}

/** The label, but only when another open trial shares the app. */
export function siblingLabel(room: Room, rooms: readonly Room[]): string | undefined {
  return rooms.some(other => other.id !== room.id && other.product.id === room.product.id) ? trialLabel(room) : undefined;
}
