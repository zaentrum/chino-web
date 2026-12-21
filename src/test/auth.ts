// The sign-in of the tests with a DOM, in place of react-oidc-context: one
// person, signed in. A test says `vi.mock('react-oidc-context', ...)` with it.

/** An access token that names its account, as far as the app reads one. */
export const TOKEN = `header.${btoa(JSON.stringify({ sub: 'anna' }))}.signature`;

const AUTH = { isLoading: false, isAuthenticated: true, user: { access_token: TOKEN } };

export const useAuth = () => AUTH;
