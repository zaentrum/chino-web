// The app's UserManager. Every renewal of the sign-in goes through its
// signinSilent - the library's automatic one before the access token runs
// out, a screen's after a 401, the gate's when the tab is seen again - so
// here is where one is told apart as refused or not answered (lib/renewal.ts)
// and where one not answered is tried again.

import { UserManager, type SigninSilentArgs, type User, type UserManagerSettings } from 'oidc-client-ts';
import { GIVE_UP_MS, RENEWAL_LIMIT_MS, RenewalUnanswered, Retries, signInEnded } from '../lib/renewal';

export class RenewingUserManager extends UserManager {
  private readonly retries = new Retries(() => void this.tryAgain());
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
   *  answered. Its request goes on, so a late answer is still kept - also
   *  one that comes after it was given up as the one under way. */
  override signinSilent(args?: SigninSilentArgs): Promise<User | null> {
    if (this.underway) return this.underway;
    const request = this.renewOnce(args);
    let givenUp = false;
    const heard = new Promise<User | null>((resolve, reject) => {
      const limit = setTimeout(() => {
        givenUp = true;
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
    void request.then(over, (error: Error) => {
      over();
      // Refused after it was waited for: nobody waits for this answer.
      if (givenUp && signInEnded(error)) void this.events._raiseSilentRenewError(error);
    });
    return heard;
  }

  override stopSilentRenew(): void {
    this.retries.answered();
    super.stopSilentRenew();
  }

  private async renewOnce(args?: SigninSilentArgs): Promise<User | null> {
    // Without a refresh token the library asks the sign-in page in a frame:
    // no renewal of a token, and reported as before.
    if (!(await this._loadUser())?.refresh_token) return super.signinSilent(args);
    try {
      const user = await super.signinSilent(args);
      this.retries.answered();
      return user;
    } catch (error) {
      if (signInEnded(error)) {
        this.retries.answered();
        throw error;
      }
      this.retries.noAnswer();
      throw new RenewalUnanswered(error);
    }
  }

  private async tryAgain(): Promise<void> {
    // Signed out meanwhile, in this tab or another: nothing to try.
    if (!(await this._loadUser())?.refresh_token) {
      this.retries.answered();
      return;
    }
    try {
      await this.signinSilent();
    } catch (error) {
      // Refused at a later try: the sign-in has ended, and it is told as the
      // library tells a failed automatic renewal.
      if (signInEnded(error)) await this.events._raiseSilentRenewError(error as Error);
    }
  }
}
