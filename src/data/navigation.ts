import { tools, type Tool } from './tools.ts';
import { relatedPaths } from './related-tools.ts';

interface HubSection {
  name: string;
  slugs: readonly string[];
}
interface HubDefinition {
  slug: string;
  name: string;
  description: string;
  guidance: string;
  sections: readonly HubSection[];
  neighbors: readonly string[];
}

// Canonical categories, sections, and neighboring hubs follow the project's SEO architecture.
// The TAR extractor and batch image OCR belong with the inputs and outputs they actually support.
const definitions: readonly HubDefinition[] = [
  {
    slug: "pdf", name: "PDF tools",
    description: "Arrange PDF pages, fill forms, or prepare a document for review and sharing.",
    guidance: "Flattening preserves the appearance of a form. For sensitive content, use Redact PDF and inspect the exported copy.",
    sections: [
      { name: "Assemble and arrange", slugs: ["merge", "split", "reorder", "rotate", "bookmarks"] },
      { name: "Publish and review", slugs: ["edit-text", "number-pages", "watermark", "compare", "sign-copy", "fill-form", "compress", "annotate"] },
      { name: "Inspect and protect", slugs: ["flatten", "extract-text", "extract-images", "attachments", "redact"] },
    ],
    neighbors: ["documents", "metadata", "converters"],
  },
  {
    slug: "image", name: "Image tools",
    description: "Resize and crop photos, combine images, or prepare a copy to share.",
    guidance: "For screenshots, an opaque mask covers selected pixels. To remove location tags from a photo, open Metadata tools.",
    sections: [
      { name: "Sizing and output", slugs: ["resize", "compress", "stitch", "crop", "tile", "animated-gif", "compress-gif"] },
      { name: "Privacy and presentation", slugs: ["watermark", "blur-faces", "contact-sheet", "redact-screenshot", "compare", "background-removal"] },
    ],
    neighbors: ["metadata", "converters", "design"],
  },
  {
    slug: "audio", name: "Audio tools",
    description: "Cut a recording, join clips, adjust levels, or export a smaller audio file.",
    guidance: "For an interview, muting a time range keeps the rest of the recording in sync with its transcript.",
    sections: [
      { name: "Cut and combine", slugs: ["join", "silence", "trim", "mute-sections"] },
      { name: "Levels and output", slugs: ["compress", "waveform", "normalize"] },
    ],
    neighbors: ["transcription", "video", "converters"],
  },
  {
    slug: "video", name: "Video tools",
    description: "Trim a clip, hide a region, add subtitles, or reduce the size of a video.",
    guidance: "Choose mute to remove the audio track, or burn subtitles into the exported picture for captions that are always visible.",
    sections: [
      { name: "Edit and protect", slugs: ["mute", "blur", "frames", "trim"] },
      { name: "Encode and publish", slugs: ["subtitles", "gif", "compress"] },
    ],
    neighbors: ["transcription", "audio", "converters"],
  },
  {
    slug: "documents", name: "Document tools",
    description: "Read an EPUB, review changes in Word, or turn a document into text or Markdown.",
    guidance: "Compare two drafts to inspect edits. Before sharing a DOCX, check its hidden content and author information.",
    sections: [
      { name: "Review and clean", slugs: ["compare", "sanitize-revisions", "inspect-hidden"] },
      { name: "Read and convert", slugs: ["markdown-preview", "epub-reader", "extract-text", "convert-markdown"] },
    ],
    neighbors: ["pdf", "privacy", "ocr"],
  },
  {
    slug: "converters", name: "File converters",
    description: "Convert images, documents, audio, and video by choosing the input and output format.",
    guidance: "Word, Excel, and PowerPoint export to PDF through LibreOffice in the Qilivo local preview.",
    sections: [
      { name: "Image formats", slugs: ["svg-to-png", "png-to-jpg", "avif-to-jpg", "heic-to-jpg", "jpg-to-png", "png-to-webp", "webp-to-png", "png-to-svg", "raw-to-jpg", "webp-to-jpg"] },
      { name: "Document formats", slugs: ["pdf-to-excel", "pdf-to-jpg", "jpg-to-pdf", "pdf-to-docx", "pdf-to-slides", "excel-to-pdf", "word-to-pdf", "slides-to-pdf"] },
      { name: "Media formats", slugs: ["mp4-to-mp3", "wav-to-mp3", "video-to-mp4"] },
    ],
    neighbors: ["image", "documents", "audio"],
  },
  {
    slug: "ai", name: "AI tools",
    description: "Count tokens, prepare source text, search documents by meaning, or translate a passage.",
    guidance: "Semantic search and translation download models when you use them. Translation currently supports English to French.",
    sections: [
      { name: "Prepare model input", slugs: ["prompt-count", "document-chunks", "prompt-redaction"] },
      { name: "Run local models", slugs: ["embedding-search", "local-summary", "local-translation"] },
    ],
    neighbors: ["privacy", "ocr", "workflows"],
  },
  {
    slug: "privacy", name: "Privacy tools",
    description: "Remove identifying information from text, documents, contacts, calendars, and location files.",
    guidance: "Each tool handles different fields. Review the resulting copy for identifying details in the remaining content.",
    sections: [
      { name: "Release text and documents", slugs: ["redact-emails", "log-redaction", "sanitize-clipboard", "document-release", "sanitize-email"] },
      { name: "Links, contacts and locations", slugs: ["strip-url-tracking", "calendar-share", "contacts-share", "geojson-privacy", "gpx-privacy"] },
    ],
    neighbors: ["metadata", "anonymization", "workflows"],
  },
  {
    slug: "metadata", name: "Metadata tools",
    description: "Inspect file properties or remove selected tags from photos, documents, video, and audio.",
    guidance: "JPEG GPS and EXIF cleanup have different scopes. Check the saved photo for remaining metadata before sharing.",
    sections: [
      { name: "Inspect files", slugs: ["photo-view", "metadata-report"] },
      { name: "Remove or edit fields", slugs: ["photo-remove", "pdf-remove", "video-remove", "office-remove", "audio-tags", "photo-gps"] },
    ],
    neighbors: ["privacy", "image", "documents"],
  },
  {
    slug: "anonymization", name: "Data masking tools",
    description: "Find identifying values, mask fields, or assess the disclosure risk of a dataset.",
    guidance: "Consistent pseudonyms preserve links across records. Group counts and rare combinations can still reveal people.",
    sections: [
      { name: "Protect identifiers", slugs: ["json-mask", "pseudonymize", "date-shift", "csv-mask"] },
      { name: "Check disclosure", slugs: ["pii-detection", "quasi-identifiers", "aggregate"] },
    ],
    neighbors: ["spreadsheets", "privacy", "workflows"],
  },
  {
    slug: "developer", name: "Developer tools",
    description: "Compare text, format SQL, encode values, and work with identifiers and timestamps.",
    guidance: "Use the JSON tools for document structure and schema checks. Use Text Diff to compare literal text.",
    sections: [
      { name: "Text and data", slugs: ["sql-format", "diff", "base64", "url-encoding", "regex"] },
      { name: "Identifiers and time", slugs: ["uuid", "epoch", "cron"] },
    ],
    neighbors: ["structured-data", "text", "security"],
  },
  {
    slug: "text", name: "Text tools",
    description: "Count words, inspect Unicode, and transform lines or phrases in text.",
    guidance: "For a language model’s input limit, use the token counter. Word and character counts measure different things.",
    sections: [
      { name: "Count and inspect", slugs: ["count", "unicode"] },
      { name: "Transform lines", slugs: ["deduplicate", "case", "sort", "find-replace"] },
    ],
    neighbors: ["developer", "structured-data", "documents"],
  },
  {
    slug: "spreadsheets", name: "CSV and Excel tools",
    description: "Clean CSV records, compare tables, and convert between CSV, Excel, and statement data.",
    guidance: "When importing a spreadsheet, review the worksheet, column types, and identifiers with leading zeros.",
    sections: [
      { name: "Clean and reconcile", slugs: ["merge", "clean", "compare", "deduplicate", "profile", "formula-injection"] },
      { name: "Convert and export", slugs: ["xlsx-to-csv", "csv-to-xlsx", "bank-to-csv", "split"] },
    ],
    neighbors: ["anonymization", "ocr", "structured-data"],
  },
  {
    slug: "structured-data", name: "JSON, XML and YAML tools",
    description: "Validate and compare structured documents, or convert records between JSON, CSV, JSONL, and YAML.",
    guidance: "JSON Formatter checks syntax. Choose JSON Schema Validator to test required fields and value types.",
    sections: [
      { name: "Inspect and validate", slugs: ["diff", "xml-format", "schema", "format-json"] },
      { name: "Convert records", slugs: ["csv-to-json", "json-to-csv", "yaml-json", "jsonl"] },
    ],
    neighbors: ["developer", "spreadsheets", "text"],
  },
  {
    slug: "ocr", name: "OCR tools",
    description: "Read text from images, extract printed tables, or add a searchable text layer to a scanned PDF.",
    guidance: "OCR can misread digits, names, or column boundaries. Check recognized values against the original scan.",
    sections: [
      { name: "Images and tables", slugs: ["image", "table", "batch"] },
      { name: "Searchable documents", slugs: ["pdf"] },
    ],
    neighbors: ["pdf", "documents", "spreadsheets"],
  },
  {
    slug: "transcription", name: "Transcription and subtitle tools",
    description: "Turn speech into editable text and captions, convert subtitle formats, or redact a transcript.",
    guidance: "Speech recognition supports English recordings up to five minutes and loads an English model on first use.",
    sections: [
      { name: "Convert speech", slugs: ["audio", "subtitles"] },
      { name: "Review timed text", slugs: ["subtitle-convert", "transcript-redact"] },
    ],
    neighbors: ["audio", "video", "privacy"],
  },
  {
    slug: "security", name: "Security utilities",
    description: "Inspect certificates, token claims, file hashes, browser permissions, and network logs.",
    guidance: "Decoding claims lets you read their contents. To verify a signed file, use a matching public key in File encryption tools.",
    sections: [
      { name: "Inspect files and artifacts", slugs: ["cert-view", "jwt-view", "hash-file"] },
      { name: "Prepare data to share", slugs: ["har-sanitize", "permission-view"] },
    ],
    neighbors: ["encryption", "privacy", "developer"],
  },
  {
    slug: "encryption", name: "File encryption tools",
    description: "Encrypt a file, recover a Qilivo-encrypted copy, or sign and verify a file.",
    guidance: "Decryption requires the password. Verification requires the detached signature and a matching public key.",
    sections: [
      { name: "Encrypt and decrypt", slugs: ["encrypt-file", "decrypt-file"] },
      { name: "Sign and verify", slugs: ["sign-file", "verify-signature"] },
    ],
    neighbors: ["security", "passwords", "privacy"],
  },
  {
    slug: "passwords", name: "Password tools",
    description: "Generate a random password or passphrase and estimate its strength on your device.",
    guidance: "Strength estimates describe guessability. Save a generated credential in your password manager.",
    sections: [
      { name: "Create credentials", slugs: ["generate", "passphrase"] },
      { name: "Review strength", slugs: ["strength"] },
    ],
    neighbors: ["encryption", "security", "privacy"],
  },
  {
    slug: "qr-barcode", name: "QR and barcode tools",
    description: "Make QR codes or retail barcodes, and read the contents of a QR image.",
    guidance: "Check the decoded contents of a QR code before opening its destination.",
    sections: [
      { name: "Encode an identifier", slugs: ["barcode", "qr-generate"] },
      { name: "Read a code", slugs: ["qr-read"] },
    ],
    neighbors: ["design", "privacy", "developer"],
  },
  {
    slug: "design", name: "Design and color tools",
    description: "Extract a palette, convert color values, build a CSS gradient, or create a favicon.",
    guidance: "After choosing colors, check the contrast between the foreground and background that will appear together.",
    sections: [
      { name: "Work with color", slugs: ["palette", "gradient", "color-convert"] },
      { name: "Publish assets", slugs: ["favicon"] },
    ],
    neighbors: ["accessibility", "image", "converters"],
  },
  {
    slug: "web-seo", name: "Website and SEO tools",
    description: "Check crawl rules, sitemap URLs, hreflang, search snippets, and links before publishing.",
    guidance: "The broken link checker runs through the local preview and contacts the site you select. The other checks use the content you supply.",
    sections: [
      { name: "Check search markup", slugs: ["robots", "sitemap", "hreflang", "meta-preview"] },
      { name: "Inspect links", slugs: ["utm", "broken-links"] },
    ],
    neighbors: ["developer", "accessibility", "privacy"],
  },
  {
    slug: "accessibility", name: "Accessibility tools",
    description: "Check color contrast and alternative text, simulate color vision, and review readability.",
    guidance: "These checks cover individual issues. Read the content and try the full workflow with keyboard navigation as well.",
    sections: [
      { name: "Visual access", slugs: ["contrast", "color-vision"] },
      { name: "Accessible content", slugs: ["reading", "alt-audit"] },
    ],
    neighbors: ["design", "documents", "web-seo"],
  },
  {
    slug: "archives", name: "Archive tools",
    description: "Create an archive, inspect a file list, or extract files from ZIP and TAR archives.",
    guidance: "Use the listing to check filenames and sizes before selecting entries to extract.",
    sections: [
      { name: "Package files", slugs: ["zip"] },
      { name: "Inspect and extract", slugs: ["unzip", "tar", "inspect"] },
    ],
    neighbors: ["security", "workflows", "converters"],
  },
  {
    slug: "calculators", name: "Calculators",
    description: "Convert units, calculate file sizes and percentages, or find the time between two dates.",
    guidance: "When estimating file storage, check whether the source uses decimal units or binary units such as MiB.",
    sections: [
      { name: "Numbers and units", slugs: ["unit", "storage", "percent"] },
      { name: "Calendar calculations", slugs: ["date"] },
    ],
    neighbors: ["spreadsheets", "developer", "archives"],
  },
  {
    slug: "workflows", name: "Professional workflows",
    description: "Prepare case documents, interview transcripts, bank statements, or research text for the next stage of a project.",
    guidance: "Each workflow produces a separate output. Compare the result with the original before sharing it or using it for analysis.",
    sections: [
      { name: "Share sensitive materials", slugs: ["case-bundle", "research-share", "press-release"] },
      { name: "Prepare data", slugs: ["finance-review", "ai-ready"] },
    ],
    neighbors: ["privacy", "metadata", "spreadsheets"],
  },
];

const toolByKey = new Map(tools.map(tool => [tool.category + '/' + tool.slug, tool]));

function resolveTool(key: string): Tool {
  const tool = toolByKey.get(key);
  if (!tool) throw new Error('Unregistered tool in navigation: ' + key);
  return tool;
}

export const hubs = definitions.map(definition => ({
  ...definition,
  url: '/en/' + definition.slug + '/',
  sections: definition.sections.map(section => ({
    name: section.name,
    tools: section.slugs.map(slug => resolveTool(definition.slug + '/' + slug)),
  })),
}));

const hubBySlug = new Map(hubs.map(hub => [hub.slug, hub]));

export function hubFor(slug: string) {
  const hub = hubBySlug.get(slug);
  if (!hub) throw new Error('Unregistered category in navigation: ' + slug);
  return hub;
}

export function relatedTools(tool: Tool): Tool[] {
  const key = tool.category + '/' + tool.slug;
  const paths = relatedPaths[key];
  if (!paths) throw new Error('Missing related tasks for ' + key);
  return paths.map(resolveTool);
}

