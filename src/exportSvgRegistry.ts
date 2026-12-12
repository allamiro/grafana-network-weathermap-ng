// Hands a panel's rendered <svg> to the Export editor without querying the
// global document. The panel holds its SVG in a ref and registers it here
// while in panel edit mode; ExportForm looks it up by the weathermap id.
//
// A document-wide lookup (document.getElementById) could match an element
// belonging to another panel or to Grafana itself, and breaks if the id is
// ever duplicated, so plugins must not do it.
const svgs = new Map<string, SVGSVGElement>();

export const registerExportSvg = (id: string, el: SVGSVGElement) => {
  svgs.set(id, el);
};

// Only removes the entry if it still points at this element, so a panel that
// unmounts after another instance re-registered the same id cannot evict it.
export const unregisterExportSvg = (id: string, el: SVGSVGElement) => {
  if (svgs.get(id) === el) {
    svgs.delete(id);
  }
};

export const getExportSvg = (id: string): SVGSVGElement | undefined => svgs.get(id);

// Marks what the panel draws only to edit the map: the waypoint drag handles,
// the grid guides, the selected nodes' rings and the VIA nodes' names. Export
// SVG leaves it out, so the file holds the map as a viewer sees it, not the
// editor's handles and graph paper.
export const EDIT_ONLY = 'data-wm-edit-only';

// Holds the stroke a viewer sees on an element the editor strokes otherwise:
// a VIA node's box, which a viewer never sees, and a selected node's border,
// which the editor draws in the node's font color. Export SVG writes it back.
export const VIEW_STROKE = 'data-wm-view-stroke';

// Marks what the panel draws only for viewers: a down link's static ✕
// badges. The editor draws them hidden, so its own drawing stays clear of
// them, and Export SVG shows them.
export const VIEW_ONLY = 'data-wm-view-only';

// Turns a copy of the editor's drawing into the map a viewer sees.
export const stripEditOnly = (root: Element): void => {
  root.querySelectorAll(`[${EDIT_ONLY}]`).forEach((el) => el.remove());
  root.querySelectorAll(`[${VIEW_STROKE}]`).forEach((el) => {
    el.setAttribute('stroke', el.getAttribute(VIEW_STROKE) ?? '');
    el.removeAttribute(VIEW_STROKE);
  });
  root.querySelectorAll(`[${VIEW_ONLY}]`).forEach((el) => {
    el.removeAttribute('display');
    el.removeAttribute(VIEW_ONLY);
  });
};

// Takes out what only the live panel uses: the cursors (a move cursor on
// each node in the editor, a pointer on a link to a dashboard) and the test
// ids. A file has nothing to drag or follow, so a browser showing it must
// not suggest otherwise.
export const stripInteractionMarkup = (root: Element): void => {
  [root, ...Array.from(root.querySelectorAll('*'))].forEach((el) => {
    el.removeAttribute('cursor');
    el.removeAttribute('data-testid');
    const style = (el as SVGElement | HTMLElement).style;
    if (style?.getPropertyValue('cursor')) {
      style.removeProperty('cursor');
      if (style.length === 0) {
        el.removeAttribute('style');
      }
    }
  });
};
