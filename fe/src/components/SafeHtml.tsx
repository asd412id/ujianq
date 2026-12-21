import React, { useMemo } from 'react';
import DOMPurify from 'dompurify';
import { resolveAssetUrls } from '../utils/Helpers';

export default function SafeHtml({ html = '', as: As = 'div', ...props }: any) {
  const sanitized = useMemo(() => {
    return DOMPurify.sanitize(resolveAssetUrls(html), {
      USE_PROFILES: { html: true }
    });
  }, [html]);

  return <As dangerouslySetInnerHTML={{ __html: sanitized }} {...props} />;
}
