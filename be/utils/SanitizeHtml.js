const sanitizeHtml = require('sanitize-html');

const getAllowedTags = () => {
  return [
    'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'sub', 'sup',
    'blockquote',
    'ul', 'ol', 'li',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'pre', 'code',
    'hr',
    'span', 'div',
    'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
    'figure', 'figcaption',
    'a',
    'img'
  ];
};

const getSanitizeOptions = () => {
  return {
    allowedTags: getAllowedTags(),
    allowedAttributes: {
      '*': ['class'],
      a: ['href', 'name', 'target', 'rel'],
      img: ['src', 'alt', 'title', 'width', 'height'],
      table: ['class', 'style', 'border', 'cellpadding', 'cellspacing'],
      td: ['class', 'style', 'colspan', 'rowspan'],
      th: ['class', 'style', 'colspan', 'rowspan'],
      span: ['class', 'style'],
      div: ['class', 'style'],
      p: ['class', 'style']
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: {
      img: ['http', 'https', 'data']
    },
    allowProtocolRelative: false,
    enforceHtmlBoundary: true,
    allowedStyles: {
      '*': {
        'text-align': [/^left$/, /^right$/, /^center$/, /^justify$/],
        color: [/^#[0-9a-fA-F]{3,8}$/],
        'background-color': [/^#[0-9a-fA-F]{3,8}$/],
        'font-weight': [/^\d{3}$/, /^bold$/, /^normal$/],
        'font-style': [/^italic$/, /^normal$/],
        'text-decoration': [/^none$/, /^underline$/, /^line-through$/],
        'vertical-align': [/^sub$/, /^super$/, /^baseline$/]
      }
    },
    transformTags: {
      a: (tagName, attribs) => {
        const a = { ...attribs };
        if (a.target === '_blank') {
          const rel = String(a.rel || '').split(/\s+/).filter(Boolean);
          if (!rel.includes('noopener')) rel.push('noopener');
          if (!rel.includes('noreferrer')) rel.push('noreferrer');
          a.rel = rel.join(' ');
        }
        return { tagName, attribs: a };
      }
    }
  };
};

const sanitizeRichHtml = (html) => {
  if (html === null || html === undefined) return html;
  const value = String(html);
  if (sanitizeHtml) {
    return sanitizeHtml(value, getSanitizeOptions());
  }
  // Fallback: best-effort stripping of the most dangerous constructs.
  return value
    .replace(/<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, '')
    .replace(/<\s*iframe[^>]*>[\s\S]*?<\s*\/\s*iframe\s*>/gi, '')
    .replace(/<\s*object[^>]*>[\s\S]*?<\s*\/\s*object\s*>/gi, '')
    .replace(/<\s*embed[^>]*>[\s\S]*?<\s*\/\s*embed\s*>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');
};

const sanitizePlainText = (text) => {
  if (text === null || text === undefined) return text;
  const value = String(text);
  if (sanitizeHtml) {
    return sanitizeHtml(value, { allowedTags: [], allowedAttributes: {} });
  }
  return value
    .replace(/<[^>]*>/g, '')
    .replace(/javascript:/gi, '');
};

module.exports = {
  sanitizeRichHtml,
  sanitizePlainText
};
