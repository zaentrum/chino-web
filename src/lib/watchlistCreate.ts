// Creating a list (docs/chino, watchlist 8.7.1, 8.7.4): what the dialog says
// about a name before it is sent, and about the server's answer. Pure:
// watchlistCreate.test.ts runs it under node --test.

import { caseOf, failureReason } from './loadFailure.ts';

/** The most characters a list's name has (8.7.4); the field takes no more. */
export const LIST_NAME_MAX = 60;

/** What went wrong, and where the dialog says it: under the field, as the
 *  design system's field shows an error, or in an error banner at the
 *  dialog's top. */
export type CreateProblem = { field: string } | { banner: string };

/** "You already have a list called Sunday nights." - the list's name as the
 *  person has it. */
export function nameTaken(name: string): string {
  return `You already have a list called ${name}.`;
}

export const CREATE_WORDS = {
  noName: 'Give the list a name.',
  tooMany: 'You have as many lists as an account can have. Delete one first.',
  failed: "Couldn't create the list.",
} as const;

/** The name as it is kept: without the spaces at its ends. */
export function listName(typed: string): string {
  return typed.trim();
}

/**
 * What the dialog says before it sends the name, checked when create list is
 * pressed: an empty name, or one of the account's lists already has it,
 * whatever the capitals; null where it can be sent.
 */
export function nameProblem(typed: string, lists: readonly { name: string }[]): CreateProblem | null {
  const name = listName(typed);
  if (!name) return { field: CREATE_WORDS.noName };
  const same = lists.find((l) => l.name.trim().toLowerCase() === name.toLowerCase());
  return same ? { field: nameTaken(same.name) } : null;
}

/** What a list's save says when it failed, by what was asked (8.7.4,
 *  8.11). Deleting has no sentence of its own in 8.7.4; it says it as
 *  creating and renaming do. */
export const LIST_FAILED = {
  create: "Couldn't create the list.",
  rename: "Couldn't rename the list.",
  delete: "Couldn't delete the list.",
} as const;

export type ListAction = keyof typeof LIST_FAILED;

/** chino-api's answers for a list it won't take
 *  (internal/http/watchlists.go): the code in `error` (16.C24), or the
 *  line a server without codes writes. */
const NAME_TAKEN = ['list_name_taken', 'name exists'];
const AT_LIMIT = ['list_limit', 'too many lists'];

/** The only words of an answer the app keeps, and only to tell the cases
 *  apart, never to show. */
const LIST_CODES = [...NAME_TAKEN, ...AT_LIMIT];

/**
 * The error a list request's failed answer becomes: its status, and as its
 * message one of chino-api's known codes or "request failed (status)".
 * The answer's body is never kept beyond the code - a proxy's error page or
 * any other text must not reach the screen.
 */
export async function listError(r: Response): Promise<Error & { status: number }> {
  let code = '';
  try {
    const text = (await r.text()).trim().toLowerCase();
    let said = text;
    try {
      const j = JSON.parse(text) as { error?: unknown; message?: unknown } | null;
      said = j && typeof j === 'object' ? String(j.error ?? j.message ?? '') : '';
    } catch {
      // plain text, as chino-api writes it
    }
    code = LIST_CODES.find((c) => c === said.trim()) ?? '';
  } catch {
    // no body: the status says it
  }
  const err = new Error(code || `request failed (${r.status})`) as Error & { status: number };
  err.status = r.status;
  return err;
}

/**
 * What the app says when the server refused a list's save or couldn't make
 * it (8.7.4). chino-api answers 409 with list_name_taken for a name the
 * account already has - a list made on another device since - and with
 * list_limit at the account's limit (before the codes: "name exists" and
 * "too many lists"); anything else couldn't create, rename or delete the
 * list, with the cause's sentence of chapter 17. The error's own words are
 * never shown.
 */
export function listFailure(error: unknown, action: ListAction, typed = ''): CreateProblem {
  const status = (error as { status?: unknown } | null)?.status;
  const said = error instanceof Error ? error.message.trim().toLowerCase() : '';
  if (action !== 'delete' && status === 409 && NAME_TAKEN.includes(said)) return { field: nameTaken(listName(typed)) };
  if (action === 'create' && status === 409 && AT_LIMIT.includes(said)) return { banner: CREATE_WORDS.tooMany };
  const reason = failureReason(caseOf(error, 'list'));
  return { banner: reason ? `${LIST_FAILED[action]} ${reason}` : LIST_FAILED[action] };
}

/** The create dialog's answer to a failed create (listFailure). */
export function createFailure(error: unknown, typed: string): CreateProblem {
  return listFailure(error, 'create', typed);
}

/** The one line a place without a field and a banner of its own shows. */
export function problemText(problem: CreateProblem): string {
  return 'field' in problem ? problem.field : problem.banner;
}

/** A list of the person's own with nothing in it (8.10): its title, the
 *  list's name with its capitals, and where titles come from. The
 *  Watchlist's own empty states are not these. */
export function ownListEmpty(name: string): { title: string; sentence: string } {
  return {
    title: `nothing in ${name} yet`,
    sentence: "Add titles with the arrow beside the bookmark on a title's page.",
  };
}
