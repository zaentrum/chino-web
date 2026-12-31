import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useAuth } from 'react-oidc-context';
import { Check, Flag } from 'lucide-react';
import { tabMayWrite } from '../auth/tabAccount';
import { wrongTitleOffered } from '../lib/runtimeConfig';
import {
  moreFor,
  pressWrong,
  sendWrong,
  subscribeWrong,
  wrongItemText,
  wrongRead,
  wrongShown,
  type WrongKind,
  type WrongRead,
} from '../lib/wrongTitle';
import { ACTION_FOCUS, ICON_BUTTON } from '../lib/titleActions';
import { ActionMenu } from './ActionMenu';

interface WrongMenuProps {
  id: string;
  kind: WrongKind;
  /** The title's name, or an episode's code: what the button is for. */
  name: string;
  /** The read of the title the page holds: what the server says of it. */
  of: WrongRead;
}

/**
 * The last control of a title's row and of an episode's actions line (docs/
 * chino, title actions 6.5.5): the action menu with its one item, wrong
 * movie, wrong show or wrong episode. A press asks nothing and keeps the menu
 * open; what became of it stands in the item, and nowhere else on the page.
 * Where the server takes no such word there is no button.
 */
export function WrongMenu(props: WrongMenuProps) {
  return wrongTitleOffered() ? <Offered {...props} /> : null;
}

function Offered({ id, kind, name, of }: WrongMenuProps) {
  const auth = useAuth();
  const subscribe = useCallback((changed: () => void) => subscribeWrong(id, changed), [id]);
  const { state, failed } = useSyncExternalStore(subscribe, () => wrongShown(id));
  useEffect(() => wrongRead(id, of.wrong, of.wrongAskedAt), [id, of]);
  // Pressed in this opening of the menu: a screen reader is told what the
  // item says from then on.
  const [pressed, setPressed] = useState(false);
  const text = wrongItemText(kind, state, failed);
  const press = () => {
    setPressed(true);
    void pressWrong(id, async (method) => {
      const token = auth.user?.access_token;
      if (!token || !tabMayWrite(token)) return undefined;
      return sendWrong(fetch, token, id, method);
    });
  };
  const Icon = state === 'reported' ? Check : Flag;
  return (
    <ActionMenu
      label={moreFor(name)}
      count={1}
      announce={pressed ? text : ''}
      onOpenChange={(open) => {
        if (!open) setPressed(false);
      }}
      buttonClassName={`${ICON_BUTTON} ${ACTION_FOCUS} flex items-center justify-center text-chino-text hover:text-chino-fg hover:bg-chino-surface-2`}
    >
      {(item) => (
        <button
          {...item(0)}
          onClick={(e) => {
            e.stopPropagation();
            // Safari gives a pressed button no focus of its own.
            e.currentTarget.focus();
            press();
          }}
          className="w-full flex items-center gap-2 min-h-12 md:min-h-10 px-3 py-1 font-mono text-[0.8125rem] text-left text-chino-text hover:text-chino-fg focus:text-chino-fg hover:bg-chino-surface-2 focus-visible:bg-chino-surface-2 chino-focus-inset scroll-mb-[calc(var(--chino-bottom-clear)+0.5rem)]"
        >
          <Icon aria-hidden className="w-4 h-4 shrink-0" />
          <span className="min-w-0">{text}</span>
        </button>
      )}
    </ActionMenu>
  );
}
