// The words about the person's other devices (spec/chino/casting.md 14.10).
// A device's name comes from the network, as people named it, and is never
// re-cased. Pure: deviceAsks.test.ts runs it under node --test.

/** A sender's name as the line over the controls shows it: cut after 32
 *  characters. */
export const SENDER_SHOWN = 32;

export function shownSender(name: string): string {
  const characters = [...name];
  return characters.length <= SENDER_SHOWN ? name : `${characters.slice(0, SENDER_SHOWN).join('')}…`;
}

/** The sender an ask names, "" for none: null, or spaces alone. */
export function senderName(from: string | null): string {
  return from?.trim() ? from : '';
}

/** The line on the device that is controlled. */
export function fromDevice(name: string): string {
  return name ? `from ${shownSender(name)}` : 'from another device';
}
