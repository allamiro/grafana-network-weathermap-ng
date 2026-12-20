import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { css, cx } from '@emotion/css';
import { GrafanaTheme2, SelectableValue } from '@grafana/data';
import { getSelectStyles, Icon, Select, useTheme2 } from '@grafana/ui';
import {
  customIconOption,
  iconGroups,
  iconMatches,
  IconOption,
  orderIconGroups,
  searchNamesVendor,
} from './iconPickerOptions';
import { MiddleCut } from './pickerNames';

// The picker for a bundled icon (#557): the node editor's Icon field and the
// port grid generator's. Each option shows a small preview of the icon and a
// readable name; the search also finds an icon by its file name, and lists
// the Vendors set first when it names a vendor. What a node saves is
// unchanged: "<set>/<file>", or "custom_icon".

// How far outside the open menu an option's preview is already drawn, so a
// scrolled list shows icons, not gaps. Browsers that do not know the option
// draw a preview when its row scrolls into the menu.
const PREVIEW_MARGIN = '200px';
const PREVIEW_SIZE = 24;
// The file each preview box draws, from the picker's own list of bundled
// icons, and the file it has drawn. Kept here, not read back from the page,
// so only an address the picker made is ever given to an image.
const previewSrcOf = new WeakMap<Element, string>();
const drawnSrcOf = new WeakMap<Element, string>();
// The open menu of Grafana's Select, on 11.0 as on 13.
const MENU = '[aria-label="Select options menu"]';
// MiddleCut leaves a shorter name whole.
const LONG_NAME = 24;

// The list can hold all 1,133 icons at once, and Grafana draws every row of
// it, so a row costs as little as it can: its preview is an empty box, and
// the picker itself puts the image in the boxes that are on screen. React
// does not know the image: it only ever renders the box.
const drawPreview = (box: Element) => {
  const src = previewSrcOf.get(box);
  if (!src || (drawnSrcOf.get(box) === src && box.firstElementChild)) {
    return;
  }
  const img = document.createElement('img');
  // The name is beside it: the image adds nothing for a screen reader.
  img.alt = '';
  img.width = PREVIEW_SIZE;
  img.height = PREVIEW_SIZE;
  // Before the address, or the browser has already started to load it.
  img.setAttribute('loading', 'lazy');
  img.setAttribute('decoding', 'async');
  img.src = src;
  box.replaceChildren(img);
  drawnSrcOf.set(box, src);
};
const clearPreview = (box: Element) => {
  box.replaceChildren();
  drawnSrcOf.delete(box);
};

// After the browser has painted what was just rendered.
const afterPaint = (run: () => void) => requestAnimationFrame(() => setTimeout(run, 0));

/** Takes a row's preview box when the row is listed, and null when it goes. */
type PreviewRef = (box: HTMLSpanElement | null) => void;

interface Previews {
  ref: PreviewRef;
  /** A preview box of a row that is listed now, if the list is open. */
  listed: () => Element | undefined;
  stop: () => void;
}

// One observer for all the preview boxes of a picker. The boxes are handed
// to it after the list is painted, so the list opens and follows the typing
// first, and the previews come a frame later. Without an observer to ask,
// the browser decides: every image is there, and lazy.
const createPreviews = (): Previews => {
  if (typeof IntersectionObserver === 'undefined') {
    let last: Element | undefined;
    return {
      ref: (box) => {
        if (box) {
          drawPreview(box);
          last = box;
        }
      },
      listed: () => (last?.isConnected ? last : undefined),
      stop: () => {},
    };
  }
  const observer = new IntersectionObserver(
    (entries) => entries.forEach((entry) => (entry.isIntersecting ? drawPreview : clearPreview)(entry.target)),
    { scrollMargin: PREVIEW_MARGIN }
  );
  const watched = new Set<Element>();
  const waiting = new Set<Element>();
  let scheduled = false;
  const update = () => {
    scheduled = false;
    // The boxes of rows that left the list are let go.
    watched.forEach((box) => {
      if (!box.isConnected) {
        observer.unobserve(box);
        watched.delete(box);
      }
    });
    waiting.forEach((box) => {
      if (box.isConnected) {
        observer.observe(box);
        watched.add(box);
      }
    });
    waiting.clear();
  };
  return {
    ref: (box) => {
      if (box) {
        waiting.add(box);
      }
      if (!scheduled) {
        scheduled = true;
        afterPaint(update);
      }
    },
    listed: () => {
      for (const boxes of [waiting, watched]) {
        for (const box of boxes) {
          if (box.isConnected) {
            return box;
          }
        }
      }
      return undefined;
    },
    stop: () => {
      waiting.clear();
      watched.clear();
      observer.disconnect();
    },
  };
};

const PreviewContext = createContext<PreviewRef | undefined>(undefined);

// What react-select hands an option component (its OptionProps, of which
// only these are used; the package is Grafana's own dependency, not ours).
interface OptionProps {
  data: IconOption;
  innerRef?: React.Ref<HTMLDivElement>;
  innerProps: React.HTMLAttributes<HTMLDivElement>;
  isFocused: boolean;
  isSelected: boolean;
}

/** The accessible name of an option: its readable name, then its set. */
export const iconOptionName = (option: Pick<IconOption, 'label' | 'group'>): string =>
  option.group ? `${option.label}, ${option.group}` : option.label;

// One row of the menu, in Grafana's own option styles. Grafana's option
// component draws an option's image as soon as the row exists, and on Grafana
// 11.0 names every row "Select option".
const IconPickerOption = ({ data, innerRef, innerProps, isFocused, isSelected }: OptionProps) => {
  const theme = useTheme2();
  const select = getSelectStyles(theme);
  const styles = getStyles(theme);
  const previewRef = useContext(PreviewContext);
  const imgUrl = data.imgUrl;
  const boxRef = useCallback(
    (box: HTMLSpanElement | null) => {
      if (box && imgUrl) {
        previewSrcOf.set(box, imgUrl);
      }
      previewRef?.(box);
    },
    [imgUrl, previewRef]
  );
  // One object for the row, by Object.assign: the build turns a rest or a
  // spread beside other attributes into helper calls for every row.
  const row = Object.assign({}, innerProps, {
    ref: innerRef,
    className: cx(select.option, isFocused && select.optionFocused, isSelected && select.optionSelected),
    // As Grafana's option does: the row highlights under the pointer by CSS,
    // not by a re-render of the whole list on every mouse move.
    onMouseMove: undefined,
    onMouseOver: undefined,
    role: 'option',
    'aria-selected': innerProps['aria-selected'] ?? isSelected,
    'aria-label': iconOptionName(data),
    'data-testid': 'data-testid Select option',
  });
  return (
    <div {...row}>
      {data.imgUrl ? (
        // Keyed by its file: a row handed another icon gets a new, empty box.
        <span
          key={data.imgUrl}
          ref={boxRef}
          className={styles.preview}
          data-testid="nwm-icon-preview"
          data-nwm-icon={data.imgUrl}
        />
      ) : (
        <span className={styles.preview}>
          <Icon name="link" aria-hidden />
        </span>
      )}
      {/* Two class names side by side, not cx: cx writes a new style for every row. */}
      <div className={`${select.optionBody} ${styles.name}`}>
        {/* A long name is cut in the middle, with the whole name on hover. */}
        {data.label.length > LONG_NAME ? <MiddleCut text={data.label} /> : <span>{data.label}</span>}
      </div>
    </div>
  );
};

// react-select renders every listed option again on each key press and each
// arrow key, with new handlers that do the same as the old ones. A row whose
// icon, focus and selection are the same has nothing to draw again.
const sameRow = (a: OptionProps, b: OptionProps) =>
  a.data === b.data &&
  a.isFocused === b.isFocused &&
  a.isSelected === b.isSelected &&
  a.innerRef === b.innerRef &&
  a.innerProps.id === b.innerProps.id;

// Stable: a new object would remount every option on each render.
const COMPONENTS = { Option: React.memo(IconPickerOption, sameRow) };

// react-select hands the filter its own wrapper around the option.
const filterOption = (option: SelectableValue<string>, typed: string) =>
  iconMatches(((option as { data?: IconOption }).data ?? option) as IconOption, typed);

interface Props {
  /** The id of the search input. */
  inputId: string;
  /** The saved icon, "<set>/<file>" or "custom_icon"; none for no icon. */
  value: string | null | undefined;
  /** The picked icon's value, or undefined when the field is cleared. */
  onChange: (value: string | undefined) => void;
  /** Whether "Custom Icon" (an image address) is offered. */
  allowCustom?: boolean;
  placeholder: string;
  'aria-label'?: string;
  className?: string;
}

export const IconPicker = ({
  inputId,
  value,
  onChange,
  allowCustom = false,
  placeholder,
  className,
  ...rest
}: Props) => {
  const theme = useTheme2();
  const [typed, setTyped] = useState('');
  const options = useMemo(() => {
    const groups: Array<SelectableValue<string>> = orderIconGroups(iconGroups(theme.isLight), typed);
    return allowCustom ? [...groups, customIconOption] : groups;
  }, [theme.isLight, typed, allowCustom]);

  const [previews] = useState(createPreviews);
  useEffect(() => () => previews.stop(), [previews]);

  // A list in a new order is shown from its top. The keyboard is on its
  // first row then (see orderIconGroups), and the list may have been
  // scrolled to the icon the node has: the first row would be off screen.
  // The list is reached from one of its own rows, not looked up in the page.
  const vendorsFirst = searchNamesVendor(typed);
  useLayoutEffect(() => {
    const box = previews.listed();
    const menu = box?.closest(MENU);
    for (let el = box?.parentElement; el && menu?.contains(el); el = el.parentElement) {
      el.scrollTop = 0;
    }
  }, [vendorsFirst, previews]);

  return (
    <PreviewContext.Provider value={previews.ref}>
      <Select<string>
        // Explicit inputId: avoids Grafana 13 options-pane id collisions on
        // bare controls (#167).
        inputId={inputId}
        aria-label={rest['aria-label']}
        options={options}
        value={value || null}
        onChange={(v) => onChange(v ? v.value : undefined)}
        onInputChange={(text) => setTyped(text)}
        filterOption={filterOption}
        components={COMPONENTS}
        className={className}
        placeholder={placeholder}
        isClearable
        menuShouldPortal
      />
    </PreviewContext.Provider>
  );
};

const makeStyles = (theme: GrafanaTheme2) => ({
  preview: css({
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    flex: 'none',
    width: PREVIEW_SIZE,
    height: PREVIEW_SIZE,
    marginRight: theme.spacing(1),
    color: theme.colors.text.secondary,
    '& > img': {
      width: '100%',
      height: '100%',
      objectFit: 'contain',
    },
  }),
  // The name takes the room that is left, and no more: a long one is cut
  // in the middle by MiddleCut instead of widening the menu.
  name: css({
    minWidth: 0,
  }),
});

// The class names of a theme, made once: a row asks for them without a hook.
const stylesByTheme = new WeakMap<GrafanaTheme2, ReturnType<typeof makeStyles>>();
const getStyles = (theme: GrafanaTheme2) => {
  let styles = stylesByTheme.get(theme);
  if (!styles) {
    styles = makeStyles(theme);
    stylesByTheme.set(theme, styles);
  }
  return styles;
};
