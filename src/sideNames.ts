// What the link tooltip calls a side that has no direction label (#596): the
// end its reading was measured at, "at CORE-A", or "A side" when that end has
// no label. The editor shows it as the direction label's placeholder, so the
// field says what the tooltip shows while it is empty.
export const measuredAtName = (endLabel: string | undefined, side: 'A' | 'Z'): string => {
  const end = (endLabel ?? '').replace(/\s+/g, ' ').trim();
  return end ? `at ${end}` : `${side} side`;
};
