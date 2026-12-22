// The app's UserManager. Every renewal of the sign-in goes through its
// signinSilent - the library's automatic one before the access token runs
// out, a screen's after a 401, the gate's when the tab is seen again - so
// here is where one is told apart as refused or not answered (lib/renewal.ts)
// and where one not answered is tried again.

import { User, UserManager, type SigninSilentArgs, type UseRefreshTokenArgs, type UserManagerSettings } from 'oidc-client-ts';
import { subjectOf } from '../lib/streamTokenCache';
import { GIVE_UP_MS, RENEWAL_LIMIT_MS, RenewalUnanswered, Retries, SECOND_LOOK_MS, signInEnded } from '../lib/renewal';

export class RenewingUserManager extends UserManager {
  // A stored sign-in that can't be read is not tried again; its error would
  // quote it.
  private readonly retries = new Retries(() => void this.tryAgain().catch(() => undefined));
  /** The sign-in the app started with, while it is still to be renewed
   *  (auth/startRenewal.ts). */
  startedWith: User | null = null;
  /** What is heard of the renewal under way, kept until its request ends or
   *  is given up (GIVE_UP_MS): who asks meanwhile gets it too, so one refresh
   *  token is not sent twice. */
  private underway: Promise<User | null> | null = null;

  constructor(settings: UserManagerSettings) {
    super(settings);
    window.addEventListener('online', () => this.retries.networkBack());
  }

  /** A 200 with a JSON body and no access token - a page's own words in the
   *  answer's place - is taken by the library for a renewal, and would be
   *  stored over the token there is. */
  override storeUser(user: User | null): Promise<void> {
    if (user && !user.access_token) return Promise.reject(new Error('the sign-in service answered without an access token'));
    return super.storeUser(user);
  }

  /** A renewal nobody answered within RENEWAL_LIMIT_MS counts as not
   *  answered. Its request goes on, so a late answer is still kept - also,
   *  where the headers came within GIVE_UP_MS, one that ends after it. */
  override signinSilent(args?: SigninSilentArgs): Promise<User | null> {
    if (this.underway) return this.underway;
    const request = this.renewOnce(args);
    const heard = new Promise<User | null>((resolve, reject) => {
      const limit = setTimeout(() => {
        this.retries.noAnswer();
        reject(new RenewalUnanswered(new Error('no answer in time')));
      }, RENEWAL_LIMIT_MS);
      void request.then(resolve, reject).finally(() => clearTimeout(limit));
    });
    this.underway = heard;
    const over = () => {
      clearTimeout(giveUp);
      if (this.underway === heard) this.underway = null;
    };
    const giveUp = setTimeout(() => {
      over();
      this.retries.noAnswer();
    }, GIVE_UP_MS);
    void request.then(over, over);
    return heard;
  }

  /** The renewal of `ranOut`, the sign-in the app started with, whose access
   *  token has run out (auth/startRenewal.ts). Ends once the provider has
   *  heard what came of it; fails as signinSilent does. */
  async renewAtStart(ranOut: User): Promise<void> {
    if (await this.takeStored(ranOut)) return;
    // None: signed out in another tab meanwhile.
    if (!(await this.signinSilent())) await this._events.unload();
  }

  /** Takes what another tab stored in the place of `ranOut`: its newer
   *  tokens, a sign-out, or another account's sign-in, which loads the app
   *  anew (auth/tabAccount.ts), run out or not - that one is renewed by the
   *  app started for it. False where there is still a renewal to make. */
  async takeStored(ranOut: User): Promise<boolean> {
    const now = await this._loadUser();
    if (!now || (now.expired && !now.refresh_token)) {
      await this._events.unload();
      return true;
    }
    // Newer or not is told by whether it has run out, not by its refresh
    // token: a service may keep that one.
    const mine = subjectOf(ranOut.access_token);
    const theirs = subjectOf(now.access_token);
    if (now.expired && (mine === null || theirs === null || mine === theirs)) return false;
    this.retries.answered();
    await this._events.load(now);
    return true;
  }

  override stopSilentRenew(): void {
    this.retries.answered();
    super.stopSilentRenew();
  }

  private async renewOnce(args?: SigninSilentArgs): Promise<User | null> {
    // Without a refresh token the library asks the sign-in page in a frame:
    // no renewal of a token, and reported as before.
    const held = await this._loadUser();
    if (!held?.refresh_token) return super.signinSilent(args);
    try {
      // Named here: signinSilent otherwise puts its own unset argument over
      // the library's 10 s, and a later version may not. The request is cut
      // off when it is given up, not while its headers may still come.
      const user = await super.signinSilent({ ...args, silentRequestTimeoutInSeconds: GIVE_UP_MS / 1000 });
      this.retries.answered();
      return user;
    } catch (error) {
      // All tabs share the store. A refresh token may be taken once, so the
      // tab that sent it second is refused while the sign-in holds - maybe
      // before the first one has its tokens: looked at once more.
      let now = await this.inPlaceOf(held.refresh_token);
      if (now === undefined && signInEnded(error)) {
        await new Promise((resolve) => setTimeout(resolve, SECOND_LOOK_MS));
        now = await this.inPlaceOf(held.refresh_token);
      }
      // The sign-in this was sent for is gone: what the store holds in its
      // place is the answer. Another account loads the app anew
      // (auth/tabAccount.ts). One that has run out is no answer: loaded, it
      // would read as signed out, and the gate would go to sign-in while the
      // service may be out of reach. It is left to be renewed, below.
      if (now !== undefined && !now?.expired) {
        this.retries.answered();
        if (now) await this._events.load(now);
        return now;
      }
      // A refusal ends the sign-in only while the token sent is still the
      // stored one.
      if (now === undefined && signInEnded(error)) {
        const waited = this.retries.waiting;
        this.retries.answered();
        // A renewal waited for an answer, and this is it. Who asked may only
        // swallow it (the gate, when the tab is seen again; a late answer has
        // nobody at all), so it is told as the library tells a failed
        // automatic renewal.
        if (waited) await this.events._raiseSilentRenewError(error as Error);
        throw error;
      }
      this.retries.noAnswer();
      throw new RenewalUnanswered(error);
    }
  }

  /** The library's renewal, but its answer is stored only while the store
   *  still holds the refresh token it was sent with: signed out in another
   *  tab, or another sign-in there now, it is about one that is gone. A copy
   *  of oidc-client-ts's own with that check added; renewal.test.tsx fails on
   *  another version of the library, until the two are compared. */
  protected override async _useRefreshToken(args: UseRefreshTokenArgs): Promise<User> {
    const response = await this._client.useRefreshToken({
      timeoutInSeconds: this.settings.silentRequestTimeoutInSeconds,
      ...args,
    });
    const user = new User({ ...args.state, ...response });
    if ((await this.inPlaceOf(args.state.refresh_token)) !== undefined) {
      throw new Error('the sign-in this answer is for is gone');
    }
    await this.storeUser(user);
    await this._events.load(user);
    return user;
  }

  /** What the store holds in the place of the refresh token `sent`: another
   *  sign-in, null once signed out, undefined while it is still there. */
  private async inPlaceOf(sent: string | undefined): Promise<User | null | undefined> {
    const now = await this._loadUser();
    return now && now.refresh_token === sent ? undefined : now;
  }

  private async tryAgain(): Promise<void> {
    // Another account's sign-in may be stored by now, not heard of yet: it is
    // not this tab's to renew.
    if (this.startedWith && (await this.takeStored(this.startedWith))) return;
    // Signed out meanwhile, in this tab or another: nothing to try.
    if (!(await this._loadUser())?.refresh_token) {
      this.retries.answered();
      return;
    }
    // What it comes to is told where it happens (renewOnce).
    await this.signinSilent().catch(() => undefined);
  }
}
