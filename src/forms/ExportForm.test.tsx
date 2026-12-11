import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { StandardEditorProps } from '@grafana/data';
import { Weathermap } from 'types';
import { getData, theme } from 'testData';
import { ExportForm, REVOKE_DOWNLOAD_URL_AFTER_MS } from './ExportForm';
import { getExportSvg, registerExportSvg, unregisterExportSvg } from 'exportSvgRegistry';

beforeEach(() => {
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: jest.fn() });
});

test('SVG export does not crash when the SVG element is missing', async () => {
  // Nothing registered for this map: the panel has not rendered in edit mode.
  const value = getData(theme);
  expect(getExportSvg(value.id)).toBeUndefined();

  const createObjectURL = jest.fn(() => 'blob:mock');
  // jsdom does not implement createObjectURL; provide a spy either way.
  (URL as unknown as { createObjectURL: unknown }).createObjectURL = createObjectURL;

  const onChange = jest.fn();
  const props = { value, onChange } as unknown as StandardEditorProps<Weathermap>;
  render(<ExportForm {...props} />);

  // #133 (d8a582d): the click handler is async, so a TypeError on the missing
  // element surfaces as a rejected promise, not a throw from the click. Collect
  // unhandled rejections and console errors so the failure lands in this test
  // instead of whichever test happens to run next.
  const rejections: unknown[] = [];
  const onRejection = (reason: unknown) => rejections.push(reason);
  process.on('unhandledRejection', onRejection);
  const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

  try {
    const button = screen.getByText('Export SVG');
    // Should not throw and should bail out before attempting to build a blob.
    expect(() => fireEvent.click(button)).not.toThrow();
    // Let the async handler settle and Node report any unhandled rejection.
    await new Promise((r) => setTimeout(r, 0));

    expect(rejections).toEqual([]);
    expect(errorSpy).not.toHaveBeenCalled();
    expect(createObjectURL).not.toHaveBeenCalled();
  } finally {
    process.off('unhandledRejection', onRejection);
    errorSpy.mockRestore();
  }
});

// The editor held a hidden <a> with no href until an export filled it in: a
// link with no destination, which assistive technology still finds in the
// options pane. Downloads now go through an anchor that is never put in the
// document, so there is nothing to strand there either (it was once appended
// to document.body and removed again, behind React's back).
describe('the download link', () => {
  const clicked: HTMLAnchorElement[] = [];
  beforeEach(() => {
    clicked.length = 0;
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this);
    });
  });
  afterEach(() => jest.restoreAllMocks());

  test('the Export options hold the two buttons and no link without a destination', () => {
    const value = getData(theme);
    const props = { value, onChange: jest.fn() } as unknown as StandardEditorProps<Weathermap>;
    const { container } = render(<ExportForm {...props} />);

    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Export SVG', 'Export JSON']);
    // An <a> without href has no link role, so a role query cannot see it.
    expect(container.querySelectorAll('a:not([href])')).toHaveLength(0);
    expect(container.querySelectorAll('a')).toHaveLength(0);
  });

  test('Export JSON downloads through a link with a destination, and leaves no node in the document', () => {
    const value = getData(theme);
    const props = { value, onChange: jest.fn() } as unknown as StandardEditorProps<Weathermap>;
    const { container, unmount } = render(<ExportForm {...props} />);
    const before = document.body.innerHTML;

    fireEvent.click(screen.getByRole('button', { name: 'Export JSON' }));

    expect(clicked).toHaveLength(1);
    const [anchor] = clicked;
    expect(anchor.getAttribute('href')).toMatch(/^data:text\/json;charset=utf-8,/);
    expect(JSON.parse(decodeURIComponent(anchor.getAttribute('href')!.split(',')[1]))).toEqual(
      JSON.parse(JSON.stringify(value))
    );
    expect(anchor.download).toMatch(/^network-weathermap-.+\.json$/);
    expect(anchor.target).toBe('_blank');
    expect(anchor.rel).toBe('noreferrer');
    // Never put in the document, so nothing is left behind.
    expect(anchor.isConnected).toBe(false);
    expect(document.body.innerHTML).toBe(before);
    expect(container.querySelectorAll('a')).toHaveLength(0);
    unmount();
  });
});

describe('SVG export URL handling (#203)', () => {
  const registered: Array<[string, SVGSVGElement]> = [];
  // Stands in for the panel: builds its <svg> and registers it the way
  // WeathermapPanel does in edit mode.
  const setupSvg = (value: Weathermap, hrefs: string[]) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    for (const href of hrefs) {
      const image = document.createElementNS('http://www.w3.org/2000/svg', 'image');
      image.setAttribute('href', href);
      svg.appendChild(image);
    }
    registerExportSvg(value.id, svg);
    registered.push([value.id, svg]);
    return svg;
  };

  const clickExport = async () => {
    fireEvent.click(screen.getByText('Export SVG'));
    // let the async handler settle
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());
  };

  afterEach(() => {
    jest.restoreAllMocks();
    registered.splice(0).forEach(([id, el]) => unregisterExportSvg(id, el));
    document.querySelectorAll('svg').forEach((el) => el.remove());
  });

  test('svg export handles absolute icon url fetch failure', async () => {
    const value = getData(theme);
    setupSvg(value, ['https://icons.example.com/broken.svg', 'public/plugins/x/icons/ok.svg']);

    const fetchMock = jest.fn((url: string) =>
      url.includes('broken')
        ? Promise.reject(new Error('network down'))
        : Promise.resolve({
            ok: true,
            text: () => Promise.resolve('<svg/>'),
            blob: () => Promise.resolve(new Blob(['<svg/>'], { type: 'image/svg+xml' })),
          })
    );
    (global as unknown as { fetch: unknown }).fetch = fetchMock;
    const blobSpy = jest.fn(() => 'blob:mock');
    (URL as unknown as { createObjectURL: unknown }).createObjectURL = blobSpy;
    let blobContent = '';
    const RealBlob = global.Blob;
    jest.spyOn(global, 'Blob').mockImplementation((parts?: BlobPart[], opts?: BlobPropertyBag) => {
      blobContent = ((parts ?? []) as string[]).join('');
      return new RealBlob(parts, opts);
    });

    const props = { value, onChange: jest.fn() } as unknown as StandardEditorProps<Weathermap>;
    render(<ExportForm {...props} />);
    await clickExport();

    // Export completed despite the failed absolute fetch...
    expect(blobSpy).toHaveBeenCalled();
    // ...the broken icon keeps its original href...
    expect(blobContent).toContain('https://icons.example.com/broken.svg');
    // ...and the healthy relative icon was inlined.
    expect(blobContent).toContain('data:image/svg+xml;base64,');
    // The absolute URL was fetched as-is, not origin-prefixed.
    expect(fetchMock).toHaveBeenCalledWith('https://icons.example.com/broken.svg');
  });

  test('data: hrefs are not fetched or rewritten (any scheme casing)', async () => {
    const value = getData(theme);
    // Mixed case on one of them: URL schemes are case-insensitive, so DATA:
    // must be recognized the same as data:.
    setupSvg(value, ['data:image/svg+xml;base64,AAAA', 'DATA:image/svg+xml;base64,BBBB']);

    const fetchMock = jest.fn();
    (global as unknown as { fetch: unknown }).fetch = fetchMock;
    const blobSpy = jest.fn(() => 'blob:mock');
    (URL as unknown as { createObjectURL: unknown }).createObjectURL = blobSpy;

    const props = { value, onChange: jest.fn() } as unknown as StandardEditorProps<Weathermap>;
    render(<ExportForm {...props} />);
    await clickExport();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(blobSpy).toHaveBeenCalled();
  });
});

// Grafana review of 1.6.23: plugins must not query the global document. The
// export used document.getElementById(`nw-<id>_`), which can match another
// panel's element (a copied panel keeps the same map id) or Grafana's own.
describe('SVG export takes the panel SVG from the registry, not the document', () => {
  const svgWithImage = (href: string) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const image = document.createElementNS('http://www.w3.org/2000/svg', 'image');
    image.setAttribute('href', href);
    svg.appendChild(image);
    return svg;
  };

  afterEach(() => {
    jest.restoreAllMocks();
    document.querySelectorAll('svg').forEach((el) => el.remove());
  });

  test('exports the registered element even when a decoy with the old id is in the document', async () => {
    const value = getData(theme);
    // A decoy carrying the id the old lookup searched for. If the export ever
    // goes back to the document, it picks this one up.
    const decoy = svgWithImage('data:image/svg+xml;base64,DECOY');
    decoy.setAttribute('id', `nw-${value.id}_`);
    document.body.appendChild(decoy);

    const own = svgWithImage('data:image/svg+xml;base64,OWN');
    registerExportSvg(value.id, own);

    const getById = jest.spyOn(document, 'getElementById');
    const query = jest.spyOn(document, 'querySelector');
    (URL as unknown as { createObjectURL: unknown }).createObjectURL = jest.fn(() => 'blob:mock');
    let blobContent = '';
    const RealBlob = global.Blob;
    jest.spyOn(global, 'Blob').mockImplementation((parts?: BlobPart[], opts?: BlobPropertyBag) => {
      blobContent = ((parts ?? []) as string[]).join('');
      return new RealBlob(parts, opts);
    });

    try {
      const props = { value, onChange: jest.fn() } as unknown as StandardEditorProps<Weathermap>;
      render(<ExportForm {...props} />);
      fireEvent.click(screen.getByText('Export SVG'));
      await new Promise((r) => setTimeout(r, 0));

      expect(blobContent).toContain('OWN');
      expect(blobContent).not.toContain('DECOY');
      expect(getById).not.toHaveBeenCalled();
      expect(query).not.toHaveBeenCalled();
    } finally {
      unregisterExportSvg(value.id, own);
    }
  });

  test('a decoy with the old id alone is not exported', async () => {
    const value = getData(theme);
    const decoy = svgWithImage('data:image/svg+xml;base64,DECOY');
    decoy.setAttribute('id', `nw-${value.id}_`);
    document.body.appendChild(decoy);

    const createObjectURL = jest.fn(() => 'blob:mock');
    (URL as unknown as { createObjectURL: unknown }).createObjectURL = createObjectURL;

    const props = { value, onChange: jest.fn() } as unknown as StandardEditorProps<Weathermap>;
    render(<ExportForm {...props} />);
    fireEvent.click(screen.getByText('Export SVG'));
    await new Promise((r) => setTimeout(r, 0));

    expect(createObjectURL).not.toHaveBeenCalled();
  });
});

describe('self-contained SVG icon export', () => {
  let svg: SVGSVGElement;
  let value: Weathermap;
  let exported: Blob;
  let fetchMock: jest.Mock;
  const readBlob = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(blob);
    });
  const addImage = (href: string, xlink = false) => {
    const image = document.createElementNS('http://www.w3.org/2000/svg', 'image');
    if (xlink) {
      image.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', href);
    } else {
      image.setAttribute('href', href);
    }
    svg.appendChild(image);
  };
  const exportDocument = async () => {
    render(<ExportForm {...({ value, onChange: jest.fn() } as unknown as StandardEditorProps<Weathermap>)} />);
    fireEvent.click(screen.getByText('Export SVG'));
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());
    return new DOMParser().parseFromString(await readBlob(exported), 'image/svg+xml');
  };

  beforeEach(() => {
    value = getData(theme);
    svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    registerExportSvg(value.id, svg);
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: jest.fn((blob: Blob) => {
        exported = blob;
        return 'blob:export';
      }),
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: jest.fn() });
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    fetchMock = jest.fn();
    global.fetch = fetchMock;
  });

  afterEach(() => {
    unregisterExportSvg(value.id, svg);
    jest.restoreAllMocks();
  });

  test.each([
    ['image/png', new Uint8Array([137, 80, 78, 71, 0, 255, 128])],
    ['image/jpeg', new Uint8Array([255, 216, 255, 224, 0, 128])],
    ['image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg"><text>東京 🌍</text></svg>'],
  ])('preserves %s MIME type and bytes', async (mime, content) => {
    addImage('/icon');
    const icon = new Blob([content], { type: mime });
    fetchMock.mockResolvedValue({ ok: true, blob: async () => icon, text: async () => readBlob(icon) });
    const result = await exportDocument();
    const href = result.querySelector('image')!.getAttribute('href')!;
    const expected = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsDataURL(icon);
    });
    expect(href).toBe(expected);
    expect(result.querySelector('parsererror')).toBeNull();
  });

  test('fetches a resolved URL once and rewrites only cloned image attributes', async () => {
    const href = '/icon.svg?a=1&b=2';
    const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    label.textContent = href;
    svg.appendChild(label);
    addImage(href);
    addImage(new URL(href, window.location.origin).toString(), true);
    const before = svg.outerHTML;
    fetchMock.mockResolvedValue({
      ok: true,
      blob: async () => new Blob(['<svg/>'], { type: 'image/svg+xml' }),
      text: async () => '<svg/>',
    });
    const result = await exportDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.querySelector('text')!.textContent).toBe(href);
    for (const image of Array.from(result.querySelectorAll('image'))) {
      const embedded = image.getAttribute('href') || image.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
      expect(embedded).toBe('data:image/svg+xml;base64,PHN2Zy8+');
    }
    expect(svg.outerHTML).toBe(before);
  });

  test.each(['network', 'http'])('attempts a failed URL once (%s) and keeps exporting', async (failure) => {
    addImage('/broken.svg');
    addImage('/broken.svg');
    addImage('/healthy.svg');
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith('/broken.svg')) {
        if (failure === 'network') {
          throw new Error('offline');
        }
        return { ok: false };
      }
      return {
        ok: true,
        blob: async () => new Blob(['<svg/>'], { type: 'image/svg+xml' }),
        text: async () => '<svg/>',
      };
    });
    const result = await exportDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(Array.from(result.querySelectorAll('image')).map((image) => image.getAttribute('href'))).toEqual([
      '/broken.svg',
      '/broken.svg',
      'data:image/svg+xml;base64,PHN2Zy8+',
    ]);
  });

  test('releases the object URL only well after the download is initiated', async () => {
    const timers = jest.spyOn(window, 'setTimeout');
    await exportDocument();
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
    // A 0 ms revoke can cancel a download the browser starts after the click
    // handler returns, so the Blob must outlive the click by seconds.
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    const revoke = timers.mock.calls.find(([, delay]) => delay === REVOKE_DOWNLOAD_URL_AFTER_MS);
    expect(revoke).toBeDefined();
    expect(REVOKE_DOWNLOAD_URL_AFTER_MS).toBeGreaterThanOrEqual(10_000);
    (revoke![0] as () => void)();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:export');
  });

  test('resolves relative icon paths against the document base, as the browser draws them', async () => {
    // Under a Grafana sub-path the page has <base href="/grafana/">, and the
    // built-in icons are saved as relative public/plugins/... paths.
    const base = document.createElement('base');
    base.href = '/grafana/';
    document.head.appendChild(base);
    try {
      addImage('public/plugins/tamirsuliman-weathermap-panel/icons/router.svg');
      fetchMock.mockResolvedValue({
        ok: true,
        blob: async () => new Blob(['<svg/>'], { type: 'image/svg+xml' }),
        text: async () => '<svg/>',
      });
      await exportDocument();
      expect(fetchMock).toHaveBeenCalledWith(
        `${window.location.origin}/grafana/public/plugins/tamirsuliman-weathermap-panel/icons/router.svg`
      );
    } finally {
      base.remove();
    }
  });
});
