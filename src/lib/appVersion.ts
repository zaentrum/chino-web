// The app's version (docs/chino, settings 16.4.6): the one the build was
// given in VITE_APP_VERSION - a release's number or, between releases, the
// commit (.github/workflows/image.yml) - and dev where it was given none.
export const APP_VERSION: string = import.meta.env.VITE_APP_VERSION?.trim() || 'dev';
