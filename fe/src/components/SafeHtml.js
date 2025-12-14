import React, { useMemo } from 'react';
import DOMPurify from 'dompurify';

export default function SafeHtml({ html = '', as: As = 'div', ...props }) {
  const sanitized = useMemo(() => {
    let value = String(html || '');

    if (typeof window !== 'undefined') {
      const backendBase = String(process.env.REACT_APP_BACKEND_URL || '');
      let backendOrigin = window.location.origin;
      try {
        backendOrigin = new URL(backendBase, window.location.origin).origin;
      } catch {
        backendOrigin = window.location.origin;
      }

      if (backendOrigin) {
        value = value.replace(
          /(<img\b[^>]*\bsrc\s*=\s*['"])(\/assets\/[^'"]+)(['"]) /gi,
          `$1${backendOrigin}$2$3 `
        );
        value = value.replace(
          /(<img\b[^>]*\bsrc\s*=\s*['"])(\/assets\/[^'"]+)(['"])/gi,
          `$1${backendOrigin}$2$3`
        );
      }
    }

    return DOMPurify.sanitize(value, {
      USE_PROFILES: { html: true }
    });
  }, [html]);

  return <As dangerouslySetInnerHTML={{ __html: sanitized }} {...props} />;
}
