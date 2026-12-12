import React, { useEffect, useRef } from 'react';
import { UnitPicker } from '@grafana/ui';

type Props = React.ComponentProps<typeof UnitPicker> & {
  // The accessible name of the picker's input, usually its field label.
  label: string;
};

// Grafana's UnitPicker passes no id or name to its input up to 12.x, so a
// field label doesn't reach it there and screen readers name it by its
// placeholder, "Choose". This names every input it renders: the closed one
// and the search box that replaces it while choosing.
export const NamedUnitPicker = ({ label, ...props }: Props) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) {
      return;
    }
    const name = () =>
      el.querySelectorAll('input').forEach((input) => {
        if (input.getAttribute('aria-label') !== label) {
          input.setAttribute('aria-label', label);
        }
      });
    name();
    const observer = new MutationObserver(name);
    observer.observe(el, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [label]);
  return (
    <div ref={ref}>
      <UnitPicker {...props} />
    </div>
  );
};
