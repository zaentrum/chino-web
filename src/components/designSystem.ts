// The app takes components of @nalet/design-system from here and nowhere else,
// so a component brings its stylesheet with it and the stylesheet is in a
// build only once a page uses one.
//
// The stylesheet's rules are on its own nc- classes, but for custom properties
// on :root, a body rule and the .type-* helpers, none of which changes what the
// app draws (src/lib/designSystem.test.ts). Imported by a component, it comes
// after index.css, so it wins over Tailwind's preflight where the two weigh
// the same, as `[type='button']` and one class do.
import '@nalet/design-system/styles.css';

export { Banner, Button, Card, Field, IconButton, Select, Slider, Switch } from '@nalet/design-system';
export type { BannerProps, ButtonProps, CardProps, FieldProps, IconButtonProps, SelectOption, SelectProps, SliderProps, SwitchProps } from '@nalet/design-system';

/** The `data-nc-screen` of a page on a screen made for touch, where the
 *  design system draws its controls large, 48 px to a touch; none elsewhere.
 *  The design system looks at no pointer itself: the app says it. */
export function ncScreen(): 'touch' | undefined {
  return window.matchMedia?.('(pointer: coarse)').matches ? 'touch' : undefined;
}
