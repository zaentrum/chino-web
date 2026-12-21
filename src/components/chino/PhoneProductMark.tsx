import { ChevronRight } from 'lucide-react';
import { PHONE_LOOK, PRODUCT_NAME } from '../../lib/phoneFrame';

/** A phone's bar: chino, led by the chevron; it leads home (figure 2.8). */
export function PhoneProductMark({ onHome }: { onHome?: () => void }) {
  return (
    <button type="button" onClick={onHome} className={`md:hidden ${PHONE_LOOK.product}`}>
      <ChevronRight className={PHONE_LOOK.chevron} strokeWidth={3} aria-hidden="true" />
      {PRODUCT_NAME}
    </button>
  );
}
