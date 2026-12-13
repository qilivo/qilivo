// Hand-picked follow-up actions, keyed by the stable category/slug used in public URLs.
// Entries follow the SEO architecture where the file format and intended outcome match.
export const relatedPaths: Readonly<Record<string, readonly string[]>> = {
  // PDF tools
  'pdf/flatten': ['pdf/fill-form', 'pdf/extract-text', 'pdf/redact'],
  'pdf/edit-text': ['pdf/annotate', 'pdf/redact', 'pdf/compare'],
  'pdf/merge': ['pdf/reorder', 'pdf/number-pages', 'pdf/bookmarks'],
  'pdf/split': ['pdf/merge', 'pdf/reorder', 'pdf/extract-images'],
  'pdf/reorder': ['pdf/rotate', 'pdf/merge', 'pdf/number-pages'],
  'pdf/number-pages': ['pdf/merge', 'workflows/case-bundle', 'pdf/watermark'],
  'pdf/watermark': ['pdf/sign-copy', 'pdf/number-pages', 'metadata/pdf-remove'],
  'pdf/extract-text': ['ocr/pdf', 'converters/pdf-to-docx', 'ai/local-summary'],
  'pdf/compare': ['pdf/annotate', 'pdf/extract-text', 'documents/compare'],
  'pdf/sign-copy': ['pdf/fill-form', 'pdf/flatten', 'encryption/sign-file'],
  'pdf/fill-form': ['pdf/flatten', 'pdf/sign-copy', 'pdf/edit-text'],
  'pdf/extract-images': ['converters/pdf-to-jpg', 'ocr/image', 'pdf/attachments'],
  'pdf/rotate': ['pdf/reorder', 'converters/pdf-to-jpg', 'pdf/split'],
  'pdf/attachments': ['privacy/document-release', 'pdf/extract-images', 'archives/inspect'],
  'pdf/bookmarks': ['workflows/case-bundle', 'pdf/reorder', 'pdf/split'],
  'pdf/compress': ['converters/pdf-to-jpg', 'pdf/split', 'calculators/storage'],
  'pdf/redact': ['pdf/extract-text', 'metadata/pdf-remove', 'privacy/document-release'],
  'pdf/annotate': ['pdf/compare', 'pdf/edit-text', 'pdf/watermark'],

  // Image tools
  'image/resize': ['image/crop', 'image/compress', 'image/tile'],
  'image/compress': ['image/resize', 'converters/png-to-webp', 'converters/png-to-jpg'],
  'image/watermark': ['image/contact-sheet', 'image/resize', 'metadata/photo-remove'],
  'image/stitch': ['image/contact-sheet', 'image/tile', 'image/watermark'],
  'image/blur-faces': ['image/redact-screenshot', 'video/blur', 'metadata/photo-gps'],
  'image/contact-sheet': ['converters/raw-to-jpg', 'image/stitch', 'converters/jpg-to-pdf'],
  'image/crop': ['image/resize', 'image/tile', 'image/compress'],
  'image/redact-screenshot': ['image/blur-faces', 'pdf/redact', 'metadata/photo-remove'],
  'image/compare': ['accessibility/color-vision', 'image/resize', 'converters/png-to-jpg'],
  'image/background-removal': ['converters/jpg-to-png', 'design/favicon', 'image/crop'],
  'image/tile': ['image/stitch', 'image/resize', 'image/crop'],
  'image/animated-gif': ['image/compress-gif', 'video/gif', 'image/stitch'],
  'image/compress-gif': ['image/animated-gif', 'video/gif', 'calculators/storage'],

  // Audio tools
  'audio/join': ['audio/trim', 'audio/normalize', 'converters/wav-to-mp3'],
  'audio/silence': ['audio/trim', 'audio/join', 'audio/normalize'],
  'audio/trim': ['audio/silence', 'audio/join', 'audio/mute-sections'],
  'audio/compress': ['converters/wav-to-mp3', 'audio/normalize', 'calculators/storage'],
  'audio/waveform': ['audio/trim', 'audio/silence', 'audio/normalize'],
  'audio/normalize': ['audio/waveform', 'audio/silence', 'audio/compress'],
  'audio/mute-sections': ['transcription/transcript-redact', 'audio/trim', 'transcription/audio'],

  // Video tools
  'video/mute': ['video/blur', 'metadata/video-remove', 'video/compress'],
  'video/blur': ['video/mute', 'video/trim', 'metadata/video-remove'],
  'video/frames': ['video/gif', 'image/contact-sheet', 'video/trim'],
  'video/subtitles': ['transcription/subtitles', 'transcription/subtitle-convert', 'video/compress'],
  'video/trim': ['video/frames', 'video/compress', 'audio/trim'],
  'video/gif': ['image/compress-gif', 'image/animated-gif', 'video/frames'],
  'video/compress': ['converters/video-to-mp4', 'video/trim', 'calculators/storage'],

  // Document tools
  'documents/compare': ['documents/sanitize-revisions', 'documents/inspect-hidden', 'documents/extract-text'],
  'documents/markdown-preview': ['documents/convert-markdown', 'accessibility/reading', 'developer/diff'],
  'documents/sanitize-revisions': ['documents/inspect-hidden', 'metadata/office-remove', 'documents/compare'],
  'documents/epub-reader': ['accessibility/reading', 'documents/markdown-preview'],
  'documents/extract-text': ['documents/convert-markdown', 'documents/epub-reader', 'ai/local-summary'],
  'documents/convert-markdown': ['documents/markdown-preview', 'documents/extract-text', 'converters/pdf-to-docx'],
  'documents/inspect-hidden': ['documents/sanitize-revisions', 'metadata/office-remove', 'workflows/press-release'],

  // File converters
  'converters/svg-to-png': ['design/favicon', 'converters/png-to-webp', 'image/resize'],
  'converters/pdf-to-excel': ['spreadsheets/bank-to-csv', 'spreadsheets/xlsx-to-csv', 'converters/excel-to-pdf'],
  'converters/png-to-jpg': ['converters/jpg-to-png', 'image/compress', 'converters/png-to-webp'],
  'converters/avif-to-jpg': ['converters/heic-to-jpg', 'converters/webp-to-jpg', 'image/compress'],
  'converters/pdf-to-jpg': ['converters/jpg-to-pdf', 'pdf/extract-images', 'converters/pdf-to-slides'],
  'converters/jpg-to-pdf': ['converters/pdf-to-jpg', 'pdf/merge', 'ocr/pdf'],
  'converters/heic-to-jpg': ['converters/raw-to-jpg', 'converters/avif-to-jpg', 'metadata/photo-remove'],
  'converters/jpg-to-png': ['converters/png-to-jpg', 'image/background-removal', 'converters/png-to-webp'],
  'converters/png-to-webp': ['converters/webp-to-png', 'converters/webp-to-jpg', 'converters/png-to-svg'],
  'converters/webp-to-png': ['converters/png-to-webp', 'converters/webp-to-jpg', 'image/background-removal'],
  'converters/png-to-svg': ['converters/svg-to-png', 'design/favicon', 'design/palette'],
  'converters/mp4-to-mp3': ['audio/trim', 'metadata/audio-tags', 'transcription/audio'],
  'converters/pdf-to-docx': ['converters/word-to-pdf', 'pdf/extract-text', 'pdf/edit-text'],
  'converters/raw-to-jpg': ['converters/heic-to-jpg', 'metadata/photo-view', 'metadata/photo-gps'],
  'converters/webp-to-jpg': ['converters/webp-to-png', 'converters/png-to-jpg', 'image/compress'],
  'converters/wav-to-mp3': ['audio/compress', 'metadata/audio-tags', 'audio/normalize'],
  'converters/pdf-to-slides': ['converters/slides-to-pdf', 'converters/pdf-to-jpg', 'pdf/annotate'],
  'converters/video-to-mp4': ['video/compress', 'converters/mp4-to-mp3', 'video/subtitles'],
  'converters/excel-to-pdf': ['converters/pdf-to-excel', 'pdf/compress', 'metadata/pdf-remove'],
  'converters/word-to-pdf': ['converters/pdf-to-docx', 'metadata/office-remove', 'metadata/pdf-remove'],
  'converters/slides-to-pdf': ['converters/pdf-to-slides', 'pdf/compress', 'metadata/pdf-remove'],

  // AI tools
  'ai/prompt-count': ['ai/document-chunks', 'ai/prompt-redaction', 'workflows/ai-ready'],
  'ai/embedding-search': ['ai/document-chunks', 'ai/local-summary', 'workflows/ai-ready'],
  'ai/document-chunks': ['ai/prompt-count', 'ai/embedding-search', 'workflows/ai-ready'],
  'ai/prompt-redaction': ['anonymization/pii-detection', 'ai/prompt-count', 'workflows/ai-ready'],
  'ai/local-summary': ['ai/embedding-search', 'ai/local-translation', 'text/count'],
  'ai/local-translation': ['ai/local-summary', 'accessibility/reading', 'privacy/sanitize-clipboard'],

  // Privacy tools
  'privacy/redact-emails': ['privacy/sanitize-email', 'anonymization/pii-detection', 'ai/prompt-redaction'],
  'privacy/strip-url-tracking': ['web-seo/utm', 'qr-barcode/qr-read', 'security/har-sanitize'],
  'privacy/log-redaction': ['security/har-sanitize', 'privacy/redact-emails', 'developer/regex'],
  'privacy/sanitize-clipboard': ['text/unicode', 'privacy/redact-emails', 'ai/prompt-redaction'],
  'privacy/document-release': ['documents/inspect-hidden', 'metadata/pdf-remove', 'pdf/attachments'],
  'privacy/sanitize-email': ['privacy/redact-emails', 'privacy/document-release', 'privacy/contacts-share'],
  'privacy/calendar-share': ['privacy/sanitize-email', 'privacy/contacts-share', 'anonymization/date-shift'],
  'privacy/contacts-share': ['privacy/redact-emails', 'privacy/sanitize-email', 'privacy/calendar-share'],
  'privacy/geojson-privacy': ['privacy/gpx-privacy', 'metadata/photo-gps', 'anonymization/json-mask'],
  'privacy/gpx-privacy': ['privacy/geojson-privacy', 'metadata/photo-gps', 'metadata/photo-view'],

  // Metadata tools
  'metadata/photo-view': ['metadata/photo-gps', 'metadata/photo-remove', 'metadata/metadata-report'],
  'metadata/photo-remove': ['metadata/photo-view', 'metadata/photo-gps', 'image/blur-faces'],
  'metadata/pdf-remove': ['privacy/document-release', 'pdf/redact', 'metadata/metadata-report'],
  'metadata/video-remove': ['video/blur', 'video/mute', 'video/compress'],
  'metadata/office-remove': ['documents/inspect-hidden', 'documents/sanitize-revisions', 'privacy/document-release'],
  'metadata/audio-tags': ['audio/compress', 'converters/wav-to-mp3', 'transcription/audio'],
  'metadata/photo-gps': ['metadata/photo-view', 'metadata/photo-remove', 'privacy/gpx-privacy'],
  'metadata/metadata-report': ['metadata/photo-view', 'metadata/office-remove', 'metadata/pdf-remove'],

  // Data masking tools
  'anonymization/pii-detection': ['privacy/redact-emails', 'privacy/log-redaction', 'anonymization/csv-mask'],
  'anonymization/json-mask': ['anonymization/pii-detection', 'structured-data/format-json', 'anonymization/pseudonymize'],
  'anonymization/pseudonymize': ['anonymization/csv-mask', 'anonymization/quasi-identifiers', 'anonymization/date-shift'],
  'anonymization/quasi-identifiers': ['anonymization/aggregate', 'anonymization/pseudonymize', 'spreadsheets/profile'],
  'anonymization/aggregate': ['anonymization/quasi-identifiers', 'anonymization/csv-mask', 'spreadsheets/profile'],
  'anonymization/date-shift': ['anonymization/quasi-identifiers', 'anonymization/pseudonymize', 'calculators/date'],
  'anonymization/csv-mask': ['anonymization/pseudonymize', 'anonymization/quasi-identifiers', 'anonymization/aggregate'],

  // Developer tools
  'developer/sql-format': ['developer/diff', 'text/find-replace'],
  'developer/uuid': ['developer/epoch', 'developer/regex', 'anonymization/pseudonymize'],
  'developer/epoch': ['calculators/date', 'developer/cron'],
  'developer/diff': ['structured-data/diff', 'developer/sql-format', 'documents/compare'],
  'developer/base64': ['security/jwt-view', 'developer/url-encoding', 'developer/uuid'],
  'developer/url-encoding': ['web-seo/utm', 'privacy/strip-url-tracking', 'developer/base64'],
  'developer/cron': ['developer/epoch', 'calculators/date'],
  'developer/regex': ['text/find-replace', 'developer/diff', 'privacy/log-redaction'],

  // Text tools
  'text/count': ['accessibility/reading', 'ai/prompt-count', 'text/unicode'],
  'text/deduplicate': ['text/sort', 'text/find-replace', 'text/case'],
  'text/case': ['text/unicode', 'text/find-replace', 'text/sort'],
  'text/sort': ['text/deduplicate', 'text/case', 'text/unicode'],
  'text/unicode': ['privacy/sanitize-clipboard', 'text/deduplicate', 'text/count'],
  'text/find-replace': ['developer/regex', 'developer/diff', 'text/deduplicate'],

  // CSV and Excel tools
  'spreadsheets/xlsx-to-csv': ['spreadsheets/csv-to-xlsx', 'spreadsheets/clean', 'spreadsheets/formula-injection'],
  'spreadsheets/csv-to-xlsx': ['spreadsheets/xlsx-to-csv', 'converters/excel-to-pdf', 'spreadsheets/profile'],
  'spreadsheets/merge': ['spreadsheets/compare', 'spreadsheets/deduplicate', 'spreadsheets/split'],
  'spreadsheets/bank-to-csv': ['workflows/finance-review', 'converters/pdf-to-excel', 'spreadsheets/clean'],
  'spreadsheets/clean': ['spreadsheets/deduplicate', 'spreadsheets/profile', 'spreadsheets/formula-injection'],
  'spreadsheets/compare': ['spreadsheets/merge', 'spreadsheets/deduplicate', 'workflows/finance-review'],
  'spreadsheets/split': ['spreadsheets/merge', 'spreadsheets/csv-to-xlsx', 'anonymization/aggregate'],
  'spreadsheets/deduplicate': ['spreadsheets/clean', 'spreadsheets/compare', 'spreadsheets/merge'],
  'spreadsheets/profile': ['spreadsheets/clean', 'spreadsheets/deduplicate', 'anonymization/quasi-identifiers'],
  'spreadsheets/formula-injection': ['spreadsheets/clean', 'spreadsheets/csv-to-xlsx', 'anonymization/csv-mask'],

  // JSON, XML and YAML tools
  'structured-data/diff': ['structured-data/format-json', 'structured-data/schema', 'anonymization/json-mask'],
  'structured-data/csv-to-json': ['structured-data/json-to-csv', 'structured-data/format-json', 'structured-data/jsonl'],
  'structured-data/json-to-csv': ['structured-data/csv-to-json', 'spreadsheets/clean', 'spreadsheets/csv-to-xlsx'],
  'structured-data/xml-format': ['web-seo/sitemap', 'developer/diff', 'structured-data/yaml-json'],
  'structured-data/schema': ['structured-data/format-json', 'structured-data/diff', 'structured-data/jsonl'],
  'structured-data/format-json': ['structured-data/schema', 'structured-data/diff', 'structured-data/yaml-json'],
  'structured-data/yaml-json': ['structured-data/format-json', 'structured-data/schema', 'structured-data/xml-format'],
  'structured-data/jsonl': ['structured-data/format-json', 'structured-data/schema', 'structured-data/csv-to-json'],

  // OCR tools
  'ocr/pdf': ['pdf/extract-text', 'ocr/image', 'pdf/redact'],
  'ocr/image': ['ocr/batch', 'ocr/table', 'text/count'],
  'ocr/table': ['ocr/image', 'spreadsheets/csv-to-xlsx', 'spreadsheets/bank-to-csv'],
  'ocr/batch': ['ocr/image', 'ocr/pdf', 'ocr/table'],

  // Transcription and subtitle tools
  'transcription/subtitle-convert': ['video/subtitles', 'transcription/subtitles', 'transcription/transcript-redact'],
  'transcription/audio': ['transcription/subtitles', 'transcription/transcript-redact', 'workflows/research-share'],
  'transcription/subtitles': ['video/subtitles', 'transcription/subtitle-convert', 'transcription/audio'],
  'transcription/transcript-redact': ['transcription/subtitle-convert', 'audio/mute-sections', 'workflows/research-share'],

  // Security utilities
  'security/cert-view': ['encryption/sign-file', 'encryption/verify-signature', 'security/hash-file'],
  'security/jwt-view': ['developer/base64', 'structured-data/format-json', 'security/permission-view'],
  'security/hash-file': ['encryption/verify-signature', 'archives/inspect', 'encryption/sign-file'],
  'security/har-sanitize': ['privacy/log-redaction', 'privacy/strip-url-tracking', 'anonymization/pii-detection'],
  'security/permission-view': ['structured-data/format-json', 'structured-data/schema', 'security/har-sanitize'],

  // File encryption tools
  'encryption/encrypt-file': ['encryption/decrypt-file', 'passwords/passphrase', 'security/hash-file'],
  'encryption/decrypt-file': ['encryption/encrypt-file', 'security/hash-file', 'archives/unzip'],
  'encryption/sign-file': ['encryption/verify-signature', 'security/hash-file', 'security/cert-view'],
  'encryption/verify-signature': ['encryption/sign-file', 'security/hash-file', 'security/cert-view'],

  // Password tools
  'passwords/generate': ['passwords/strength', 'passwords/passphrase', 'encryption/encrypt-file'],
  'passwords/passphrase': ['passwords/strength', 'passwords/generate', 'encryption/encrypt-file'],
  'passwords/strength': ['passwords/generate', 'passwords/passphrase'],

  // QR and barcode tools
  'qr-barcode/barcode': ['qr-barcode/qr-generate', 'qr-barcode/qr-read'],
  'qr-barcode/qr-read': ['qr-barcode/qr-generate', 'privacy/strip-url-tracking', 'developer/url-encoding'],
  'qr-barcode/qr-generate': ['qr-barcode/qr-read', 'web-seo/utm', 'qr-barcode/barcode'],

  // Design and colour tools
  'design/palette': ['design/color-convert', 'accessibility/contrast', 'design/gradient'],
  'design/gradient': ['design/palette', 'design/color-convert', 'accessibility/contrast'],
  'design/favicon': ['converters/svg-to-png', 'image/resize', 'image/background-removal'],
  'design/color-convert': ['accessibility/contrast', 'design/palette', 'design/gradient'],

  // Website and SEO tools
  'web-seo/robots': ['web-seo/sitemap', 'web-seo/broken-links', 'web-seo/hreflang'],
  'web-seo/sitemap': ['web-seo/robots', 'web-seo/broken-links', 'web-seo/hreflang'],
  'web-seo/hreflang': ['web-seo/sitemap', 'web-seo/robots', 'web-seo/meta-preview'],
  'web-seo/utm': ['privacy/strip-url-tracking', 'developer/url-encoding', 'qr-barcode/qr-generate'],
  'web-seo/meta-preview': ['web-seo/sitemap', 'web-seo/hreflang', 'accessibility/reading'],
  'web-seo/broken-links': ['web-seo/sitemap', 'web-seo/robots', 'web-seo/utm'],

  // Accessibility tools
  'accessibility/contrast': ['design/color-convert', 'design/palette', 'accessibility/color-vision'],
  'accessibility/color-vision': ['accessibility/contrast', 'design/palette', 'image/compare'],
  'accessibility/reading': ['text/count', 'accessibility/alt-audit', 'ai/local-summary'],
  'accessibility/alt-audit': ['accessibility/reading', 'accessibility/color-vision', 'web-seo/meta-preview'],

  // Archive tools
  'archives/unzip': ['archives/inspect', 'archives/zip', 'archives/tar'],
  'archives/tar': ['archives/inspect', 'archives/unzip', 'archives/zip'],
  'archives/zip': ['archives/inspect', 'metadata/metadata-report', 'encryption/encrypt-file'],
  'archives/inspect': ['archives/unzip', 'archives/tar', 'security/hash-file'],

  // Calculators
  'calculators/unit': ['calculators/storage', 'calculators/percent'],
  'calculators/date': ['developer/epoch', 'anonymization/date-shift'],
  'calculators/storage': ['archives/zip', 'video/compress', 'calculators/percent'],
  'calculators/percent': ['calculators/unit', 'calculators/storage', 'workflows/finance-review'],

  // Professional workflows
  'workflows/case-bundle': ['pdf/merge', 'pdf/bookmarks', 'pdf/number-pages'],
  'workflows/research-share': ['transcription/transcript-redact', 'anonymization/pseudonymize', 'audio/mute-sections'],
  'workflows/finance-review': ['spreadsheets/bank-to-csv', 'spreadsheets/compare', 'spreadsheets/xlsx-to-csv'],
  'workflows/ai-ready': ['ai/prompt-redaction', 'ai/document-chunks', 'ai/prompt-count'],
  'workflows/press-release': ['pdf/redact', 'documents/inspect-hidden', 'privacy/document-release'],

};

