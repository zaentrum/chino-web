// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
//
// Every expected sentence below is written out as the spec has it
// (docs/chino, watchlist 8.7.4, 8.10, 8.11; chapter 17's causes), never
// taken from the module's own constants, so a changed word fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIST_NAME_MAX, createFailure, listError, listFailure, listName, nameProblem, ownListEmpty, problemText } from './watchlistCreate.ts';

const lists = [{ name: 'Watchlist' }, { name: 'Sunday nights' }];
const refused = (status: number, said: string) => Object.assign(new Error(said), { status });

/** What a failed answer becomes on screen: listError, then the sentence. */
async function shown(answer: Response, action: 'create' | 'rename' | 'delete', typed = 'Friday'): Promise<string> {
  return problemText(listFailure(await listError(answer), action, typed));
}

const NGINX_502 =
  '<html>\r\n<head><title>502 Bad Gateway</title></head>\r\n<body>\r\n<center><h1>502 Bad Gateway</h1></center>\r\n<hr><center>nginx</center>\r\n</body>\r\n</html>\r\n';

/** Nothing of an answer's body is in what the person reads: not the body,
 *  not a line of it, no markup. */
function noBody(text: string, body: string) {
  assert.ok(!text.includes('<') && !text.includes('>'), text);
  for (const line of body.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    assert.ok(!text.toLowerCase().includes(line.toLowerCase()), `"${line}" from the body shows in "${text}"`);
  }
}

test('8.7.1: an empty name is checked when create list is pressed: "Give the list a name.", under the field', () => {
  assert.deepEqual(nameProblem('', lists), { field: 'Give the list a name.' });
  assert.deepEqual(nameProblem('   ', lists), { field: 'Give the list a name.' });
});

test('8.7.4: a name the account has already, whatever the capitals: "You already have a list called Sunday nights."', () => {
  assert.deepEqual(nameProblem('sunday nights', lists), { field: 'You already have a list called Sunday nights.' });
  assert.deepEqual(nameProblem('  Sunday Nights ', lists), { field: 'You already have a list called Sunday nights.' });
  assert.equal(nameProblem('Friday', lists), null);
  // Kept without the spaces at its ends; at most 60 characters.
  assert.equal(listName('  Friday  '), 'Friday');
  assert.equal(LIST_NAME_MAX, 60);
});

test("8.7.4: the server's answers to a create - a name made on another device since, the account's limit, any other failure", () => {
  assert.deepEqual(createFailure(refused(409, 'name exists'), ' Friday '), { field: 'You already have a list called Friday.' });
  assert.deepEqual(createFailure(refused(409, 'too many lists'), 'Friday'), {
    banner: 'You have as many lists as an account can have. Delete one first.',
  });
  assert.deepEqual(createFailure(refused(503, 'request failed (503)'), 'Friday'), {
    banner: "Couldn't create the list. The server ran into a problem.",
  });
  assert.deepEqual(createFailure(new TypeError('Failed to fetch'), 'Friday'), {
    banner: "Couldn't create the list. Can't reach the server.",
  });
});

test('listError: a 409 "name exists" in plain text, as chino-api writes it - the spec\'s sentence, not the server\'s words', async () => {
  const body = 'name exists';
  assert.equal(await shown(new Response(body, { status: 409 }), 'rename', 'Friday'), 'You already have a list called Friday.');
  assert.equal(await shown(new Response(body, { status: 409 }), 'create', 'Friday'), 'You already have a list called Friday.');
  // The same code in a JSON body.
  assert.equal(
    await shown(new Response(JSON.stringify({ error: body }), { status: 409 }), 'rename', 'Friday'),
    'You already have a list called Friday.',
  );
  noBody(await shown(new Response(body, { status: 409 }), 'rename'), body);
  // Any other 409: the request not accepted, never its words.
  const other = 'list not found';
  const text = await shown(new Response(other, { status: 409 }), 'rename');
  assert.equal(text, "Couldn't rename the list. The server didn't accept the request.");
  noBody(text, other);
});

/** A refusal as chino-api answers it with a code (16.C24, ADR-0023 part 4):
 *  its detail is the server's own line, which the app does not read. */
const coded = (error: string, values: object, detail: string) =>
  new Response(JSON.stringify({ error, values, detail }), { status: 409, headers: { 'Content-Type': 'application/json' } });

const takenCode = () => coded('list_name_taken', { name: 'Friday' }, 'name exists');
const limitCode = () => coded('list_limit', { limit: 50 }, 'too many lists');

test('16.C24: the code list_name_taken, on creating and on renaming - the spec\'s sentence, never the code', async () => {
  for (const action of ['create', 'rename'] as const) {
    const text = await shown(takenCode(), action, ' Friday ');
    assert.equal(text, 'You already have a list called Friday.');
  }
  // Under the name's field, as the old line's answer is.
  assert.deepEqual(createFailure(await listError(takenCode()), 'Friday'), { field: 'You already have a list called Friday.' });
});

test('16.C24: the code list_limit on creating - the limit\'s sentence, never the code', async () => {
  assert.deepEqual(createFailure(await listError(limitCode()), 'Friday'), {
    banner: 'You have as many lists as an account can have. Delete one first.',
  });
});

test('16.C24: a code where it is no case of the request, or one the app does not know, never shows', async () => {
  // Deleting makes no name and no list; renaming meets no limit.
  assert.equal(await shown(takenCode(), 'delete'), "Couldn't delete the list. The server didn't accept the request.");
  assert.equal(await shown(limitCode(), 'rename'), "Couldn't rename the list. The server didn't accept the request.");
  const unknown = await shown(coded('list_something_new', {}, 'a line of the server'), 'create');
  assert.equal(unknown, "Couldn't create the list. The server didn't accept the request.");
});

test('listError: the "too many lists" refusal', async () => {
  const body = 'too many lists';
  const text = await shown(new Response(body, { status: 409 }), 'create');
  assert.equal(text, 'You have as many lists as an account can have. Delete one first.');
  noBody(text, body);
});

test("listError: a 5xx answered by a proxy's HTML page - the cause's sentence, nothing of the page", async () => {
  const del = await shown(new Response(NGINX_502, { status: 502, headers: { 'Content-Type': 'text/html' } }), 'delete');
  assert.equal(del, "Couldn't delete the list. The server ran into a problem.");
  noBody(del, NGINX_502);
  for (const bit of ['502', 'Bad Gateway', 'nginx', 'html']) assert.ok(!del.includes(bit), bit);
  const ren = await shown(new Response(NGINX_502, { status: 502 }), 'rename');
  assert.equal(ren, "Couldn't rename the list. The server ran into a problem.");
  noBody(ren, NGINX_502);
  const err = await listError(new Response(NGINX_502, { status: 502 }));
  assert.equal(err.message, 'request failed (502)');
  assert.equal(err.status, 502);
  // A short plain-text body chino-api doesn't use as a code isn't kept either.
  const short = 'name must be 1..60 chars';
  const bad = await shown(new Response(short, { status: 400 }), 'rename');
  assert.equal(bad, "Couldn't rename the list. The server didn't accept the request.");
  noBody(bad, short);
});

test('listError: an empty body says what its status says', async () => {
  assert.equal(await shown(new Response(null, { status: 500 }), 'delete'), "Couldn't delete the list. The server ran into a problem.");
  assert.equal(await shown(new Response('', { status: 429 }), 'rename'), "Couldn't rename the list. The server is busy.");
});

test('listError: a network failure - nothing answered', () => {
  // fetch rejects before there is an answer to read.
  const offline = new TypeError('Failed to fetch');
  for (const [action, sentence] of [
    ['create', "Couldn't create the list. Can't reach the server."],
    ['rename', "Couldn't rename the list. Can't reach the server."],
    ['delete', "Couldn't delete the list. Can't reach the server."],
  ] as const) {
    const text = problemText(listFailure(offline, action, 'Friday'));
    assert.equal(text, sentence);
    noBody(text, 'Failed to fetch');
  }
});

test("8.10: a list of the person's own with nothing in it - \"nothing in Friday yet\", and where titles come from", () => {
  assert.deepEqual(ownListEmpty('Friday'), {
    title: 'nothing in Friday yet',
    sentence: "Add titles with the arrow beside the bookmark on a title's page.",
  });
  // The list's name keeps its capitals.
  assert.equal(ownListEmpty('Sunday nights').title, 'nothing in Sunday nights yet');
});
