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

export { FilterBar, MultiSelect, Select } from '@nalet/design-system';
export type {
  FilterBarProps,
  FilterBarSearch,
  FilterDef,
  MultiSelectOption,
  MultiSelectProps,
  SelectOption,
  SelectProps,
} from '@nalet/design-system';
