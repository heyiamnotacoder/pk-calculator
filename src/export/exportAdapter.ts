export interface DownloadPayload {
  readonly filename: string;
  readonly mimeType: string;
  readonly content: string | Blob;
}

export interface PngRenderOptions {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
}

export interface ExportAdapter {
  download(payload: DownloadPayload): void;
  svgToPngBlob(svgMarkup: string, options: PngRenderOptions): Promise<Blob>;
  print(): void;
}

export interface MemoryExportAdapter extends ExportAdapter {
  readonly downloads: DownloadPayload[];
  readonly pngRenderCalls: PngRenderOptions[];
  printCount: number;
}

export function sanitizeFilenamePart(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned.length > 0 ? cleaned : 'profile';
}

export function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('Unable to read uploaded file.'));
    reader.readAsText(file);
  });
}

export function createMemoryExportAdapter(): MemoryExportAdapter {
  const downloads: DownloadPayload[] = [];
  const pngRenderCalls: PngRenderOptions[] = [];
  const adapter: MemoryExportAdapter = {
    downloads,
    pngRenderCalls,
    printCount: 0,
    download(payload) {
      downloads.push(payload);
    },
    svgToPngBlob(_svgMarkup, options) {
      pngRenderCalls.push(options);
      // Minimal valid 8-byte PNG signature + stub header bytes for jsdom/unit verification
      const pngSignature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
      return Promise.resolve(new Blob([pngSignature], { type: 'image/png' }));
    },
    print() {
      adapter.printCount += 1;
    },
  };
  return adapter;
}

function rasterizeSvgToPngBlob(svgMarkup: string, options: PngRenderOptions): Promise<Blob> {
  const { width, height, scale } = options;
  const pixelWidth = Math.max(1, Math.round(width * scale));
  const pixelHeight = Math.max(1, Math.round(height * scale));

  return new Promise<Blob>((resolve, reject) => {
    const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const image = new Image();

    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          reject(new Error('Could not acquire 2D canvas context for PNG export.'));
          return;
        }
        ctx.scale(scale, scale);
        ctx.drawImage(image, 0, 0, width, height);
        URL.revokeObjectURL(url);

        canvas.toBlob((blob) => {
          if (blob) {
            resolve(blob);
          } else {
            reject(new Error('Canvas failed to encode high-DPI PNG blob.'));
          }
        }, 'image/png');
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };

    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to decode SVG markup for PNG export.'));
    };

    image.src = url;
  });
}

export function createBrowserExportAdapter(): ExportAdapter {
  return {
    download(payload) {
      if (typeof document === 'undefined' || typeof URL === 'undefined') {
        return;
      }
      const blob =
        payload.content instanceof Blob
          ? payload.content
          : new Blob([payload.content], { type: payload.mimeType });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = payload.filename;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    svgToPngBlob(svgMarkup, options) {
      return rasterizeSvgToPngBlob(svgMarkup, options);
    },
    print() {
      if (typeof window !== 'undefined' && typeof window.print === 'function') {
        window.print();
      }
    },
  };
}
