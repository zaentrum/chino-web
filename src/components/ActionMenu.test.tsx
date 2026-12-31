// The action menu as an addon's list rows use it. Keys among its items are
// lib/actionMenu.ts; what a browser draws is in browser/.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ContentAction } from '../lib/contributionContent';
import { AddonActionMenu } from './addons/AddonParts';

const action = (key: string): ContentAction => ({ key, label: key, with: {}, danger: false, confirm: '' });
const offered = () => true;
const trigger = () => screen.getByRole('button', { name: 'actions for Gravel Lantern' });
const items = () => screen.getAllByRole('menuitem');

describe('the action menu of an addon’s row', () => {
  afterEach(cleanup);

  it('shows the actions the row has as it opens, not those of its first drawing', () => {
    const view = render(<AddonActionMenu title="Gravel Lantern" actions={[action('pause')]} offered={offered} />);
    view.rerender(<AddonActionMenu title="Gravel Lantern" actions={[action('resume'), action('remove')]} offered={offered} />);
    fireEvent.click(trigger());
    expect(items().map((i) => i.textContent)).toEqual(['resume', 'remove']);
  });

  it('opens again on its first item, whichever had the focus last', () => {
    render(<AddonActionMenu title="Gravel Lantern" actions={[action('pause'), action('remove')]} offered={offered} />);
    fireEvent.click(trigger());
    fireEvent.keyDown(items()[0], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items()[1]);
    fireEvent.keyDown(items()[1], { key: 'Escape' });
    fireEvent.click(trigger());
    expect(document.activeElement).toBe(items()[0]);
    expect(items().map((i) => i.tabIndex)).toEqual([0, -1]);
  });

  it('puts the focus back on its button before the action runs', () => {
    const ran: { from: Element | null; focus: Element | null }[] = [];
    render(
      <AddonActionMenu
        title="Gravel Lantern"
        actions={[action('pause')]}
        offered={offered}
        onAction={(_action, from) => ran.push({ from, focus: document.activeElement })}
      />,
    );
    fireEvent.click(trigger());
    fireEvent.click(items()[0]);
    expect(ran).toEqual([{ from: trigger(), focus: trigger() }]);
  });

  it('keeps the focus where it is at a press on the menu itself', () => {
    render(<AddonActionMenu title="Gravel Lantern" actions={[action('pause')]} offered={offered} />);
    fireEvent.click(trigger());
    // False: the browser is told not to move the focus, to the body here.
    expect(fireEvent.mouseDown(screen.getByRole('menu'))).toBe(false);
  });
});
