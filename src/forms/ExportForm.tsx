import React, { useRef } from 'react';
import { InlineFieldRow, Button, useStyles2 } from '@grafana/ui';
import { GrafanaTheme2, StandardEditorProps } from '@grafana/data';
import { Weathermap } from 'types';
import { css } from '@emotion/css';
import { getExportSvg } from 'exportSvgRegistry';
import { stripMapA11y } from 'a11y';

interface Settings {}

interface Props extends StandardEditorProps<Weathermap, Settings> {}

// FileSaver.js waits 40 s for the same reason.
export const REVOKE_DOWNLOAD_URL_AFTER_MS = 40_000;

export const ExportForm = ({ value, onChange }: Props) => {
  const styles = useStyles2(getStyles);

  // The download anchor is part of this component's own JSX (below) and is
  // driven through a ref. It used to be created, appended to document.body,
  // clicked and removed imperatively — that reaches outside the component's
  // subtree and mutates the document behind React's back, so an unmount or an
  // exception between append and remove would strand the node in the DOM.
  const downloadRef = useRef<HTMLAnchorElement>(null);

  const generateDownloadLink = (href: string, download: string) => {
    const anchor = downloadRef.current;
    if (!anchor) {
      return;
    }
    anchor.href = href;
    anchor.download = download;
    anchor.click();
  };

  const handleSVGExport = async () => {
    // The panel registers its own <svg> (held in a ref) while in edit mode.
    // Never search the global document for it: a document-wide lookup can
    // match another panel's element or Grafana's own.
    const svg = getExportSvg(value.id);

    // The SVG element may be missing (e.g. panel not yet rendered). Guard
    // against it so the editor does not crash on export.
    if (!svg) {
      return;
    }

    // The file holds the drawing only: the map's role and name, and any
    // keyboard focus markup, are for the live panel. Icons are inlined on this
    // clone too, so the live map is never touched.
    const clone = svg.cloneNode(true) as SVGSVGElement;
    stripMapA11y(clone);
    const inlined = new Map<string, string | undefined>();
    const preface = '<?xml version="1.0" standalone="no"?>\r\n';

    // Inline each icon as a data URL so the exported SVG is self-contained.
    // A failed fetch (offline icon host, CORS) keeps the original href and
    // must not abort the whole export.
    const icons = clone.getElementsByTagName('image');
    for (let i = 0; i < icons.length; i++) {
      // href may live on the SVG animated property or a plain (xlink:)href
      // attribute depending on how the image was authored.
      const href = icons[i].href?.baseVal || icons[i].getAttribute('href') || icons[i].getAttribute('xlink:href') || '';
      // data: is already self-contained; blob: is session-scoped and cannot
      // be resolved outside this page — leave both untouched. URL schemes
      // are case-insensitive, so normalize before checking.
      const scheme = href.trim().toLowerCase();
      if (!href || scheme.startsWith('data:') || scheme.startsWith('blob:')) {
        continue;
      }
      try {
        // Resolves relative, root-relative, and absolute URLs correctly
        // (the old origin + '/' + href concatenation broke absolute URLs).
        // Resolve against the document base, as the browser does when it draws
        // the icon: under a Grafana sub-path, <base href="/grafana/"> makes the
        // built-in relative icon paths (public/plugins/...) live there.
        const iconURL = new URL(href, document.baseURI).toString();
        if (!inlined.has(iconURL)) {
          // Cache failures too: one unavailable icon should not be requested
          // again for every node that uses it.
          inlined.set(iconURL, undefined);
          const response = await fetch(iconURL);
          if (response.ok) {
            const blob = await response.blob();
            const dataURL = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result));
              reader.onerror = () => reject(reader.error);
              reader.readAsDataURL(blob);
            });
            inlined.set(iconURL, dataURL);
          }
        }
        const dataURL = inlined.get(iconURL);
        if (dataURL) {
          // Change attributes on the clone, never labels or the live map.
          if (icons[i].hasAttribute('href')) {
            icons[i].setAttribute('href', dataURL);
          }
          if (icons[i].hasAttributeNS('http://www.w3.org/1999/xlink', 'href')) {
            icons[i].setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', dataURL);
          }
        }
      } catch (e) {
        // Keep the original href for this icon and continue with the rest.
        continue;
      }
    }

    const data = new XMLSerializer().serializeToString(clone);
    const svgBlob = new Blob([preface, data], { type: 'image/svg+xml;charset=utf-8' });
    const svgUrl = URL.createObjectURL(svgBlob);

    try {
      generateDownloadLink(svgUrl, `network-weathermap-${new Date().toISOString()}.svg`);
    } finally {
      // Release the backing Blob only once the browser has surely read it. A
      // download can start after the click handler returns (or in the new tab
      // the anchor targets), so a 0 ms revoke could cancel it.
      setTimeout(() => URL.revokeObjectURL(svgUrl), REVOKE_DOWNLOAD_URL_AFTER_MS);
    }
  };

  const handleJSONExport = () => {
    const data = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(value, null, 2));
    generateDownloadLink(data, `network-weathermap-${new Date().toISOString()}.json`);
  };

  if (value) {
    return (
      <React.Fragment>
        <InlineFieldRow>
          <Button onClick={handleSVGExport} className={styles.exportButton}>
            Export SVG
          </Button>
          <Button onClick={handleJSONExport} className={styles.exportJSONButton}>
            Export JSON
          </Button>
        </InlineFieldRow>
        {/*
          Hidden, but rendered and owned by React. href/download are set on it
          immediately before the programmatic click; a display:none anchor still
          activates via HTMLElement.click().
        */}
        <a ref={downloadRef} className={styles.downloadAnchor} target="_blank" rel="noreferrer" aria-hidden="true" />
      </React.Fragment>
    );
  } else {
    return <React.Fragment />;
  }
};

const getStyles = (theme: GrafanaTheme2) => {
  return {
    exportButton: css`
      margin: ${theme.spacing(1)} 0;
      margin-right: ${theme.spacing(1)};
    `,
    exportJSONButton: css`
      margin: ${theme.spacing(1)} 0;
    `,
    downloadAnchor: css`
      display: none;
    `,
  };
};
