import sanitizeHtml from 'sanitize-html';
import { isHttpUrl } from './url.js';
export { isHttpUrl } from './url.js';

export function cleanHtml(html: string) {
  return sanitizeHtml(html, {
    allowedTags: ['p', 'br', 'strong', 'em', 'ul', 'ol', 'li', 'a'],
    allowedAttributes: { a: ['href'] },
    allowedSchemes: ['http', 'https'],
    allowProtocolRelative: false,
    transformTags: {
      a: (_tag, attributes): sanitizeHtml.Tag => ({
        tagName: 'a',
        attribs: attributes.href && isHttpUrl(attributes.href) ? { href: attributes.href } : {},
      }),
    },
  });
}

export function hasText(html: string) {
  return /[^\s\p{Cf}]/u.test(sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} }));
}
