// Trial definitions carry one long `description`; the interface needs a short title.
// Until the contract has a real `title` field, derive one without altering stored records.
export function deriveTrialTitle(description: string | undefined | null, fallback: string) {
  const text = (description ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return fallback;
  if (text.length <= 64) return text.replace(/[.:;,\s]+$/, '');
  const sentence = text.match(/^(.{12,90}?[.!?])(\s|$)/)?.[1];
  if (sentence && sentence.length <= 90) return sentence.replace(/[.!?]+$/, '');
  const cut = text.slice(0, 64);
  const word = cut.slice(0, cut.lastIndexOf(' ') > 30 ? cut.lastIndexOf(' ') : 64);
  return word.replace(/[.,:;\s]+$/, '') + '…';
}
