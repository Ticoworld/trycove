/** The label a team put in front of its request, such as "User experience:". It sorts their list and tells a visitor nothing. */
const LABEL = /^(?:user experience|ux|usability|bug(?: report)?|feature(?: request)?|question|feedback|testing|security|documentation|docs|design|help wanted)\s*:\s+/i;

export function displayOpportunityText(value: string) {
  return value.replace(/^\s*[-*]\s+/, '').replace(/\*\*([^*]+)\*\*/g, '$1').replace(LABEL, '');
}
