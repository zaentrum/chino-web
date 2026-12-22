import { useEffect, useId, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import { AlertTriangle, Bug, ChevronDown } from 'lucide-react';
import { COUNTDOWN_CHOICES, DEFAULT_SETTINGS, countdownText, useSettings } from '../../lib/settings';
import { BugReportDialog } from '../BugReportDialog';
import { CouldntLoad } from '../CouldntLoad';
import { LoadingState } from '../LoadingState';
import { feedbackAvailable } from '../../lib/runtimeConfig';
import { SUBTITLE_SETTING_TEXT, settingsSubtitleLanguages } from '../../lib/subtitles';
import { caseOf, couldntLoad, failureReason } from '../../lib/loadFailure';
import { useWatchlistByKind } from '../../hooks/useWatchlistByKind';
import { takeSettingsTarget } from '../../lib/settingsTarget';
import { useHomeRows } from '../../hooks/useHomeRows';
import { HOME_GROUP_LINE, HOME_ROWS_GROUP, HOME_ROW_CHOICES } from '../../lib/homeRows';
import { useContributions } from '../../hooks/useContributions';
import { ADDONS_SENTENCE, addonsGroup, addsText } from '../../lib/serverAdds';
import { BY_KIND_GROUP, BY_KIND_HINT, BY_KIND_LABEL, BY_KIND_SAVE_FAILED } from '../../lib/watchlistKinds';
import { AUDIO_SETTING_TEXT, audioOptions, sameChoice, subtitleOptions, type LanguageOptions } from '../../lib/settingsLanguages';
import {
  CARD,
  CARD_HEAD,
  CARD_TITLE,
  PAGE_HEADING,
  QUIET_BUTTON,
  SELECT_LOOK,
  SETTINGS_HINTS,
  SETTINGS_LABELS,
  SETTINGS_WORDS,
} from '../../lib/chromeWords';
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
 * Client-side settings page. All values live in localStorage; the
 * server doesn't see them and they're per-device — that's the right
 * scope for playback ergonomics like binge auto-skip behaviour.
 *
 * Its groups, in their order (docs/chino, settings 16.3, 16.4; 16.C1):
 * language, binge watching, watchlist, home, feedback, then the server's addons
 * (19.10), about last (16.4.6); each the design system's card with its
 * name as the title, in two columns from a computer's width on - language
 * alone in the first.
 * On a phone the bar shows the back arrow and "settings" in place of the
 * page's heading (ChinoApp, 2.C5).
 */
export function SettingsPage() {
  const [settings, setSettings] = useSettings();
  const [bugDialogOpen, setBugDialogOpen] = useState(false);
  const subtitleLanguages = useSubtitleLanguages();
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

  const updateBinge = (patch: Partial<typeof binge>) =>
    setSettings({ ...settings, binge: { ...binge, ...patch } });

  return (
    <div className="max-w-5xl">
      {/* The page's chrome - its heading, the groups' names, the buttons -
          in the mono face, lowercase; labels and hints in the body face. On
          a phone the bar says its name. */}
      <h1 className={`hidden md:block ${PAGE_HEADING}`}>{SETTINGS_WORDS.heading}</h1>

      <div className="grid gap-6 md:grid-cols-2 md:items-start">
        <div className="space-y-6">
          {/* The server's subtitle languages, named as the player's menus
              name them; every language where the server names none; why,
              where they couldn't load. */}
          <Group title={SETTINGS_WORDS.language}>
            <LanguageSetting
              label={SETTINGS_LABELS.audio}
              hint={AUDIO_SETTING_TEXT}
              value={settings.audio.preferredLang}
              options={audioOptions(settings.audio.preferredLang)}
              onChange={(v) => setSettings({ ...settings, audio: { preferredLang: v } })}
            />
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
                hint={SUBTITLE_SETTING_TEXT}
                value={settings.subtitles.preferredLang}
                options={subtitleOptions(subtitleLanguages.list, settings.subtitles.preferredLang)}
                onChange={(v) => setSettings({ ...settings, subtitles: { preferredLang: v } })}
              />
            ) : (
              <div className="p-4">
                <LoadingState message="Loading the subtitle languages…" />
              </div>
            )}
          </Group>
        </div>

        <div className="space-y-6">
          <Group title={SETTINGS_WORDS.binge}>
            <Toggle
              label="Auto-skip intros"
              help={SETTINGS_HINTS.autoSkipIntro}
              value={binge.autoSkipIntro}
              onChange={(v) => updateBinge({ autoSkipIntro: v })}
            />
            <Toggle
              label="Auto-play next episode"
              help={SETTINGS_HINTS.autoPlayNext}
              value={binge.autoPlayNext}
              onChange={(v) => updateBinge({ autoPlayNext: v })}
            />
            <SelectField
              label={SETTINGS_LABELS.countdown}
              hint={SETTINGS_HINTS.countdown}
              value={String(binge.countdownSec)}
              options={COUNTDOWN_CHOICES.map((n) => ({ value: String(n), label: countdownText(n) }))}
              onChange={(v) => updateBinge({ countdownSec: Number(v) })}
            />
          </Group>

          {/* The account's, kept by the server, where it keeps it and fills a
              list by kind (docs/chino, settings 16.4.7); left out elsewhere. */}
          {byKind.offered && (
            <Group title={BY_KIND_GROUP}>
              <Toggle
                label={BY_KIND_LABEL}
                help={BY_KIND_HINT}
                value={byKind.saving ?? byKind.on}
                busy={byKind.reading || byKind.saving !== null}
                onChange={(v) => byKind.press(v)}
              />
              {byKind.saveFailed ? (
                <div role="alert" className="flex items-start gap-2 bg-chino-red/10 border border-chino-red/30 px-3 py-2 m-4 text-sm">
                  <AlertTriangle className="w-4 h-4 text-chino-red mt-0.5 shrink-0" aria-hidden="true" />
                  <p>
                    <span className="text-white font-medium">{BY_KIND_SAVE_FAILED}</span>{' '}
                    <span className="text-chino-text">{failureReason(caseOf(byKind.saveFailed, 'list'))}</span>
                  </p>
                </div>
              ) : null}
            </Group>
          )}

          {/* The account's, kept by the server (docs/chino, settings 16.C28):
              a switch for each row of home, all on at first. */}
          {homeRows.offered && (
          <Group title={HOME_ROWS_GROUP} id={HOME_ROWS_GROUP} line={HOME_GROUP_LINE}>
            {HOME_ROW_CHOICES.map((row) => (
              <Toggle
                key={row.id}
                label={row.label}
                value={!homeRows.hidden.includes(row.id)}
                busy={homeRows.reading}
                onChange={(v) => homeRows.press(row.id, v)}
              />
            ))}
            {homeRows.saveFailed ? (
              <div role="alert" className="flex items-start gap-2 bg-chino-red/10 border border-chino-red/30 px-3 py-2 m-4 text-sm">
                <AlertTriangle className="w-4 h-4 text-chino-red mt-0.5 shrink-0" aria-hidden="true" />
                <p>
                  <span className="text-white font-medium">{BY_KIND_SAVE_FAILED}</span>{' '}
                  <span className="text-chino-text">{failureReason(caseOf(homeRows.saveFailed, 'list'))}</span>
                </p>
              </div>
            ) : null}
          </Group>
          )}

          {/* Offered only when this server files reports; otherwise the form would fail. */}
          {feedbackAvailable() && (
            <Group title={SETTINGS_WORDS.feedback}>
              <div className="flex items-start justify-between gap-4 p-4">
                <span className="flex-1 block text-xs text-chino-muted leading-relaxed">{SETTINGS_HINTS.feedback}</span>
                <button onClick={() => setBugDialogOpen(true)} className={`shrink-0 ${QUIET_BUTTON}`}>
                  <Bug className="w-4 h-4" aria-hidden />
                  {SETTINGS_WORDS.reportBug}
                </button>
              </div>
            </Group>
          )}

          <AddonsGroup />

          <AboutGroup />
        </div>
      </div>

      <div className="mt-8 pt-6 border-t border-chino-border-2">
        <button onClick={() => setSettings(DEFAULT_SETTINGS)} className={QUIET_BUTTON}>
          {SETTINGS_WORDS.reset}
        </button>
      </div>

      {bugDialogOpen && <BugReportDialog onClose={() => setBugDialogOpen(false)} />}
    </div>
  );
}

/**
 * What the server's addons add to the app (docs/chino, addons in the apps,
 * 19.10, figure 19.21): the group **addons**, after feedback, where **about**
 * follows (chapter 16), there while the person's list names a contribution.
 * Each addon by its name, what it adds under it; nothing to press. The list
 * is the tab's, for its account, as the rest of the app reads it.
 */
function AddonsGroup() {
  const { contributions } = useContributions();
  const rows = addonsGroup(contributions);
  if (!rows) return null;
  return (
    <Group title={SETTINGS_WORDS.addons}>
      <p className="px-4 pt-4 text-xs text-chino-muted leading-relaxed">{ADDONS_SENTENCE}</p>
      <ul className="divide-y divide-chino-border">
        {rows.map((row) => (
          <li key={row.addon} className="p-4">
            <span className="block text-white font-medium break-words">{row.name}</span>
            <span className="block text-xs text-chino-muted mt-1 leading-relaxed">{addsText(row.adds)}</span>
          </li>
        ))}
      </ul>
    </Group>
  );
}

/** The page's last group (16.4.6): the version this build of the app was
 *  given, a name and its value. */
function AboutGroup() {
  return (
    <Group title={SETTINGS_WORDS.about}>
      <dl className="m-0 flex items-baseline justify-between gap-4 p-4">
        <dt className="text-white font-medium">{SETTINGS_LABELS.version}</dt>
        <dd className="m-0 min-w-0 break-all font-mono text-[0.8125rem] text-chino-fg">{APP_VERSION}</dd>
      </dl>
    </Group>
  );
}

/** A group: the design system's card, its name as the title in its head
 *  (16.3.1), its settings one under the other. */
function Group({ title, id, line, children }: { title: string; id?: string; line?: string; children: React.ReactNode }) {
  return (
    <section className={CARD}>
      <div className={CARD_HEAD}>
        <h2 className={CARD_TITLE} id={id ? `settings-group-${id}` : undefined} tabIndex={id ? -1 : undefined}>
          {title}
        </h2>
      </div>
      {/* One line under the heading for the whole group (16.4.8). */}
      {line ? <p className="px-4 pt-4 text-xs text-chino-muted leading-relaxed">{line}</p> : null}
      <div className="divide-y divide-chino-border">{children}</div>
    </section>
  );
}

function Toggle({
  label,
  help,
  value,
  busy = false,
  onChange,
}: {
  label: string;
  help?: string;
  value: boolean;
  /** Being read or saved: shown, and not to be pressed until it is done. */
  busy?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className={`flex items-start justify-between gap-4 p-4 ${busy ? 'cursor-wait opacity-70' : 'cursor-pointer'}`}>
      <span className="flex-1">
        <span className="block text-white font-medium">{label}</span>
        {help ? <span className="block text-xs text-chino-muted mt-1 leading-relaxed">{help}</span> : null}
      </span>
      <span
        className={`relative shrink-0 w-11 h-6 transition-colors ${value ? 'bg-chino-accent' : 'bg-chino-border'}`}
      >
        <input
          type="checkbox"
          checked={value}
          // Busy, it keeps the keyboard's focus and says so; a press is not
          // taken until it is done (as Delete Account's button does).
          aria-busy={busy || undefined}
          aria-disabled={busy || undefined}
          onChange={(e) => {
            if (!busy) onChange(e.target.checked);
          }}
          className="sr-only"
        />
        <span
          className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white transition-transform ${
            value ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </span>
    </label>
  );
}

/** The design system's select in a field: its label, the box with its
 *  choice and the chevron, the browser's own list, and the hint under it;
 *  42 px high on a phone, 34 px from a computer's width on. */
function SelectField({
  label,
  hint,
  value,
  options,
  onChange,
}: {
  label: string;
  hint?: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  const id = useId();
  const hintId = useId();
  return (
    <div className="p-4 flex flex-col gap-2">
      <label htmlFor={id} className="text-[0.8125rem] font-medium text-chino-text">
        {label}
      </label>
      <span className={SELECT_LOOK.box}>
        <select
          id={id}
          value={value}
          aria-describedby={hint ? hintId : undefined}
          onChange={(e) => onChange(e.target.value)}
          className={SELECT_LOOK.control}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden className={SELECT_LOOK.chevron} />
      </span>
      {hint ? (
        <span id={hintId} className="text-xs text-chino-dim leading-relaxed">
          {hint}
        </span>
      ) : null}
    </div>
  );
}

/** A language setting: the few the server names as chips, every language
 *  as the design system's select; its text as the hint (16.4.1). */
function LanguageSetting({
  label,
  hint,
  value,
  options,
  onChange,
}: {
  label: string;
  hint: string;
  value: string;
  options: LanguageOptions;
  onChange: (v: string) => void;
}) {
  if (!options.every) return <ChipRow label={label} hint={hint} value={value} options={options.choices} onChange={onChange} />;
  const picked = options.choices.find((c) => sameChoice(c.value, value))?.value ?? value;
  return <SelectField label={label} hint={hint} value={picked} options={options.choices} onChange={onChange} />;
}

function ChipRow({
  label,
  hint,
  value,
  options,
  onChange,
}: {
  label: string;
  hint: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <div className="p-4">
      <span className="block text-white font-medium mb-3">{label}</span>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const active = sameChoice(o.value, value);
          return (
            <button
              key={o.value}
              onClick={() => onChange(o.value)}
              className={`px-3 py-1 text-xs border transition-colors ${
                active
                  ? 'bg-chino-accent border-chino-accent text-chino-bg'
                  : 'bg-chino-surface border-chino-border text-chino-text hover:bg-chino-surface-2'
              }`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
      <span className="block mt-2 text-xs text-chino-dim leading-relaxed">{hint}</span>
    </div>
  );
}
