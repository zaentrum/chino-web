import { useEffect, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import { AlertTriangle, Bug, ChevronRight } from 'lucide-react';
import { COUNTDOWN_CHOICES, countdownText } from '../../lib/settings';
import { changeSetting, usePlaybackSettings, useReadPlaybackSettings } from '../../hooks/usePlaybackSettings';
import { BugReportDialog } from '../BugReportDialog';
import { CouldntLoad } from '../CouldntLoad';
import { LoadingState } from '../LoadingState';
import { devicesOffered, feedbackAvailable } from '../../lib/runtimeConfig';
import { setDevicesShown, useDevicesShown } from '../../hooks/useDevices';
import { settingsSubtitleLanguages } from '../../lib/subtitles';
import { caseOf, couldntLoad, failureReason } from '../../lib/loadFailure';
import { useWatchlistByKind } from '../../hooks/useWatchlistByKind';
import { takeSettingsTarget } from '../../lib/settingsTarget';
import { useHomeRows } from '../../hooks/useHomeRows';
import { HOME_ROWS_GROUP, HOME_ROW_CHOICES } from '../../lib/homeRows';
import { useContributions } from '../../hooks/useContributions';
import { addonsGroup, addsText } from '../../lib/serverAdds';
import { BY_KIND_GROUP, BY_KIND_LABEL, BY_KIND_SAVE_FAILED } from '../../lib/watchlistKinds';
import { audioOptions, sameChoice, subtitleOptions, type LanguageChoice } from '../../lib/settingsLanguages';
import { PAGE_HEADING, PRIVACY_ADDRESS, SETTINGS_LABELS, SETTINGS_WORDS } from '../../lib/chromeWords';
import { Button, Card, Field, Select, Switch, ncScreen } from '../designSystem';
import { APP_VERSION } from '../../lib/appVersion';

/**
 * The server's subtitle languages for Settings (GET
 * /api/v1/subtitles/languages, lib/subtitles.ts settingsSubtitleLanguages):
 * the list, or why it couldn't load, and try again.
 */
function useSubtitleLanguages() {
  const auth = useAuth();
  const token = auth.user?.access_token;
  const [state, setState] = useState<{ list: readonly string[] | null; error: unknown }>({ list: null, error: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!token) return;
    let live = true;
    setState({ list: null, error: null });
    settingsSubtitleLanguages(async () => {
      const r = await fetch('/api/v1/subtitles/languages', { headers: { Authorization: `Bearer ${token}` } });
      return { status: r.status, body: r.ok ? await r.json().catch(() => null) : null };
    })
      .then((list) => {
        if (live) setState({ list, error: null });
      })
      .catch((error: unknown) => {
        if (live) setState({ list: null, error });
      });
    return () => {
      live = false;
    };
    // A renewed bearer asks nothing new; try again does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!token, attempt]);
  return { ...state, retry: () => setAttempt((a) => a + 1) };
}

/**
 * The settings page. Audio, subtitles, the two switches of binge watching and
 * the countdown are the account's where the server keeps them, else this
 * device's (hooks/usePlaybackSettings.ts, docs/chino, settings 16.4.9); a
 * change applies at once, a field at a time.
 *
 * Its groups, in their order (docs/chino, settings 16.3, 16.4; 16.C1):
 * language, binge watching, watchlist, home rows, devices (14.C14), feedback,
 * then the server's addons (19.10), about last (16.4.6); each the design
 * system's card with its
 * name as the title, in two columns from a computer's width on - language
 * alone in the first. A setting is its name and its value or state, with
 * nothing to explain it (16.C36).
 * On a phone the bar shows the back arrow and "settings" in place of the
 * page's heading (ChinoApp, 2.C5).
 */
export function SettingsPage() {
  const [bugDialogOpen, setBugDialogOpen] = useState(false);
  const subtitleLanguages = useSubtitleLanguages();
  // Read again as settings open: they may have changed on another device.
  useReadPlaybackSettings();
  const { settings, refused } = usePlaybackSettings(subtitleLanguages.list);
  // The account's Separate movies and shows, read again as settings open.
  const byKind = useWatchlistByKind(true);
  // The account's rows of home that are switched off, read again as well.
  const homeRows = useHomeRows(true);
  // Opened by manage home on home: the group home is brought into view and
  // takes the focus (docs/chino, home 4.C26).
  useEffect(() => {
    const id = takeSettingsTarget();
    if (!id) return;
    const heading = document.getElementById(`settings-group-${id}`);
    heading?.scrollIntoView({ block: 'start' });
    heading?.focus({ preventScroll: true });
  }, []);
  const binge = settings.binge;
  // The browser's language, one of the person's own, first in the lists.
  const device = typeof navigator === 'undefined' ? null : navigator.languages?.[0] ?? navigator.language ?? null;

  return (
    <div className="max-w-5xl" data-nc-screen={ncScreen()}>
      {/* The page's chrome - its heading, the groups' names, the buttons -
          in the mono face, lowercase; labels in the body face. On a phone the
          bar says its name. */}
      <h1 className={`hidden md:block ${PAGE_HEADING}`}>{SETTINGS_WORDS.heading}</h1>

      <div className="grid gap-6 md:grid-cols-2 md:items-start">
        <div className="space-y-6">
          {/* The server's subtitle languages, named as the player's menus
              name them; every language where the server names none; why,
              where they couldn't load. */}
          <Group title={SETTINGS_WORDS.language}>
            <LanguageSetting
              label={SETTINGS_LABELS.audio}
              value={settings.audio.preferredLang}
              options={audioOptions(settings.audio.preferredLang, device).choices}
              onChange={(v) => changeSetting('audio_language', v)}
            />
            <NotSaved why={refused.audio_language} />
            {subtitleLanguages.error ? (
              <CouldntLoad
                title={couldntLoad('the subtitle languages')}
                error={subtitleLanguages.error}
                onRetry={subtitleLanguages.retry}
                level={3}
              />
            ) : subtitleLanguages.list ? (
              <LanguageSetting
                label={SETTINGS_LABELS.subtitles}
                value={settings.subtitles.preferredLang}
                options={subtitleOptions(subtitleLanguages.list, settings.subtitles.preferredLang, device).choices}
                onChange={(v) => {
                  // The one that shows as set is no change.
                  if (!sameChoice(v, settings.subtitles.preferredLang)) changeSetting('subtitle_language', v);
                }}
              />
            ) : (
              <div className="px-4 py-2.5">
                <LoadingState message="Loading the subtitle languages…" />
              </div>
            )}
            <NotSaved why={refused.subtitle_language} />
          </Group>
        </div>

        <div className="space-y-6">
          <Group title={SETTINGS_WORDS.binge}>
            <Toggle
              label={SETTINGS_LABELS.autoSkipIntro}
              value={binge.autoSkipIntro}
              onChange={(v) => changeSetting('auto_skip_intro', v)}
            />
            <NotSaved why={refused.auto_skip_intro} />
            <Toggle
              label={SETTINGS_LABELS.autoPlayNext}
              value={binge.autoPlayNext}
              onChange={(v) => changeSetting('auto_play_next', v)}
            />
            <NotSaved why={refused.auto_play_next} />
            <SelectField
              label={SETTINGS_LABELS.countdown}
              narrow
              value={String(binge.countdownSec)}
              options={COUNTDOWN_CHOICES.map((n) => ({ value: String(n), label: countdownText(n) }))}
              onChange={(v) => changeSetting('countdown_seconds', Number(v))}
            />
            <NotSaved why={refused.countdown_seconds} />
          </Group>

          {/* The account's, kept by the server, where it keeps it and fills a
              list by kind (docs/chino, settings 16.4.7); left out elsewhere. */}
          {byKind.offered && (
            <Group title={BY_KIND_GROUP}>
              <Toggle
                label={BY_KIND_LABEL}
                value={byKind.saving ?? byKind.on}
                busy={byKind.reading || byKind.saving !== null}
                onChange={(v) => byKind.press(v)}
              />
              <NotSaved why={byKind.saveFailed} />
            </Group>
          )}

          {/* The account's, kept by the server (docs/chino, settings 16.C28):
              a switch for each row of home, all on at first. */}
          {homeRows.offered && (
          <Group title={HOME_ROWS_GROUP} id="home">
            {HOME_ROW_CHOICES.map((row) => (
              <Toggle
                key={row.id}
                label={row.label}
                value={!homeRows.hidden.includes(row.id)}
                busy={homeRows.reading}
                onChange={(v) => homeRows.press(row.id, v)}
              />
            ))}
            <NotSaved why={homeRows.saveFailed} />
          </Group>
          )}

          <DevicesGroup />

          {/* Offered only when this server files reports; otherwise the form would fail. */}
          {feedbackAvailable() && (
            <Group title={SETTINGS_WORDS.feedback}>
              <div className="px-4 py-2.5">
                <Button leading={<Bug className="w-4 h-4" aria-hidden />} onClick={() => setBugDialogOpen(true)}>
                  {SETTINGS_WORDS.reportBug}
                </Button>
              </div>
            </Group>
          )}

          <AddonsGroup />

          <AboutGroup />
        </div>
      </div>

      {bugDialogOpen && <BugReportDialog onClose={() => setBugDialogOpen(false)} />}
    </div>
  );
}

/** Whether this browser shows on the person's other devices (16.3, 14.7.1):
 *  its own, on at first; there where the server tells devices of each other. */
function DevicesGroup() {
  const shown = useDevicesShown();
  if (!devicesOffered()) return null;
  return (
    <Group title={SETTINGS_WORDS.devices}>
      <Toggle label={SETTINGS_LABELS.devicesShown} value={shown} onChange={setDevicesShown} />
    </Group>
  );
}

/** A change the server didn't take, under its setting (16.8): the setting
 *  has gone back. */
function NotSaved({ why }: { why: unknown }) {
  if (!why) return null;
  return (
    <div role="alert" className="flex items-start gap-2 bg-chino-red/10 border border-chino-red/30 px-3 py-2 mx-4 my-2 text-sm">
      <AlertTriangle className="w-4 h-4 text-chino-red mt-0.5 shrink-0" aria-hidden="true" />
      <p>
        <span className="text-white font-medium">{BY_KIND_SAVE_FAILED}</span>{' '}
        <span className="text-chino-text">{failureReason(caseOf(why, 'list'))}</span>
      </p>
    </div>
  );
}

/** A row's name where it is no control: as the switches name theirs, a size
 *  larger on a screen made for touch. */
const ROW_NAME = 'text-[0.8125rem] [[data-nc-screen=touch]_&]:text-sm text-chino-text';

/**
 * What the server's addons add to the app (docs/chino, addons in the apps,
 * 19.10, figure 19.21): the group **addons**, after feedback, where **about**
 * follows (chapter 16), there while the person's list names a contribution.
 * Each addon by its name and, as its value, what it adds; nothing to press.
 * The list is the tab's, for its account, as the rest of the app reads it.
 */
function AddonsGroup() {
  const { contributions } = useContributions();
  const rows = addonsGroup(contributions);
  if (!rows) return null;
  return (
    <Group title={SETTINGS_WORDS.addons}>
      <ul>
        {rows.map((row) => (
          <li key={row.addon} className="flex items-baseline justify-between gap-4 px-4 py-3">
            <span className={`min-w-0 break-words ${ROW_NAME}`}>{row.name}</span>
            <span className="min-w-0 text-right font-mono text-[0.8125rem] text-chino-text">{addsText(row.adds)}</span>
          </li>
        ))}
      </ul>
    </Group>
  );
}

/** The page's last group (16.4.6; 16.C8): the version this build of the app
 *  was given, a name and its value, then the privacy policy, which opens in a
 *  new tab. */
function AboutGroup() {
  return (
    <Group title={SETTINGS_WORDS.about}>
      <dl className="m-0 flex items-baseline justify-between gap-4 px-4 py-3">
        <dt className={ROW_NAME}>{SETTINGS_LABELS.version}</dt>
        <dd className="m-0 min-w-0 break-all font-mono text-[0.8125rem] text-chino-fg">{APP_VERSION}</dd>
      </dl>
      <a
        href={PRIVACY_ADDRESS}
        target="_blank"
        rel="noopener noreferrer"
        className={`flex items-center justify-between gap-4 px-4 py-3 hover:bg-chino-surface-2 chino-focus-inset ${ROW_NAME}`}
      >
        {SETTINGS_LABELS.privacy}
        <ChevronRight aria-hidden className="w-4 h-4 shrink-0" />
      </a>
    </Group>
  );
}

/** A group: the design system's card, its name as the title in its head
 *  (16.3.1), its settings one under the other. */
function Group({ title, id, children }: { title: string; id?: string; children: React.ReactNode }) {
  return (
    <section>
      <Card
        flush
        header={
          <h2 className="m-0" id={id ? `settings-group-${id}` : undefined} tabIndex={id ? -1 : undefined}>
            {title}
          </h2>
        }
      >
        <div className="py-1.5">{children}</div>
      </Card>
    </section>
  );
}

/** A setting that is on or off: the design system's switch after its name, the
 *  whole line taking the press (16.C35). */
function Toggle({
  label,
  value,
  busy = false,
  onChange,
}: {
  label: string;
  value: boolean;
  /** Being read or saved: shown, and not to be pressed until it is done. */
  busy?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <Switch
      label={label}
      labelPlacement="start"
      className={`px-4 py-3.5 ${busy ? '!cursor-wait opacity-70' : ''}`}
      checked={value}
      // Busy, it keeps the keyboard's focus and says so; a press is not taken
      // until it is done (as Delete Account's button does).
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      onChange={(e) => {
        if (!busy) onChange(e.target.checked);
      }}
    />
  );
}

/** A setting of one of several values: the design system's select in a field
 *  with its label, the browser's own list. */
function SelectField({
  label,
  value,
  options,
  narrow = false,
  onChange,
  onFocus,
  onBlur,
}: {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  /** As wide as its few short values need, not as the card. */
  narrow?: boolean;
  onChange: (v: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
}) {
  return (
    <Field label={label} className="px-4 py-2.5">
      <Select
        className={narrow ? '!w-[7.5rem]' : undefined}
        value={value}
        options={[...options]}
        onChange={(e) => onChange(e.target.value)}
        onFocus={onFocus}
        onBlur={onBlur}
      />
    </Field>
  );
}

/** A language setting: its choices in a select, the one set shown as it is
 *  named there ("eng" as English).
 *
 *  While the select has the focus its list keeps the order it had: on a
 *  closed list a typed letter or an arrow picks the next one from where the
 *  value stands, and a list that put each pick first would never be walked
 *  through. Without the focus it is ordered by the value set. */
function LanguageSetting({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly LanguageChoice[];
  onChange: (v: string) => void;
}) {
  // The list as the select took the focus, none without it.
  const [held, setHeld] = useState<readonly LanguageChoice[] | null>(null);
  // Nothing leaves the held list; what it gains meanwhile stands at its end.
  const gained = held ? options.filter((o) => !held.some((h) => sameChoice(h.value, o.value))) : [];
  const shown = held ? [...held, ...gained] : options;
  if (gained.length > 0) setHeld(shown);
  const picked = shown.find((c) => sameChoice(c.value, value))?.value ?? value;
  return (
    <SelectField
      label={label}
      value={picked}
      options={shown}
      onChange={onChange}
      onFocus={() => setHeld(shown)}
      onBlur={() => setHeld(null)}
    />
  );
}
