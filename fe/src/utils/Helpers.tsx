export const escapeHtml = (str) => {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
};

export const sprintf = (format, ...args) => {
  let index = 0;
  return format.replace(/%[a-zA-Z]/g, match => {
    const arg = args[index++];
    switch (match) {
      case '%s':
        return String(arg);
      case '%d':
        return Number(arg);
      // add additional cases for other format specifiers as needed
      default:
        return match;
    }
  });
}

export const imgTags = (html) => {
  return html?.match(/<img [^>]*src="[^"]*"[^>]*>/gm) ?? [];
};

export const imgSrcs = (html) => {
  return html?.match(/<img [^>]*src="[^"]*"[^>]*>/gm)?.map(x => x.replace(/.*src="([^"]*)".*/, '$1')) ?? [];
}

export const getBuffer = (base64Data) => {
  return base64Data?.replace(/^data:image\/[a-z]+;base64,/, "");
}

export const base64Extension = (base64Data) => {
  return base64Data?.split(';')[0].split('/')[1] ?? null;
};

export const generateColor = (str, alpha = 1) => {
  var rgb = [0, 0, 0];
  for (var i = 0; i < str.length; i++) {
    var v = str.charCodeAt(i);
    rgb[v % 3] = (rgb[i % 3] + (13 * (v % 13))) % 12;
  }
  var r = 4 + rgb[1];
  var g = 4 + rgb[2];
  var b = 4 + rgb[0];
  r = (r * 16) + r;
  g = (g * 16) + g;
  b = (b * 16) + b;
  var color = [r, g, b];
  return 'rgba(' + color[0] + ',' + color[1] + ',' + color[2] + ',' + alpha + ')';
};

export const numberRange = (start, end) => {
  return new Array(end - start + 1).fill(null).map((d, i) => i + start);
}
export const alphabetRange = (start, end) => {
  return new Array(end.charCodeAt(0) - start.charCodeAt(0) + 1).fill(null).map((d, i) => String.fromCharCode(i + start.charCodeAt(0)));
}

export const parseNumber = (number) => {
  const val = String(number).replace(/,/g, '.').replace(/[^0-9.]/g, '');
  return val === '' || (!String(val).includes('.') && isNaN(parseFloat(val))) ? 0 : (String(val).startsWith('0') && !String(val).startsWith('0.') ? parseInt(val) : (String(val).split('.').length - 1 > 1 || String(val).split(',').length - 1 > 0) ? parseFloat(val) : val)
}

export const handleDownload = (path, name, onError = null) => {
  const fileName = name;
  const fail = (error) => {
    if (typeof onError === 'function') {
      onError(error);
    } else {
      console.error('Gagal mengunduh berkas:', error);
    }
  };
  return fetch(path, { credentials: 'include' })
    .then(response => {
      if (!response.ok) {
        throw new Error(`Gagal mengunduh berkas (HTTP ${response.status})`);
      }
      return response.blob();
    })
    .then(blob => {
      const blobUrl = window.URL.createObjectURL(new Blob([blob]));
      const link = document.createElement('a');
      link.href = blobUrl;
      link.setAttribute('download', fileName);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(blobUrl);
      return true;
    })
    .catch((error) => {
      fail(error);
      return false;
    });
};

export const argbToRgb = (argb) => {
  if (typeof argb !== 'string' || argb.length !== 8 || !/^[0-9a-fA-F]{8}$/.test(argb)) {
    // Return a default value or throw an error
    return 'rgb(0, 0, 0)';
  }

  const alpha = parseInt(argb.substring(0, 2), 16) / 255;
  const red = parseInt(argb.substring(2, 4), 16);
  const green = parseInt(argb.substring(4, 6), 16);
  const blue = parseInt(argb.substring(6, 8), 16);
  const r = Math.round((1 - alpha) * 255 + alpha * red);
  const g = Math.round((1 - alpha) * 255 + alpha * green);
  const b = Math.round((1 - alpha) * 255 + alpha * blue);
  return `rgb(${r}, ${g}, ${b})`;
}


export const excelRichTexttoHtml = (richText) => {
  let html = '';
  richText.forEach((text) => {
    if (text.text) {
      const style = text.font;
      const textContent = escapeHtml(text.text);
      let st = 0;
      let styles = '';

      if (style?.bold) {
        st = 1;
        styles = styles === '' ? textContent : styles;
        styles = sprintf('<strong>%s</strong>', styles);
      }
      if (style?.italic) {
        st = 1;
        styles = styles === '' ? textContent : styles;
        styles = sprintf('<em>%s</em>', styles);
      }
      if (style?.underline) {
        st = 1;
        styles = styles === '' ? textContent : styles;
        styles = sprintf('<u>%s</u>', styles);
      }
      if (style?.strikethrough) {
        st = 1;
        styles = styles === '' ? textContent : styles;
        styles = sprintf('<strike>%s</strike>', styles);
      }
      if (style?.color?.argb !== undefined && style?.color?.argb !== 'FF000000') {
        st = 1;
        styles = styles === '' ? textContent : styles;
        styles = sprintf(`<span style="color: ${argbToRgb(style?.color?.argb)}">%s</span>`, styles);
      }
      if (style?.vertAlign === 'superscript') {
        st = 1;
        styles = styles === '' ? textContent : styles;
        styles = sprintf('<sup>%s</sup>', styles);
      }
      if (style?.vertAlign === 'subscript') {
        st = 1;
        styles = styles === '' ? textContent : styles;
        styles = sprintf('<sub>%s</sub>', styles);
      }

      if (!st) {
        html += textContent;
      }
      html += styles;
    }
  });

  return html;
}

export const extractImageFromExcel = (workbook, worksheet) => {
  const images = [];
  for (const image of worksheet.getImages()) {
    // fetch the media item with the data (it seems the imageId matches up with m.index?)
    const img = workbook.model.media.find(m => m.index === image.imageId);
    const base64Image = img.buffer.toString('base64')
    images.push({
      base64Data: base64Image,
      name: img.name,
      extension: img.extension,
      range: image.range
    });
  }
  return images;
}

const copyStylesToDocument = (sourceDoc: Document, targetDoc: Document) => {
  const nodes = Array.from(sourceDoc.querySelectorAll('link[rel="stylesheet"], style'));
  nodes.forEach((node) => {
    targetDoc.head.appendChild(node.cloneNode(true));
  });
};

export const prepareHtml2PdfElement = async (rootEl: any, { timeoutMs = 15000, forceReloadCrossOriginImages = true } = {}) => {
  if (!rootEl) return;

  const imgs: HTMLImageElement[] = Array.from(rootEl.querySelectorAll('img'));
  await Promise.all(imgs.map((img) => {
    return new Promise<void>((resolve) => {
      const src = img?.getAttribute('src') || '';

      if (src && !src.startsWith('data:') && !src.startsWith('blob:')) {
        const hasCrossOrigin = img.getAttribute('crossorigin') || img.getAttribute('crossOrigin');
        if (!hasCrossOrigin) {
          img.setAttribute('crossorigin', 'anonymous');
          if (forceReloadCrossOriginImages) {
            try {
              const abs = img.currentSrc || img.src;
              if (abs) img.src = abs;
            } catch {
              void 0;
            }
          }
        }
      }

      if (img.complete && img.naturalWidth > 0) {
        resolve();
        return;
      }

      let done = false;
      const cleanup = () => {
        if (done) return;
        done = true;
        img.removeEventListener('load', onDone);
        img.removeEventListener('error', onDone);
        clearTimeout(timer);
        resolve();
      };

      const onDone = () => cleanup();
      const timer = setTimeout(() => cleanup(), timeoutMs);

      img.addEventListener('load', onDone);
      img.addEventListener('error', onDone);
    });
  }));
};

export const printElementInNewWindow = async (rootEl, {
  title = document.title,
  timeoutMs = 15000,
  width = 1024,
  height = 768
} = {}) => {
  if (!rootEl || typeof window === 'undefined') return false;

  // Must open immediately from click handler context to avoid popup blocking.
  const printWindow = window.open('', '_blank', `width=${width},height=${height}`);
  if (!printWindow) return false;

  const targetDoc = printWindow.document;
  targetDoc.open();
  targetDoc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head><body></body></html>`);
  targetDoc.close();

  copyStylesToDocument(document, targetDoc);

  const container = targetDoc.createElement('div');
  container.appendChild(rootEl.cloneNode(true));
  targetDoc.body.appendChild(container);

  await prepareHtml2PdfElement(container, { timeoutMs, forceReloadCrossOriginImages: false });

  await new Promise((resolve) => setTimeout(resolve, 50));
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      try {
        if (!printWindow.closed) printWindow.close();
      } catch {
        void 0;
      }
      resolve(true);
    };

    const fallbackTimer = setTimeout(() => {
      if (printWindow.closed) {
        finish();
      } else {
        resolve(true);
      }
    }, 30000);

    printWindow.onafterprint = () => {
      clearTimeout(fallbackTimer);
      finish();
    };

    printWindow.focus();
    try {
      printWindow.print();
    } catch {
      clearTimeout(fallbackTimer);
      finish();
    }
  });
};


export const formatBytes = (bytes) => {
  const b = Number(bytes) || 0;
  if (b <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(b) / Math.log(1024)), units.length - 1);
  const val = b / Math.pow(1024, i);
  return `${val.toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
};

export const splitBytes = (value) => {
  const raw = String(value ?? '').trim();
  if (!raw) return { num: '-', unit: '' };
  if (raw === '\u221e') return { num: '\u221e', unit: '' };
  const parts = raw.split(' ').filter(Boolean);
  return { num: parts[0] ?? raw, unit: parts[1] ?? '' };
};

export const getBackendOrigin = () => {
  if (typeof window === 'undefined') return '';
  const backendBase = String(process.env.REACT_APP_BACKEND_URL || '');
  try {
    return new URL(backendBase, window.location.origin).origin;
  } catch {
    return window.location.origin;
  }
};

export const resolveAssetUrls = (html = '') => {
  const value = String(html ?? '');
  const origin = getBackendOrigin();
  if (!origin) return value;
  return value.replace(/(<img\b[^>]*\bsrc\s*=\s*['"])(\/assets\/[^'"]+)(['"])/gi, `$1${origin}$2$3`);
};

export const relativizeAssetUrls = (html = '') => {
  const value = String(html ?? '');
  const origin = getBackendOrigin();
  if (!origin) return value;
  const escapedOrigin = origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return value.replace(new RegExp(`(<img\\b[^>]*\\bsrc\\s*=\\s*['"])${escapedOrigin}(\\/assets\\/[^'"]+)(['"])`, 'gi'), '$1$2$3');
};