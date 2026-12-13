const field = (key, label, type = 'text', value = '', extra = {}) => ({ key, label, type, value, ...extra });
const opts = (key, label, values) => field(key, label, 'select', values[0][0], { choices: values });
const csv = (key = 'input', label = 'CSV table') =>
  field(key, label + ' (paste or choose a UTF-8 file)', 'document', '', { accept: '.csv,.tsv,.txt' });
const text = (accept, label) =>
  field('input', label + ' (paste or choose a UTF-8 file)', 'document', '', { accept });
const keys = field('columns', 'Key columns (one name per line)', 'textarea', 'id');
const delimiter = opts('delimiter', 'Input delimiter', [
  [',', 'Comma'],
  [';', 'Semicolon'],
  ['tab', 'Tab'],
]);
const pass = field('password', 'Password', 'password');
const secret = field('secret', 'Private project key', 'password');
const mode = (options) => opts('mode', 'Method', options);
const file = (key, label, accept = '') => field(key, label, 'file', '', { accept });
const scheme = opts('scheme', 'Signature format', [
  ['ec', 'ECDSA P-256 / SHA-256 (raw 64 bytes)'],
  ['rsa', 'RSA-PSS / SHA-256 (32-byte salt)'],
]);
const optsCount = (label, value) => field('count', label, 'number', value);
const wrapped = (action, fields, example, hint = '') => ({ action, fields, example, hint });
const sample = 'id,name,region,amount\n001,Aria,West,12\n002,Ben,East,8\n003,Cam,West,15';
const human = 'subject,date,region\nA,2026-01-03,West\nA,2026-01-05,West\nB,2026-02-01,East';
const csvSetup = (action, fields = [], example = { input: sample }, hint = '') =>
  wrapped(action, [csv(), delimiter, ...fields], example, hint);
const archive = (ext, label) =>
  wrapped(
    'Read archive',
    [file('file', label, ext)],
    null,
    'Up to 32 MiB compressed, 500 regular files and 64 MiB expanded.',
  );
export const configs = {
  70: wrapped(
    'Merge tables',
    [
      csv('input', 'First CSV'),
      csv('second', 'Second CSV'),
      delimiter,
      mode([
        ['append', 'Stack matching columns'],
        ['join', 'Left join by key'],
      ]),
      keys,
    ],
    { input: sample, second: 'id,name,region,amount\n004,Dee,East,19' },
  ),
  77: archive('.zip', 'ZIP file'),
  105: archive('.tar,.gz,.tgz', 'TAR or TAR.GZ file'),
  174: archive('.zip,.tar,.gz,.tgz', 'ZIP, TAR or TAR.GZ file'),
  102: wrapped('Calculate checksum', [
    file('file', 'File to check'),
    opts('algorithm', 'Hash algorithm', [
      ['SHA-256', 'SHA-256'],
      ['SHA-384', 'SHA-384'],
      ['SHA-512', 'SHA-512'],
    ]),
    field('expected', 'Expected hexadecimal digest (optional)'),
  ]),
  106: wrapped(
    'Sanitize HAR',
    [text('.har,.json', 'HAR log')],
    {
      input:
        '{"log":{"entries":[{"time":5,"request":{"method":"GET","url":"https://example.org/account?token=demo","headers":[{"name":"Authorization","value":"demo"}]},"response":{"status":200,"content":{"size":4,"text":"demo"}}}]}}',
    },
    'Retains hosts, methods, status codes, sizes and timing. Review the hosts before sharing.',
  ),
  109: csvSetup('Clean CSV', [field('missing', 'Replacement for blank cells (optional)')], {
    input: ' id ,name,name\n 001 , Aria , \n002, Ben , East ',
  }),
  110: wrapped(
    'Compare tables',
    [csv('input', 'Original CSV'), csv('second', 'Updated CSV'), delimiter, keys],
    { input: sample, second: 'id,name,region,amount\n001,Aria,West,13\n002,Ben,East,8\n004,Dee,East,19' },
  ),
  111: csvSetup(
    'Split CSV',
    [
      mode([
        ['rows', 'Maximum rows per file'],
        ['groups', 'One file per group'],
      ]),
      optsCount('Rows per file', '1000'),
      field('columns', 'Grouping columns (one name per line)', 'textarea', 'region'),
    ],
    { input: sample, count: '2' },
  ),
  122: wrapped(
    'Create ZIP',
    [
      field('files', 'Choose files', 'files'),
      field('folder', 'Or choose a folder (keeps relative paths)', 'folder'),
    ],
    null,
    'Up to 500 files, 32 MiB each and 64 MiB combined.',
  ),
  136: csvSetup('Deduplicate', [keys], { input: sample + '\n001,Aria,West,12\n002,Ben,East,10' }),
  144: csvSetup(
    'Pseudonymize',
    [field('columns', 'Identifier columns (one name per line)', 'textarea', 'subject'), secret],
    { input: human, secret: 'demonstration-key-only' },
    'The same project key gives the same identifier the same pseudonym. Keep the key private.',
  ),
  145: wrapped(
    'Encrypt file',
    [file('file', 'File to encrypt'), pass, field('confirm', 'Repeat password', 'password')],
    null,
    'Qilivo version 1 uses AES-256-GCM and PBKDF2-SHA-256. Save the password separately to recover your file. Up to 32 MiB.',
  ),
  146: wrapped(
    'Decrypt file',
    [file('file', 'Qilivo encrypted file', '.qilivo'), pass],
    null,
    'Opens the version 1 container produced by Qilivo Encrypt File.',
  ),
  150: wrapped(
    'Create detached signature',
    [file('file', 'File to sign'), scheme, field('pem', 'Private key (PKCS#8 PEM)', 'textarea')],
    null,
    'Choose a private key without PEM password protection. Only the detached signature is exported.',
  ),
  155: csvSetup(
    'Check groups',
    [
      field('columns', 'Quasi-identifier columns (one name per line)', 'textarea', 'region'),
      optsCount('Minimum group size', '2'),
    ],
    { input: sample },
    'This measures group sizes for your selected fields. Other attributes may still identify a person.',
  ),
  159: wrapped(
    'Reconcile transactions',
    [
      csv('input', 'Statement CSV'),
      csv('second', 'Ledger CSV'),
      delimiter,
      field(
        'columns',
        'Statement columns: date, amount, description (one per line)',
        'textarea',
        'date\namount\ndescription',
      ),
      field(
        'otherColumns',
        'Ledger columns: date, amount, description (one per line)',
        'textarea',
        'date\namount\ndescription',
      ),
    ],
    {
      input: 'date,amount,description\n2026-01-03,12.00,Sale A\n2026-01-04,-2.50,Fee',
      second: 'date,amount,description\n2026-01-03,12,Sale A\n2026-01-05,3.00,Sale B',
    },
    'Exact date and amount with case-insensitive description. Dates use YYYY-MM-DD; amounts share one currency.',
  ),
  163: csvSetup('Aggregate records', [
    field('columns', 'Grouping columns (one name per line)', 'textarea', 'region'),
    optsCount('Minimum published group size', '2'),
  ]),
  164: csvSetup(
    'Shift dates',
    [
      field('subject', 'Subject ID column', 'text', 'subject'),
      field('columns', 'Date columns (one name per line)', 'textarea', 'date'),
      optsCount('Maximum shift in days', '30'),
      secret,
    ],
    { input: human, secret: 'demonstration-key-only' },
    'Applies a consistent offset to each subject’s YYYY-MM-DD dates.',
  ),
  165: wrapped('Verify signature', [
    file('file', 'Signed file'),
    file('signature', 'Detached signature file'),
    scheme,
    field('pem', 'Public key (SPKI PEM)', 'textarea'),
  ]),
  167: wrapped(
    'Remove selected headers',
    [
      text('.eml,.txt', 'Email source'),
      field(
        'columns',
        'Headers to drop (one per line)',
        'textarea',
        'Received\nReturn-Path\nFrom\nTo\nCc\nBcc\nReply-To\nMessage-ID\nAuthentication-Results\nDKIM-Signature\nX-Originating-IP',
      ),
    ],
    { input: 'From: demo@example.org\nSubject: Meeting\nReceived: by example.org\n\nMeeting at noon.' },
  ),
  168: wrapped('Create busy calendar', [text('.ics', 'Calendar')], {
    input:
      'BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:sample\nDTSTART:20261211T090000Z\nDTEND:20261211T100000Z\nSUMMARY:Private meeting\nEND:VEVENT\nEND:VCALENDAR',
  }),
  169: wrapped(
    'Export selected fields',
    [
      text('.vcf,.vcard', 'Contacts'),
      field('columns', 'Fields to keep (one per line)', 'textarea', 'FN\nTEL'),
    ],
    { input: 'BEGIN:VCARD\nVERSION:4.0\nFN:Demo Person\nTEL:12345\nEMAIL:demo@example.org\nEND:VCARD' },
  ),
  170: wrapped(
    'Reduce location detail',
    [
      text('.geojson,.json', 'GeoJSON'),
      mode([
        ['round', 'Round coordinates'],
        ['remove', 'Remove all geometry'],
      ]),
      optsCount('Decimal places for rounding (0–6)', '2'),
      field(
        'exclude',
        'Feature IDs to exclude (one per line; use 1-based positions for unnamed features)',
        'textarea',
      ),
      field('properties', 'Keep feature properties (may contain identifying data)', 'checkbox'),
    ],
    {
      input:
        '{"type":"FeatureCollection","features":[{"id":"A","type":"Feature","geometry":{"type":"Point","coordinates":[-0.11823,51.50843]},"properties":{"label":"Demo"}}]}',
    },
    'Rounding retains an approximate location. Removing geometry also removes the approximate position. Altitudes, bounds and nonstandard members are removed.',
  ),
  171: wrapped(
    'Trim protected zones',
    [
      text('.gpx,.xml', 'GPX track'),
      optsCount('Zone radius (metres)', '150'),
      field(
        'zones',
        'Zone centres: latitude,longitude (one per line; leave blank for track ends)',
        'textarea',
      ),
    ],
    {
      input:
        '<gpx version="1.1"><trk><trkseg><trkpt lat="51.50" lon="0"/><trkpt lat="51.51" lon="0"/><trkpt lat="51.52" lon="0"/></trkseg></trk></gpx>',
    },
  ),
  176: csvSetup('Mask selected columns', [
    field('columns', 'Columns to mask (one name per line)', 'textarea', 'name'),
    mode([
      ['redact', 'Replace with [REDACTED]'],
      ['blank', 'Clear values'],
      ['pseudonym', 'Stable pseudonyms'],
    ]),
    field('rules', 'Optional overrides, one per line: column=blank, redact or pseudonym', 'textarea'),
    field('secret', 'Private project key (for stable pseudonyms)', 'password'),
  ]),
  179: csvSetup('Profile columns'),
  180: csvSetup('Check formula-like cells', [], { input: 'name,value\nAria,=2+2\nBen,normal' }),
  186: wrapped(
    'Check page links',
    [field('url', 'Page URL', 'url', '')],
    null,
    'The local helper requests this page and checks up to 32 unique same-site links. External redirects are reported.',
  ),
};
