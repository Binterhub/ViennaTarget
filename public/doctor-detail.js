'use strict';

/**
 * Shared Ärzte / Favoriten person detail pane + pubs/social preview.
 * Plain browser script — no bundler. Exposes window.NeoTargetDoctorDetail.
 */
(function (global) {
  const PRODUKTINFO_FACHINFO_URL =
    'https://medikamente.basg.gv.at/documents/1-20927__DOTC_FACH_INFO.pdf';

  // Bump with asset ?v= so a hard reload never reuses a poisoned in-memory map
  // from an older doctor-detail.js that cached 429/empty as "no FWF".
  const FFF_CACHE_GEN = 'fwf-mehr-4';

  const moduleState = {
    openEvoid: null,
    relatedByEvoid: new Map(),
    relatedEnrichment: null,
    relatedInflight: null,
    fffByOrcid: new Map(),
    fffInflight: null,
    fffCacheGen: FFF_CACHE_GEN,
  };

  let el = {};
  let callbacks = {
    onOpenEvoidChange: null,
    markOpenRow: null,
    findDoctor: null,
    mergeDoctorPatch: null,
  };
  let chromeBound = false;

/** Exact source labels for „Quelle: …“ hover tips (detail pane). */
const SOCIAL_SOURCE_TIP_BY_ICON = {
  facebook: 'Facebook',
  linkedin: 'LinkedIn',
  x: 'x',
  researchgate: 'Researchgate',
  orcid: 'ORCID',
  openalex: 'OpenAlex',
};

/** Preferred display order / labels for known API person fields (case-insensitive lookup). */
const DETAIL_FIELD_DEFS = [
  // EVO-ID is available in the table / filters — omit from person details pane.
  { keys: ['evoid', 'evoId', 'EVOID'], label: 'EVO-ID', headerOnly: true, compact: true },
  // Titel / Vorname / Nachname are shown in the header only.
  { keys: ['title', 'Title'], label: 'Titel', headerOnly: true },
  { keys: ['firstname', 'firstName', 'FirstName'], label: 'Vorname', headerOnly: true },
  { keys: ['lastname', 'lastName', 'LastName'], label: 'Nachname', headerOnly: true },
  // Shown beside the profile photo in the detail header — omit duplicate body rows.
  { keys: ['specialization', 'Specialization'], label: 'Hauptfach', headerOnly: true, sourceTip: 'ÖÄK' },
  { keys: ['additionalspecialization', 'additionalSpecialization', 'AdditionalSpecialization'], label: 'Zusatzfach', headerOnly: true, sourceTip: 'ÖÄK' },
  // Ort is shown in the detail header subtitle — omit duplicate body row.
  { keys: ['city', 'City'], label: 'Ort', headerOnly: true, sourceTip: 'ÖÄK' },
  // ÖÄK number sits quietly in the detail header subtitle (not a loud body row).
  {
    keys: ['oaknumber', 'oakNumber', 'OakNumber', 'Oaknumber'],
    label: 'ÖÄK-Nr.',
    headerOnly: true,
    compact: true,
    sourceTip: 'ÖÄK',
  },
  { keys: ['workstation', 'Workstation', 'workStation', 'dienstort', 'Dienstort'], label: 'DIENSTORT' },
  { keys: ['postalcode', 'postalCode', 'plz', 'zip', 'zipcode', 'zipCode'], label: 'Postleitzahl' },
  // Land / Ländercode omitted from detail panel (Austria-wide context).
  { keys: ['country', 'Country'], label: 'Land', headerOnly: true },
  { keys: ['countrycode', 'countryCode', 'CountryCode'], label: 'Ländercode', headerOnly: true },
  { keys: ['gender', 'geschlecht', 'sex', 'Geschlecht'], label: 'Geschlecht' },
  { keys: ['cv', 'CV', 'Cv', 'lebenslauf', 'Lebenslauf'], label: 'CV', kind: 'social', icon: 'cv' },
  { keys: ['orcid', 'ORCID', 'Orcid'], label: 'ORCID', kind: 'social', icon: 'orcid' },
  { keys: ['openalexid', 'openAlexId', 'OpenAlexId', 'openalex'], label: 'OpenAlex', kind: 'openalex', icon: 'openalex' },
  { keys: ['wikipedia', 'Wikipedia', 'wikipediaUrl', 'WikipediaUrl'], label: 'Wikipedia', kind: 'social', icon: 'wikipedia' },
  { keys: ['homepage', 'Homepage', 'website', 'url'], label: 'Homepage', kind: 'social', icon: 'homepage' },
  { keys: ['facebook', 'Facebook'], label: 'Facebook', kind: 'social', icon: 'facebook' },
  { keys: ['linkedin', 'LinkedIn', 'linkedIn'], label: 'LinkedIn', kind: 'social', icon: 'linkedin' },
  { keys: ['researchgate', 'ResearchGate', 'researchGate'], label: 'ResearchGate', kind: 'social', icon: 'researchgate' },
  { keys: ['instagram', 'Instagram'], label: 'Instagram', kind: 'social', icon: 'instagram' },
  { keys: ['x', 'X', 'twitter', 'Twitter'], label: 'X', kind: 'social', icon: 'x' },
  { keys: ['youtube', 'YouTube', 'Youtube'], label: 'YouTube', kind: 'social', icon: 'youtube' },
  { keys: ['xing', 'Xing', 'XING'], label: 'Xing', kind: 'social', icon: 'xing' },
  // Photo is rendered as a linked image in the header — omit URL row from body.
  { keys: ['externalphoto', 'externalPhoto', 'ExternalPhoto', 'photo', 'image'], label: 'Foto', headerOnly: true },
  { keys: ['vpnr', 'vpNr', 'VpNr', 'VPN R', 'vp_nr'], label: 'VPNR' },
  // h-Index is shown compact under Profile next to Publikationen (not as a body row).
  { keys: ['hindex', 'hIndex', 'HIndex', 'h_index'], label: 'h-Index', headerOnly: true, sourceTip: 'Scopus' },
  {
    keys: ['expertwitness', 'expertWitness', 'ExpertWitness', 'sv', 'SV'],
    label: 'SV',
    kind: 'yesno',
    // Shown as logo badge in the detail header when Yes.
    headerOnly: true,
  },
  // W-ID drives the SV badge deep-link; not shown as its own detail row.
  {
    keys: ['expertwitnessid', 'expertWitnessId', 'ExpertWitnessId', 'expertWitnessID'],
    label: 'SV-ID',
    headerOnly: true,
  },
  // Birth year → age circle beside photo (never shown as raw year in the body).
  {
    keys: ['birthyear', 'birthYear', 'BirthYear'],
    label: 'Geburtsjahr',
    headerOnly: true,
  },
];

/** API keys dropped from person details (never shown as rows or extras). */
const DETAIL_OMITTED_KEYS = [
  'kasse',
  'Kasse',
  'wahlarzt',
  'WahlArzt',
  'wahlarztflag',
  // Related-data collections are rendered in their own section.
  'pubmed',
  'youtube',
  'wko',
  'tvpress',
  // Consumed by SV badge URL — hide raw ID row.
  'expertwitnessid',
  'expertWitnessId',
  'ExpertWitnessId',
  'expertWitnessID',
  'birthyear',
  'birthYear',
  'BirthYear',
  // Brands rendered in dedicated detail section / Marken table.
  'brands',
];
const DETAIL_OMITTED_KEY_SET = new Set(
  DETAIL_OMITTED_KEYS.map((k) => k.toLocaleLowerCase('en-US'))
);

/** Initial visible items for YouTube / Medienpräsenz / PubMed (and WKO); rest via „weitere“. */
const RELATED_PREVIEW_LIMIT = 3;
/** Initial visible FWF grant lines on person detail; rest via „mehr …“. */
const FFF_PREVIEW_LIMIT = 3;

function sourceTipText(sourceLabel) {
  return `Quelle: ${sourceLabel}`;
}

function sourceTipAttrs(sourceLabel) {
  if (!sourceLabel) return '';
  const tip = sourceTipText(sourceLabel);
  return ` title="${escapeHtml(tip)}" data-tip="${escapeHtml(tip)}"`;
}

const SOCIAL_EXTRA_KEY_RE =
  /^(facebook|linkedin|instagram|twitter|x|xing|youtube|tiktok|homepage|website|orcid|openalex|researchgate|wikipedia|cv|lebenslauf)/i;

const SOCIAL_ICON_BY_KEY = {
  facebook: 'facebook',
  linkedin: 'linkedin',
  instagram: 'instagram',
  twitter: 'x',
  x: 'x',
  xing: 'xing',
  youtube: 'youtube',
  tiktok: 'tiktok',
  homepage: 'homepage',
  website: 'homepage',
  orcid: 'orcid',
  openalex: 'openalex',
  openalexid: 'openalex',
  researchgate: 'researchgate',
  wikipedia: 'wikipedia',
  cv: 'cv',
  lebenslauf: 'cv',
};

/** Official-ish brand marks (Simple Icons paths); color via currentColor / CSS. */
function socialIconSvg(name) {
  const common =
    'class="detail-social-svg" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"';
  switch (name) {
    case 'facebook':
      return `<svg ${common}><path fill="currentColor" d="M24 12.073C24 5.446 18.627.073 12 .073S0 5.446 0 12.073c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>`;
    case 'x':
      return `<svg ${common}><path fill="currentColor" d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>`;
    case 'linkedin':
      // Official LinkedIn brand mark (rounded square + “in”) as a single crisp glyph — not a CSS tile.
      return `<svg class="detail-social-svg detail-social-svg--linkedin" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/></svg>`;
    case 'instagram':
      return `<svg ${common}><path fill="currentColor" d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.406-11.845a1.44 1.44 0 1 0 0 2.881 1.44 1.44 0 0 0 0-2.881z"/></svg>`;
    case 'orcid':
      return `<svg ${common}><path fill="currentColor" d="M12 0C5.372 0 0 5.372 0 12s5.372 12 12 12 12-5.372 12-12S18.628 0 12 0zM7.369 4.378c.525 0 .947.431.947.947s-.422.947-.947.947a.95.95 0 0 1-.947-.947c0-.525.422-.947.947-.947zm-.722 3.038h1.444v10.041H6.647V7.416zm3.562 0h3.9c3.712 0 5.344 2.653 5.344 5.025 0 2.578-2.016 5.016-5.325 5.016h-3.919V7.416zm1.444 1.303v7.444h2.297c3.272 0 4.022-2.484 4.022-3.722 0-2.016-1.284-3.722-4.097-3.722h-2.222z"/></svg>`;
    case 'openalex':
      // Official B&W OpenAlex mark (uploaded asset).
      return `<img class="detail-social-img detail-social-img--openalex" src="/assets/openalex-logo.png" alt="" width="233" height="228" aria-hidden="true" />`;
    case 'wikipedia':
      // Provided Wikipedia mark (uploaded asset).
      return `<img class="detail-social-img detail-social-img--wikipedia" src="/assets/wikipedia-icon.png" alt="" width="128" height="128" aria-hidden="true" />`;
    case 'cv':
      // Provided CV mark (uploaded asset).
      return `<img class="detail-social-img detail-social-img--cv" src="/assets/cv-icon.png" alt="" width="128" height="128" aria-hidden="true" />`;
    case 'researchgate':
      // Official ResearchGate “RG” lettermark (Simple Icons path).
      return `<svg class="detail-social-svg detail-social-svg--researchgate" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path fill="currentColor" d="M19.586 0c-.818 0-1.508.19-2.073.565-.563.377-.97.936-1.213 1.68a3.193 3.193 0 0 0-.112.437 8.365 8.365 0 0 0-.078.53 9 9 0 0 0-.05.727c-.01.282-.013.621-.013 1.016a31.121 31.123 0 0 0 .014 1.017 9 9 0 0 0 .05.727 7.946 7.946 0 0 0 .077.53h-.005a3.334 3.334 0 0 0 .113.438c.245.743.65 1.303 1.214 1.68.565.376 1.256.564 2.075.564.8 0 1.536-.213 2.105-.603.57-.39.94-.916 1.175-1.65.076-.235.135-.558.177-.93a10.9 10.9 0 0 0 .043-1.207v-.82c0-.095-.047-.142-.14-.142h-3.064c-.094 0-.14.047-.14.141v.956c0 .094.046.14.14.14h1.666c.056 0 .084.03.084.086 0 .36 0 .62-.036.865-.038.244-.1.447-.147.606-.108.385-.348.664-.638.876-.29.212-.738.35-1.227.35-.545 0-.901-.15-1.21-.353-.306-.203-.517-.454-.67-.915a3.136 3.136 0 0 1-.147-.762 17.366 17.367 0 0 1-.034-.656c-.01-.26-.014-.572-.014-.939a26.401 26.403 0 0 1 .014-.938 15.821 15.822 0 0 1 .035-.656 3.19 3.19 0 0 1 .148-.76 1.89 1.89 0 0 1 .742-1.01c.344-.244.593-.352 1.137-.352.508 0 .815.096 1.144.303.33.207.528.492.764.925.047.094.111.118.198.07l1.044-.43c.075-.048.09-.115.042-.199a3.549 3.549 0 0 0-.466-.742 3 3 0 0 0-.679-.607 3.313 3.313 0 0 0-.903-.41A4.068 4.068 0 0 0 19.586 0zM8.217 5.836c-1.69 0-3.036.086-4.297.086-1.146 0-2.291 0-3.007-.029v.831l1.088.2c.744.144 1.174.488 1.174 2.264v11.288c0 1.777-.43 2.12-1.174 2.263l-1.088.2v.832c.773-.029 2.12-.086 3.465-.086 1.29 0 2.951.057 3.667.086v-.831l-1.49-.2c-.773-.115-1.174-.487-1.174-2.264v-4.784c.688.057 1.29.057 2.206.057 1.748 3.123 3.41 5.472 4.355 6.56.86 1.032 2.177 1.691 3.839 1.691.487 0 1.003-.086 1.318-.23v-.744c-1.031 0-2.063-.716-2.808-1.518-1.26-1.376-2.95-3.582-4.355-6.074 2.32-.545 4.04-2.722 4.04-4.9 0-3.208-2.492-4.698-5.758-4.698zm-.515 1.29c2.406 0 3.839 1.26 3.839 3.552 0 2.263-1.547 3.782-4.097 3.782-.974 0-1.404-.03-2.063-.086v-7.19c.66-.059 1.547-.059 2.32-.059z"/></svg>`;
    case 'youtube':
      return `<svg ${common}><path fill="currentColor" d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186 31.247 31.247 0 0 0 0 12a31.21 31.21 0 0 0 .502 5.814 3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136A31.21 31.21 0 0 0 24 12a31.247 31.247 0 0 0-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>`;
    case 'xing':
      return `<svg ${common}><path fill="currentColor" d="M18.188 0c-.376 0-.703.152-.915.407L9.39 11.769l5.875 10.82a1.1 1.1 0 0 0 .941.547h3.313c.269 0 .49-.112.641-.293a.932.932 0 0 0 .146-.754L13.75 11.77l7.25-10.584A.98.98 0 0 0 20.844 0h-2.656zM5.656 4.5c-.269 0-.49.112-.641.293a.932.932 0 0 0-.146.754L7.5 11.25 3.844 17.5a.98.98 0 0 0 .156.984c.151.181.372.293.641.293h2.656c.376 0 .703-.152.915-.407L12 11.25 8.344 5.25A1.1 1.1 0 0 0 7.403 4.5H5.656z"/></svg>`;
    case 'tiktok':
      return `<svg ${common}><path fill="currentColor" d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.95-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"/></svg>`;
    case 'fachinfo':
      // Document / SmPC mark for BASG Fachinformation.
      return `<svg ${common}><path fill="currentColor" d="M7 2.5h7.1L19.5 8v13.5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1zm6.5.8v4.7h4.6L13.5 3.3zM9 12.25h6v1.35H9v-1.35zm0 3.1h6v1.35H9v-1.35zm0-6.2h3.4v1.35H9V9.15z"/></svg>`;
    case 'homepage':
    default:
      return `<svg ${common}><path fill="currentColor" d="M12 3.172 3.172 12H5.5v7.5a1 1 0 0 0 1 1H10v-5h4v5h3.5a1 1 0 0 0 1-1V12h2.328L12 3.172z"/></svg>`;
  }
}

function socialIconForKey(key) {
  const k = String(key || '').toLocaleLowerCase('en-US');
  return SOCIAL_ICON_BY_KEY[k] || null;
}

/** Infer network from URL host — API sometimes stores LinkedIn under facebook/homepage. */
function socialIconFromUrl(url) {
  const raw = text(url).trim().toLocaleLowerCase('en-US');
  if (!raw) return null;
  if (raw.includes('linkedin.com')) return 'linkedin';
  if (raw.includes('researchgate.net')) return 'researchgate';
  if (raw.includes('facebook.com') || raw.includes('fb.com') || raw.includes('fb.me')) return 'facebook';
  if (raw.includes('instagram.com')) return 'instagram';
  if (raw.includes('orcid.org')) return 'orcid';
  if (raw.includes('openalex.org')) return 'openalex';
  if (raw.includes('wikipedia.org')) return 'wikipedia';
  if (raw.includes('youtube.com') || raw.includes('youtu.be')) return 'youtube';
  if (raw.includes('xing.com') && !raw.includes('profile-images.xing.com')) return 'xing';
  if (raw.includes('tiktok.com')) return 'tiktok';
  if (/(?:^|\.)x\.com(?:\/|$)/.test(raw) || raw.includes('twitter.com')) return 'x';
  return null;
}

function socialLabelForIcon(icon) {
  switch (icon) {
    case 'linkedin':
      return 'LinkedIn';
    case 'researchgate':
      return 'ResearchGate';
    case 'facebook':
      return 'Facebook';
    case 'instagram':
      return 'Instagram';
    case 'orcid':
      return 'ORCID';
    case 'openalex':
      return 'OpenAlex';
    case 'wikipedia':
      return 'Wikipedia';
    case 'cv':
      return 'CV';
    case 'youtube':
      return 'YouTube';
    case 'xing':
      return 'Xing';
    case 'tiktok':
      return 'TikTok';
    case 'x':
      return 'X';
    case 'homepage':
      return 'Homepage';
    case 'fachinfo':
      return 'Produktinfo';
    case 'sv':
      return 'Sachverständiger';
    default:
      return icon || 'Profile';
  }
}

/** Extract OpenAlex author id (A…) from a raw id or openalex.org URL. */
function openAlexAuthorId(value) {
  const raw = text(value).trim();
  if (!raw) return '';
  const fromUrl = raw.match(/openalex\.org\/(?:authors\/)?(A\d+)/i);
  if (fromUrl) return fromUrl[1];
  const bare = raw.match(/^(?:authors\/)?(A\d+)$/i);
  return bare ? bare[1] : '';
}

function normalizeOrcid(value) {
  const raw = text(value).trim();
  if (!raw) return '';
  const m = raw.match(/(?:orcid\.org\/)?(\d{4}-\d{4}-\d{4}-\d{3}[\dX])$/i);
  return m ? m[1].toUpperCase() : '';
}

/** Cache resolved OpenAlex A-ids without polluting doctor objects (no UI leak). */
const openAlexIdByDoc = new WeakMap();
/** Cache { id, hasAwards } from OpenAlex author payload (awards_count). */
const openAlexMetaByDoc = new WeakMap();

/**
 * Prefer a real OpenAlex A-id. Some API rows store a display name in openalexid;
 * fall back to ORCID → OpenAlex lookup and cache per doctor object.
 * Always loads the author record so awards_count can gate the Awards link.
 */
async function resolveOpenAlexAuthorId(doc) {
  if (!doc) return '';
  const cachedMeta = openAlexMetaByDoc.get(doc);
  if (cachedMeta && cachedMeta.id) {
    openAlexIdByDoc.set(doc, cachedMeta.id);
    return cachedMeta.id;
  }
  const cachedId = openAlexIdByDoc.get(doc);
  if (cachedId && cachedMeta && cachedMeta.id === cachedId) return cachedId;

  const picked = pickDoctorField(doc, ['openalexid', 'openAlexId', 'OpenAlexId', 'openalex']);
  const direct = openAlexAuthorId(picked.value);
  const orcid = normalizeOrcid(pickDoctorField(doc, ['orcid', 'ORCID', 'Orcid']).value);
  const lookup = direct || (orcid ? `https://orcid.org/${orcid}` : '');
  if (!lookup) return '';

  try {
    const res = await fetch(`https://api.openalex.org/authors/${encodeURIComponent(lookup)}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return '';
    const data = await res.json();
    const id = openAlexAuthorId(data && data.id);
    if (!id) return '';
    const hasAwards = Number(data && data.awards_count) > 0;
    openAlexMetaByDoc.set(doc, { id, hasAwards });
    openAlexIdByDoc.set(doc, id);
    return id;
  } catch {
    return '';
  }
}

function resolvedOpenAlexAuthorId(doc) {
  return (doc && openAlexIdByDoc.get(doc)) || '';
}

function resolvedOpenAlexHasAwards(doc) {
  const meta = doc && openAlexMetaByDoc.get(doc);
  return !!(meta && meta.hasAwards);
}

/** Official OpenAlex awards tab for an author (Excel HYPERLINK shape). */
function openAlexAwardsUrl(value) {
  const id = openAlexAuthorId(value);
  return id ? `https://openalex.org/authors/${encodeURIComponent(id)}?tab=awards` : '';
}

function openAlexProfileUrl(authorId) {
  const id = openAlexAuthorId(authorId);
  return id ? `https://openalex.org/authors/${encodeURIComponent(id)}` : '';
}

function doctorOrcid(doc) {
  const picked = pickDoctorField(doc, ['orcid', 'ORCID', 'Orcid']);
  const raw = text(picked.value).trim();
  if (!raw) return '';
  const m = raw.match(/(?:orcid\.org\/)?(\d{4}-\d{4}-\d{4}-\d{3}[\dX])$/i);
  return m ? m[1].toUpperCase() : '';
}

function fffCacheKey(orcid) {
  return `${FFF_CACHE_GEN}::${orcid}`;
}

function resetFffClientCacheIfStale() {
  if (moduleState.fffCacheGen === FFF_CACHE_GEN) return;
  moduleState.fffByOrcid = new Map();
  moduleState.fffCacheGen = FFF_CACHE_GEN;
}

/**
 * @param {string} orcid
 * @param {{ force?: boolean }} [opts] force=true skips client Map (person detail open).
 */
async function fetchFffProjects(orcid, opts = {}) {
  if (!orcid) return [];
  resetFffClientCacheIfStale();
  const key = fffCacheKey(orcid);
  const force = !!(opts && opts.force);
  if (force) moduleState.fffByOrcid.delete(key);
  if (!force && moduleState.fffByOrcid.has(key)) {
    return moduleState.fffByOrcid.get(key) || [];
  }
  try {
    const qs = new URLSearchParams({ orcid });
    // Detail open passes force so server skips/clears a poisoned empty cache entry.
    if (force) qs.set('force', '1');
    const res = await fetch(`/api/fff?${qs.toString()}`, {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
    });
    // Do not cache transport / rate-limit failures as "no FWF" — that poisoned
    // person detail + the FWF presence filter after a large ORCID sweep.
    if (res.status === 429 || res.status >= 500) return [];
    if (!res.ok) {
      // 400 invalid ORCID / 503 not configured → treat as no projects for this key.
      moduleState.fffByOrcid.set(key, []);
      return [];
    }
    const data = await res.json();
    if (!data || data.success === false) {
      // Upstream error payload without HTTP failure — do not lock in empty.
      if (data && data.error) return [];
      moduleState.fffByOrcid.set(key, []);
      return [];
    }
    const projects = Array.isArray(data.projects) ? data.projects : [];
    moduleState.fffByOrcid.set(key, projects);
    return projects;
  } catch {
    return [];
  }
}

/** Resolve FWF presence for all ORCIDs in the doctor set (cached; small concurrency). */
async function ensureFffPresenceForDoctors(docs) {
  resetFffClientCacheIfStale();
  const orcids = [
    ...new Set((docs || []).map((d) => doctorOrcid(d)).filter(Boolean)),
  ].filter((orcid) => !moduleState.fffByOrcid.has(fffCacheKey(orcid)));
  if (!orcids.length) return;

  const run = (async () => {
    const concurrency = 5;
    let idx = 0;
    async function worker() {
      while (idx < orcids.length) {
        const i = idx;
        idx += 1;
        await fetchFffProjects(orcids[i]);
      }
    }
    await Promise.all(
      Array.from({ length: Math.min(concurrency, orcids.length) }, () => worker())
    );
  })();

  moduleState.fffInflight = run;
  try {
    await run;
  } finally {
    if (moduleState.fffInflight === run) moduleState.fffInflight = null;
  }
}

function doctorHasFwfFunding(doc) {
  resetFffClientCacheIfStale();
  const orcid = doctorOrcid(doc);
  if (!orcid) return false;
  const projects = moduleState.fffByOrcid.get(fffCacheKey(orcid));
  return Array.isArray(projects) && projects.length > 0;
}

function emptyRelatedPayload() {
  return { pubmed: [], youtube: [], wko: [], tvpress: [], brands: [] };
}

/** Normalize live brands[] entries from doctorsearch / related enrichment. */
function normalizeBrandEntries(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => item && typeof item === 'object')
    .map((item) => {
      const scoreNum = Number(item.score);
      return {
        evoid: text(item.evoid).trim(),
        brandid: item.brandid == null || item.brandid === '' ? '' : item.brandid,
        brandname: text(item.brandname).trim(),
        activeingredient: text(item.activeingredient).trim(),
        score: Number.isFinite(scoreNum) ? scoreNum : 0,
      };
    })
    .filter((item) => item.brandname || item.activeingredient);
}

function brandsForDoctor(doc) {
  const key = doctorKey(doc);
  const related = key ? moduleState.relatedByEvoid.get(key) : null;
  if (related && Array.isArray(related.brands)) {
    return normalizeBrandEntries(related.brands);
  }
  return normalizeBrandEntries(doc && doc.brands);
}

/** Person detail never shows Marken / brand scores (use /marken ranking instead). */
function renderBrandsBlock(_doc) {
  return '';
}

function mergeBrandsOntoDoctor(evoid, brands) {
  const key = text(evoid).trim();
  if (!key) return;
  const list = normalizeBrandEntries(brands);
  if (typeof callbacks.mergeDoctorPatch === 'function') {
    callbacks.mergeDoctorPatch({ evoid: key, brands: list });
  }
}

/**
 * Enrich only the current page's EvoIDs via server proxy (includeRelatedData=true).
 * Caches per evoid; skips ids already loaded unless { force: true }.
 * Failed requests do NOT poison the cache with empty stubs (so detail open can retry).
 */
async function ensureRelatedForEvoids(evoids, { force = false } = {}) {
  const wanted = [
    ...new Set(
      (evoids || [])
        .map((id) => text(id).trim())
        .filter((id) => /^\d+$/.test(id))
    ),
  ];
  if (force) {
    wanted.forEach((id) => moduleState.relatedByEvoid.delete(id));
  }
  const ids = wanted.filter((id) => !moduleState.relatedByEvoid.has(id));
  if (!ids.length) return;

  const run = (async () => {
    try {
      const res = await fetch('/api/doctors/related', {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ evoids: ids }),
      });
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      if (!res.ok) {
        // Leave uncached so a later detail open / retry can succeed.
        return;
      }
      const data = await res.json();
      if (!data || data.success === false) return;
      if (data.enrichment) moduleState.relatedEnrichment = data.enrichment;
      const doctors = Array.isArray(data.doctors) ? data.doctors : [];
      const seen = new Set();
      for (const row of doctors) {
        const key = text(row && row.evoid).trim();
        if (!key) continue;
        seen.add(key);
        const brands = normalizeBrandEntries(row.brands);
        moduleState.relatedByEvoid.set(key, {
          pubmed: Array.isArray(row.pubmed) ? row.pubmed : [],
          youtube: Array.isArray(row.youtube) ? row.youtube : [],
          wko: Array.isArray(row.wko) ? row.wko : [],
          tvpress: Array.isArray(row.tvpress) ? row.tvpress : [],
          brands,
        });
        mergeBrandsOntoDoctor(key, brands);
      }
      // Genuine empty enrichment for returned-but-missing IDs only when request succeeded.
      ids.forEach((id) => {
        if (!seen.has(id) && !moduleState.relatedByEvoid.has(id)) {
          moduleState.relatedByEvoid.set(id, emptyRelatedPayload());
        }
      });
    } catch {
      // Network errors: do not cache empty.
    }
  })();

  moduleState.relatedInflight = run;
  try {
    await run;
  } finally {
    if (moduleState.relatedInflight === run) moduleState.relatedInflight = null;
  }
}

/** Patch left-aligned pubs + h-Index row after related-data arrives. */
function syncPubsLinkInOpenDetail(evoid) {
  if (!el.doctorDetailFields || !moduleState.openEvoid) return;
  const key = text(evoid || moduleState.openEvoid).trim();
  if (!key || text(moduleState.openEvoid) !== key) return;
  const doc = typeof callbacks.findDoctor === 'function' ? callbacks.findDoctor(key) : null;
  const count = pubmedItemsForEvoid(key).length;
  const hi = doc ? hindexNumber(doc) : null;
  // Drop legacy icon-row PubMed badge if any leftover markup remains.
  el.doctorDetailFields.querySelectorAll('.detail-pubmed-badge').forEach((node) => node.remove());
  const meta = renderProfileMeta(key, count, hi);
  const html = meta ? `<div class="detail-profile-meta-row">${meta}</div>` : '';
  const existing = el.doctorDetailFields.querySelector('.detail-profile-meta-row');
  if (!html) {
    if (existing) existing.remove();
    return;
  }
  if (existing) {
    existing.outerHTML = html;
    return;
  }
  const socials = el.doctorDetailFields.querySelector('.detail-socials');
  if (socials) socials.insertAdjacentHTML('afterend', html);
  else el.doctorDetailFields.insertAdjacentHTML('afterbegin', html);
}

function relatedStatusLabel(source) {
  const status = moduleState.relatedEnrichment && moduleState.relatedEnrichment[source];
  if (status === 'failed') return ' (Abruf fehlgeschlagen)';
  return '';
}

function renderRelatedLinkItem(href, title, meta, { extra = false } = {}) {
  const label = text(title).trim() || text(href).trim() || 'Eintrag';
  const metaHtml = meta ? `<span class="detail-related-meta">${escapeHtml(meta)}</span>` : '';
  const extraAttrs = extra ? ' class="is-extra" hidden' : '';
  if (href) {
    return `<li${extraAttrs}><a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>${metaHtml}</li>`;
  }
  return `<li${extraAttrs}><span>${escapeHtml(label)}</span>${metaHtml}</li>`;
}

function renderWeitereButton(moreCount, className) {
  if (!(moreCount > 0)) return '';
  return `<button type="button" class="${escapeHtml(className)}" data-expand-list aria-expanded="false">+${moreCount} weitere</button>`;
}

function expandCollapsedList(btn) {
  if (!btn) return;
  const root =
    btn.closest('.detail-fff-block') ||
    btn.closest('.detail-related-source') ||
    btn.closest('.pubs-preview-panel') ||
    btn.parentElement;
  if (!root) return;
  root.querySelectorAll('.is-extra[hidden]').forEach((node) => {
    node.hidden = false;
    node.removeAttribute('hidden');
    node.classList.remove('is-extra');
  });
  btn.remove();
}

function renderRelatedSourceBlock(label, sourceKey, items, mapItem) {
  const list = Array.isArray(items) ? items : [];
  const status = relatedStatusLabel(sourceKey);
  if (!list.length && !status) return '';
  if (!list.length && status) {
    return `<div class="detail-related-source"><h4>${escapeHtml(label)}${escapeHtml(status)}</h4></div>`;
  }
  const more = Math.max(0, list.length - RELATED_PREVIEW_LIMIT);
  const lis = list
    .map((item, index) => mapItem(item, { extra: index >= RELATED_PREVIEW_LIMIT }))
    .join('');
  const moreHtml = renderWeitereButton(more, 'detail-related-more');
  return `<div class="detail-related-source"><h4>${escapeHtml(label)}</h4><ul class="detail-related-list">${lis}</ul>${moreHtml}</div>`;
}

/**
 * Compact YouTube / WKO / Medienpräsenz sections for person detail
 * (below Profile / FWF). No "Verwandte Daten" heading.
 * PubMed stays under PROFILE via "{n} Publikationen".
 */
function renderRelatedBlock(evoid) {
  const key = text(evoid).trim();
  const related = key ? moduleState.relatedByEvoid.get(key) : null;
  if (!related) return '';
  const blocks = [
    renderRelatedSourceBlock('YouTube', 'youtube', related.youtube, (item, opts) =>
      renderRelatedLinkItem(
        item && (item.url || item.URL),
        item && (item.title || item.Title),
        item && item.views != null ? `${Number(item.views).toLocaleString('de-AT')} Views` : '',
        opts
      )
    ),
    renderRelatedSourceBlock('WKO', 'wko', related.wko, (item, opts) =>
      renderRelatedLinkItem(
        item && (item.url || item.URL),
        item && (item.name || item.Name),
        [item && (item.type || item.Type), item && (item.city || item.City)]
          .map((v) => text(v).trim())
          .filter(Boolean)
          .join(' · '),
        opts
      )
    ),
    renderRelatedSourceBlock('Medienpräsenz (Presse, TV)', 'tvpress', related.tvpress, (item, opts) => {
      const parsed = parseTvPressItem(item);
      return renderRelatedLinkItem(parsed.href, parsed.title, parsed.meta, opts);
    }),
  ].filter(Boolean);
  if (!blocks.length) return '';
  return `<div class="detail-related-block">${blocks.join('')}</div>`;
}

/** Known Austrian outlet labels by URL host (Medienpräsenz). */
const TVPRESS_HOST_OUTLETS = [
  { re: /(^|\.)kurier\.at$/i, name: 'Kurier' },
  { re: /(^|\.)krone\.at$/i, name: 'Krone' },
  { re: /(^|\.)diepresse\.com$/i, name: 'Die Presse' },
  { re: /(^|\.)derstandard\.at$/i, name: 'Der Standard' },
  { re: /(^|\.)orf\.at$/i, name: 'ORF' },
  { re: /(^|\.)oe24\.at$/i, name: 'oe24' },
  { re: /(^|\.)heute\.at$/i, name: 'Heute' },
  { re: /(^|\.)profil\.at$/i, name: 'profil' },
  { re: /(^|\.)news\.at$/i, name: 'NEWS' },
  { re: /(^|\.)tt\.com$/i, name: 'Tiroler Tageszeitung' },
  { re: /(^|\.)kleinezeitung\.at$/i, name: 'Kleine Zeitung' },
  { re: /(^|\.)sn\.at$/i, name: 'Salzburger Nachrichten' },
  { re: /(^|\.)vienna\.at$/i, name: 'vienna.at' },
  { re: /(^|\.)puls24\.at$/i, name: 'PULS 24' },
  { re: /(^|\.)servus\.com$/i, name: 'ServusTV' },
];

function hostFromUrl(rawUrl) {
  const href = text(rawUrl).trim();
  if (!href) return '';
  try {
    const u = new URL(href.includes('://') ? href : `https://${href}`);
    return (u.hostname || '').replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

function outletFromTvPressHost(host) {
  const h = text(host).trim().toLowerCase();
  if (!h) return '';
  for (const row of TVPRESS_HOST_OUTLETS) {
    if (row.re.test(h)) return row.name;
  }
  return '';
}

/** Pull outlet from title suffixes like "| kurier.at" / "- Radio Wien". */
function outletFromTvPressTitle(title) {
  const raw = text(title).trim();
  if (!raw) return { outlet: '', cleanTitle: '' };
  const pipe = raw.match(/\s+[|\u2013\u2014-]\s*([^|–—-]{2,40})$/);
  if (pipe) {
    const tail = pipe[1].trim();
    const lower = tail.toLowerCase();
    if (/kurier/.test(lower)) return { outlet: 'Kurier', cleanTitle: raw.slice(0, pipe.index).trim() };
    if (/krone/.test(lower)) return { outlet: 'Krone', cleanTitle: raw.slice(0, pipe.index).trim() };
    if (/die presse/.test(lower)) return { outlet: 'Die Presse', cleanTitle: raw.slice(0, pipe.index).trim() };
    if (/derstandard|der standard/.test(lower)) {
      return { outlet: 'Der Standard', cleanTitle: raw.slice(0, pipe.index).trim() };
    }
    if (/^radio\s+wien$/i.test(tail) || /\borf\b/i.test(tail)) {
      return { outlet: 'ORF', cleanTitle: raw.slice(0, pipe.index).trim() };
    }
    if (/edition zukunft/i.test(tail)) {
      return { outlet: 'Der Standard', cleanTitle: raw.slice(0, pipe.index).trim() };
    }
    // Generic site-looking suffix (kurier.at / krone.at)
    if (/\.[a-z]{2,}$/i.test(tail)) {
      const host = tail.replace(/^www\./i, '');
      const mapped = outletFromTvPressHost(host);
      if (mapped) return { outlet: mapped, cleanTitle: raw.slice(0, pipe.index).trim() };
    }
  }
  return { outlet: '', cleanTitle: raw };
}

/**
 * TVPress DTO is title/description/url (+ occasional medium/outlet fields).
 * Prefer explicit medium fields, then host heuristics, then title suffix.
 * Display: article title as link; meta starts with outlet before subtitle/description.
 */
function parseTvPressItem(item) {
  const href = text(item && (item.url || item.URL)).trim();
  const rawTitle = text(item && (item.title || item.Title)).trim();
  const description = text(
    item && (item.description || item.Description || item.subtitle || item.Subtitle)
  ).trim();
  const explicit = text(
    item &&
      (item.medium ||
        item.Medium ||
        item.outlet ||
        item.Outlet ||
        item.source ||
        item.Source ||
        item.publisher ||
        item.Publisher ||
        item.mediumName ||
        item.MediumName)
  ).trim();
  const fromTitle = outletFromTvPressTitle(rawTitle);
  const fromHost = outletFromTvPressHost(hostFromUrl(href));
  const outlet = explicit || fromHost || fromTitle.outlet;
  const title = fromTitle.cleanTitle || rawTitle || href || 'Eintrag';
  const bits = [];
  if (outlet) bits.push(outlet);
  if (description) bits.push(description.slice(0, 80));
  return { href, title, meta: bits.join(' · ') };
}

function pubmedItemsForEvoid(evoid) {
  const related = moduleState.relatedByEvoid.get(text(evoid).trim());
  return related && Array.isArray(related.pubmed) ? related.pubmed : [];
}

function pubmedDateMs(item) {
  const raw = text(item && (item.datePublished || item.DatePublished)).trim();
  if (!raw) return 0;
  const t = Date.parse(raw);
  return Number.isFinite(t) ? t : 0;
}

function formatPubmedDate(item) {
  const raw = text(item && (item.datePublished || item.DatePublished)).trim();
  if (!raw) return '';
  const t = Date.parse(raw);
  if (!Number.isFinite(t)) return raw.slice(0, 10);
  try {
    return new Date(t).toLocaleDateString('de-AT', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return raw.slice(0, 10);
  }
}

function pubmedHref(item) {
  const direct = text(item && (item.url || item.URL)).trim();
  if (direct) return direct;
  const id = item && (item.pubMedID || item.PubMedID || item.pubmedid);
  if (id == null || id === '') return '';
  return `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(String(id))}/`;
}

function sortedPubmedItems(items) {
  return (items || [])
    .slice()
    .sort((a, b) => pubmedDateMs(b) - pubmedDateMs(a));
}

function renderPubmedLogoImg({ className = 'detail-pubmed-logo', width = 720, height = 258 } = {}) {
  return `<img class="${escapeHtml(className)}" src="/assets/pubmed-logo.png" alt="" width="${width}" height="${height}" decoding="async" aria-hidden="true" />`;
}

function renderPubsLink(evoid, count) {
  if (!count) return '';
  const label = `${count} Publikationen`;
  return `<button type="button" class="detail-pubs-link" data-open-pubs="${escapeHtml(text(evoid))}" aria-label="${escapeHtml(label)} öffnen">${renderPubmedLogoImg({ className: 'detail-pubs-link-logo' })}<span class="detail-pubs-link-text">${escapeHtml(label)}</span><span class="detail-pubs-link-cue" aria-hidden="true"></span></button>`;
}

/** Small star beside h-Index when value is above 50 (animates once for 5s). */
function renderHindexStar(hIndex) {
  if (!(Number.isFinite(hIndex) && hIndex > 50)) return '';
  return `<span class="hindex-star" aria-hidden="true" title="h-Index über 50">★</span>`;
}

/** Compact meta: "{n} Publikationen" with small "h-Index:" beside it (omit 0/null/empty). */
function renderProfileMeta(evoid, pubmedCount, hIndex) {
  const pubs = renderPubsLink(evoid, pubmedCount);
  const hi =
    hIndex != null && Number.isFinite(hIndex) && hIndex > 0
      ? `<span class="detail-hindex-chip" title="Quelle: Scopus">h-Index: ${escapeHtml(String(hIndex))}${renderHindexStar(hIndex)}</span>`
      : '';
  if (!pubs && !hi) return '';
  const sep = pubs && hi ? `<span class="detail-profile-meta-sep" aria-hidden="true">·</span>` : '';
  return `<div class="detail-profile-meta">${pubs}${sep}${hi}</div>`;
}

function setPubsPreviewLayoutOpen(open) {
  document.body.classList.toggle(
    'pubs-preview-open',
    Boolean(open) && document.body.classList.contains('detail-open')
  );
}

function closePubsPreview() {
  if (!el.pubsPreview) return;
  el.pubsPreview.hidden = true;
  setPubsPreviewLayoutOpen(false);
  document.querySelectorAll('.detail-pubs-link.is-active').forEach((node) => {
    node.classList.remove('is-active');
  });
}

function openPubsPreview(evoid) {
  if (!el.pubsPreview || !el.pubsPreviewList) return;
  const key = text(evoid).trim();
  const items = sortedPubmedItems(pubmedItemsForEvoid(key));
  if (!items.length) return;

  closeSocialPreview();

  // Pane shows PubMed logo + publication list only (name stays in person details).
  // First 3 visible; „weitere“ expands the rest (same pattern as YouTube / Medienpräsenz).
  const more = Math.max(0, items.length - RELATED_PREVIEW_LIMIT);
  el.pubsPreviewList.innerHTML = items
    .map((item, index) => {
      const href = pubmedHref(item);
      // Strip [ ] for display only — PubMed URL stays unchanged.
      const title =
        text(item && (item.title || item.Title))
          .replace(/[\[\]]/g, '')
          .replace(/\s{2,}/g, ' ')
          .trim() || 'Ohne Titel';
      const meta = [formatPubmedDate(item), text(item && (item.journalFull || item.JournalFull)).trim()]
        .filter(Boolean)
        .join(' · ');
      const metaHtml = meta ? `<span class="pubs-preview-meta">${escapeHtml(meta)}</span>` : '';
      const extraClass = index >= RELATED_PREVIEW_LIMIT ? ' is-extra' : '';
      const extraHidden = index >= RELATED_PREVIEW_LIMIT ? ' hidden' : '';
      if (!href) {
        return `<li class="pubs-preview-item${extraClass}"${extraHidden}><span>${escapeHtml(title)}</span>${metaHtml}</li>`;
      }
      return `<li class="pubs-preview-item${extraClass}"${extraHidden}><a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(title)}</a>${metaHtml}</li>`;
    })
    .join('');

  const panel = el.pubsPreview.querySelector('.pubs-preview-panel');
  if (panel) {
    panel.querySelectorAll('[data-expand-list]').forEach((node) => node.remove());
    if (more > 0) {
      panel.insertAdjacentHTML('beforeend', renderWeitereButton(more, 'pubs-preview-more'));
    }
  }

  el.pubsPreview.hidden = false;
  setPubsPreviewLayoutOpen(true);
  document.querySelectorAll('.detail-pubs-link').forEach((node) => {
    node.classList.toggle('is-active', node.getAttribute('data-open-pubs') === key);
  });
}

function formatFffAmount(amount) {
  if (amount == null || Number.isNaN(Number(amount))) return '';
  // Dot thousands separator: "Bewilligungssumme: 197.222 €".
  const formatted = Number(amount).toLocaleString('de-DE', { maximumFractionDigits: 0 });
  return `Bewilligungssumme: ${formatted} €`;
}

/**
 * FFF block below Profile: compact grant lines (Ärzte + Marken shared detail).
 * Line 1: FWF (dark blue) · title
 * Line 2: Bewilligungssumme {n} € (when present)
 * Line 3: external-link icon
 * At most FFF_PREVIEW_LIMIT visible; rest behind „mehr …“.
 */
function renderFffBlock(projects) {
  const list = (projects || []).filter((p) => p && p.url);
  if (!list.length) return '';
  const lines = list
    .map((p, index) => {
      const amount = formatFffAmount(p.amount);
      const title = text(p.title).trim();
      const tip = [title, p.program, amount || '', p.grantDoi || p.grantId]
        .filter(Boolean)
        .join(' · ');
      // Geometric open-in-new: square frame with top-right gap + diagonal arrow (FWF only).
      const externalIcon =
        '<span class="detail-fff-icon-row" aria-hidden="true"><svg class="detail-fff-external" viewBox="0 0 24 24" width="16" height="16" fill="none" focusable="false"><path stroke="currentColor" stroke-width="2.25" stroke-linecap="square" stroke-linejoin="miter" d="M10 4.75H4.75v14.5h14.5V14"/><path stroke="currentColor" stroke-width="2.25" stroke-linecap="square" stroke-linejoin="miter" d="M13 4.75h6.25V11M19.25 4.75 11.5 12.5"/></svg></span>';
      const titleRow = title
        ? `<span class="detail-fff-title-row"><span class="detail-fff-brand">FWF</span><span class="detail-fff-sep"> · </span><span class="detail-fff-rest">${escapeHtml(title)}</span></span>`
        : `<span class="detail-fff-title-row"><span class="detail-fff-brand">FWF</span></span>`;
      const amountRow = amount
        ? `<span class="detail-fff-amount">${escapeHtml(amount)}</span>`
        : '';
      const extra = index >= FFF_PREVIEW_LIMIT;
      const extraClass = extra ? ' is-extra' : '';
      const hiddenAttr = extra ? ' hidden' : '';
      return `<a class="detail-fff-line${extraClass}"${hiddenAttr} href="${escapeHtml(p.url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(tip || 'Quelle öffnen')}">${titleRow}${amountRow}${externalIcon}<span class="detail-social-sr"> (öffnet Quelle)</span></a>`;
    })
    .join('');
  const more = Math.max(0, list.length - FFF_PREVIEW_LIMIT);
  const moreHtml = more
    ? `<button type="button" class="detail-fff-more" data-expand-list aria-expanded="false">mehr …</button>`
    : '';
  return `<div class="detail-fff-block"><div class="detail-fff-list">${lines}</div>${moreHtml}</div>`;
}

/** Profile icon order: CV → ORCID → OpenAlex (+ Awards) → Wikipedia → others. */
const PROFILE_ICON_ORDER = [
  'cv',
  'orcid',
  'openalex',
  'wikipedia',
  'linkedin',
  'researchgate',
  'facebook',
  'x',
  'instagram',
  'youtube',
  'xing',
  'tiktok',
];

function sortSocialLinksForProfile(links) {
  return links.slice().sort((a, b) => {
    const ia = PROFILE_ICON_ORDER.indexOf(a.icon);
    const ib = PROFILE_ICON_ORDER.indexOf(b.icon);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
  });
}

function renderSocialIconLink({ href, label, icon, display, showAwards }) {
  const safeHref = href || '#';
  const safeIcon = icon || 'homepage';
  const sourceLabel = SOCIAL_SOURCE_TIP_BY_ICON[safeIcon] || '';
  const tipClass = sourceLabel ? ' has-source-tip' : '';
  const tip = sourceLabel ? sourceTipAttrs(sourceLabel) : ` title="${escapeHtml(label)}"`;
  const main = `<a class="detail-social-link${tipClass}" href="${escapeHtml(safeHref)}" data-social-preview data-social-icon="${escapeHtml(safeIcon)}" data-social-label="${escapeHtml(label)}" target="_blank" rel="noopener noreferrer"${tip} aria-label="${escapeHtml(label)}">${socialIconSvg(safeIcon)}<span class="detail-social-sr">${escapeHtml(label)}</span></a>`;

  // Awards under OpenAlex only when OpenAlex reports awards_count > 0.
  if (safeIcon === 'openalex' && showAwards) {
    const awardsHref = openAlexAwardsUrl(display || href);
    if (!awardsHref) return main;
    return `<span class="detail-social-with-awards">${main}<a class="detail-openalex-awards" href="${escapeHtml(awardsHref)}" target="_blank" rel="noopener noreferrer" title="OpenAlex Awards">Awards</a></span>`;
  }

  return main;
}

const SV_TOOLTIP = 'Quelle: BMJ';
/** Official JustizOnline Sachverständigen-Suche (fallback when no W-ID). */
const SV_LIST_URL = 'https://justizonline.gv.at/jop/web/sachverstaendigensuche';
/**
 * JustizOnline / BMJ expert profile deep-link.
 * Pattern: https://justizonline.gv.at/jop/web/exl/{expertwitnessid}
 * e.g. expertwitnessid W205072 → …/exl/W205072
 */
const SV_PROFILE_URL_PREFIX = 'https://justizonline.gv.at/jop/web/exl/';

/** Extract JustizOnline address code (W + digits) from DataMatcher `expertwitnessid`. */
function expertWitnessIdFromDoc(doc) {
  const raw = fieldNonEmpty(doc, [
    'expertwitnessid',
    'expertWitnessId',
    'ExpertWitnessId',
    'expertWitnessID',
  ]);
  if (!raw) return '';
  const m = String(raw).trim().match(/\bW\d+\b/i);
  return m ? m[0].toUpperCase() : '';
}

function expertWitnessProfileUrl(doc) {
  const id = expertWitnessIdFromDoc(doc);
  return id ? `${SV_PROFILE_URL_PREFIX}${id}` : SV_LIST_URL;
}

/** Clickable circular SV mark → JustizOnline expert profile (target=_blank). */
function renderSvProfileBadge(doc) {
  const tip = escapeHtml(SV_TOOLTIP);
  const label = 'Sachverständiger';
  const href = expertWitnessProfileUrl(doc);
  const id = expertWitnessIdFromDoc(doc);
  const aria = id ? `${label} ${id}` : label;
  return `<a class="detail-sv-badge has-source-tip" href="${escapeHtml(href)}" data-social-preview data-social-icon="sv" data-social-label="${label}" target="_blank" rel="noopener noreferrer" title="${tip}" data-tip="${tip}" aria-label="${escapeHtml(aria)}"><img class="detail-sv-badge-img" src="/assets/sv-logo.png" alt="SV" width="128" height="128" /><span class="detail-social-sr">SV</span></a>`;
}

function truncateUrlLabel(value, max = 30) {
  const full = text(value);
  if (full.length <= max) return full;
  return `${full.slice(0, max)}...`;
}

/** Display-only: drop leading http(s):// and a single trailing slash. */
function formatHomepageDisplay(value) {
  let out = text(value).trim();
  out = out.replace(/^https?:\/\//i, '');
  out = out.replace(/\/+$/, '');
  return out;
}

function renderHomepageRow({ href, display }) {
  const safeHref = href || '#';
  const tipLabel = text(display) || safeHref;
  const fullLabel = formatHomepageDisplay(tipLabel) || formatHomepageDisplay(safeHref) || tipLabel;
  const shortLabel = truncateUrlLabel(fullLabel, 30);
  const longClass = fullLabel.length > 30 ? ' detail-link-long' : '';
  // Visible text is cleaned/truncated; href stays absolute.
  return `<div class="detail-homepage"><dt>${socialIconSvg('homepage')}<span class="detail-social-sr">Homepage</span></dt><dd><a href="${escapeHtml(safeHref)}" title="${escapeHtml(tipLabel)}" data-tip="${escapeHtml(tipLabel)}" data-social-preview data-social-icon="homepage" data-social-label="Homepage" target="_blank" rel="noopener noreferrer" class="detail-homepage-url${longClass}">${escapeHtml(shortLabel)}</a></dd></div>`;
}

function collectSocialLinksFromDoc(doc) {
  const byIcon = new Map();
  const mark = (href, icon, label, display) => {
    if (!href || !icon || icon === 'homepage') return;
    if (byIcon.has(icon)) return;
    byIcon.set(icon, {
      href,
      icon,
      label: label || socialLabelForIcon(icon),
      display: display || href,
    });
  };

  for (const def of DETAIL_FIELD_DEFS) {
    if (def.kind !== 'social' && def.kind !== 'openalex') continue;
    const picked = pickDoctorField(doc, def.keys);
    if (!picked.key) continue;
    const display = text(picked.value).trim();
    if (!display && !(def.kind === 'openalex' && resolvedOpenAlexAuthorId(doc))) continue;

    if (def.kind === 'openalex') {
      const authorId = resolvedOpenAlexAuthorId(doc) || openAlexAuthorId(display);
      const href = openAlexProfileUrl(authorId);
      // Skip non-id placeholders (e.g. a display name stored in openalexid).
      if (!href) continue;
      mark(href, 'openalex', 'OpenAlex', authorId);
      continue;
    }

    const href = hrefForField('link', picked.value);
    if (!href) continue;
    const fromUrl = socialIconFromUrl(href);
    const icon = fromUrl || def.icon || socialIconForKey(picked.key);
    if (!icon || icon === 'homepage') continue;
    mark(href, icon, socialLabelForIcon(icon), display);
  }

  // Sweep every string field for known profile hosts (covers misfiled LinkedIn/RG URLs).
  for (const [key, value] of Object.entries(doc || {})) {
    if (value === null || typeof value === 'object') continue;
    const display = text(value).trim();
    if (!display) continue;
    const href = hrefForField('link', value);
    if (!href) continue;
    const icon = socialIconFromUrl(href);
    if (!icon) continue;
    // Skip photo CDN URLs that only happen to live on a social host.
    if (key.toLocaleLowerCase('en-US').includes('photo') && !/\/in\//i.test(href) && !/profile\//i.test(href)) {
      continue;
    }
    mark(href, icon, socialLabelForIcon(icon), display);
  }

  return Array.from(byIcon.values());
}

function text(value) {
  if (value === null || value === undefined) return '';
  return String(value);
}

/** Friendly labels for leftover API keys shown in the detail pane. */
function labelForExtraField(key) {
  const k = text(key).toLocaleLowerCase('en-US');
  if (k === 'workstation' || k === 'dienstort') return 'DIENSTORT';
  if (k === 'oaknumber') return 'ÖÄK-Nr.';
  return text(key);
}

function compareDe(a, b) {
  return text(a).localeCompare(text(b), 'de', { sensitivity: 'base', numeric: true });
}

function fieldNonEmpty(doc, keys) {
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(doc, key)) continue;
    const raw = text(doc[key]).trim();
    if (raw) return raw;
  }
  return '';
}

/** Presence for Weitere Filter — uses API fields; LinkedIn/RG also via URL host scan. */
function doctorHasPresence(doc, kind) {
  switch (kind) {
    case 'facebook': {
      const v = fieldNonEmpty(doc, ['facebook', 'Facebook']);
      if (v && socialIconFromUrl(v) !== 'linkedin') return true;
      return doctorUrlMentions(doc, ['facebook.com', 'fb.com', 'fb.me']);
    }
    case 'x': {
      const v = fieldNonEmpty(doc, ['x', 'X', 'twitter', 'Twitter']);
      if (v) return true;
      return doctorUrlMentions(doc, ['x.com', 'twitter.com']);
    }
    case 'linkedin': {
      const v = fieldNonEmpty(doc, ['linkedin', 'LinkedIn', 'linkedIn']);
      if (v) return true;
      return doctorUrlMentions(doc, ['linkedin.com']);
    }
    case 'researchgate': {
      const v = fieldNonEmpty(doc, ['researchgate', 'ResearchGate', 'researchGate']);
      if (v) return true;
      return doctorUrlMentions(doc, ['researchgate.net']);
    }
    case 'orcid': {
      const v = fieldNonEmpty(doc, ['orcid', 'ORCID', 'Orcid']);
      if (v) return true;
      return doctorUrlMentions(doc, ['orcid.org']);
    }
    case 'openalex': {
      const v = fieldNonEmpty(doc, ['openalexid', 'openAlexId', 'OpenAlexId', 'openalex']);
      if (v) return true;
      return doctorUrlMentions(doc, ['openalex.org']);
    }
    case 'wikipedia': {
      const v = fieldNonEmpty(doc, ['wikipedia', 'Wikipedia', 'wikipediaUrl', 'WikipediaUrl']);
      if (v) return true;
      return doctorUrlMentions(doc, ['wikipedia.org']);
    }
    case 'cv': {
      const v = fieldNonEmpty(doc, ['cv', 'CV', 'Cv', 'lebenslauf', 'Lebenslauf']);
      return Boolean(v);
    }
    case 'sv': {
      // DataMatcher: expertwitness Yes/No — court-sworn expert witness (Sachverständiger).
      const raw = fieldNonEmpty(doc, ['expertwitness', 'expertWitness', 'ExpertWitness', 'sv', 'SV']);
      if (!raw) return false;
      const n = raw.toLocaleLowerCase('de-AT');
      return ['yes', 'y', 'true', '1', 'ja', 'j'].includes(n);
    }
    case 'hindex': {
      const raw = fieldNonEmpty(doc, ['hindex', 'hIndex', 'HIndex', 'h_index']);
      if (!raw) return false;
      const n = Number(String(raw).replace(',', '.'));
      return Number.isFinite(n) && n > 0;
    }
    case 'fwf':
      return doctorHasFwfFunding(doc);
    default:
      return false;
  }
}

function doctorUrlMentions(doc, needles) {
  const blob = [
    doc.facebook,
    doc.homepage,
    doc.linkedin,
    doc.researchgate,
    doc.x,
    doc.twitter,
    doc.orcid,
    doc.openalexid,
    doc.openalex,
    doc.wikipedia,
    doc.cv,
    doc.externalphoto,
  ]
    .map((v) => text(v).toLocaleLowerCase('en-US'))
    .join(' ');
  return needles.some((n) => blob.includes(n));
}

function hindexNumber(doc) {
  const raw = fieldNonEmpty(doc, ['hindex', 'hIndex', 'HIndex', 'h_index']);
  if (!raw) return null;
  const n = Number(String(raw).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function doctorKey(doc) {
  return text(doc && doc.evoid);
}

/** Parse DataMatcher `birthyear` (number or numeric string). */
function birthYearFromDoc(doc) {
  const raw = fieldNonEmpty(doc, ['birthyear', 'birthYear', 'BirthYear']);
  if (!raw) return null;
  const year = Number.parseInt(String(raw).trim(), 10);
  const current = new Date().getFullYear();
  if (!Number.isFinite(year) || year < 1900 || year > current) return null;
  return year;
}

/**
 * Current age from birth year only (no month/day in API).
 * Uses calendar-year difference — displayed as age, never as the year.
 */
function ageFromBirthYear(doc) {
  const year = birthYearFromDoc(doc);
  if (year == null) return null;
  const age = new Date().getFullYear() - year;
  if (age < 0 || age > 120) return null;
  return age;
}

function syncDetailPhotoWrap(photoVisible) {
  if (!el.doctorDetailPhotoWrap) return;
  el.doctorDetailPhotoWrap.hidden = !photoVisible;
  if (photoVisible) el.doctorDetailPhotoWrap.removeAttribute('hidden');
  else el.doctorDetailPhotoWrap.setAttribute('hidden', '');
}

function pickDoctorField(doc, keys) {
  if (!doc || typeof doc !== 'object') return { key: null, value: undefined };
  const entries = Object.keys(doc);
  for (const want of keys) {
    const found = entries.find((k) => k.toLocaleLowerCase('en-US') === String(want).toLocaleLowerCase('en-US'));
    if (found !== undefined) return { key: found, value: doc[found] };
  }
  return { key: null, value: undefined };
}

function formatYesNo(value) {
  const raw = text(value).trim().toLocaleLowerCase('de-AT');
  if (!raw) return '';
  if (['yes', 'y', 'true', '1', 'ja', 'j'].includes(raw)) return 'Yes';
  if (['no', 'n', 'false', '0', 'nein'].includes(raw)) return 'No';
  return text(value);
}

/** Allow only http(s) URLs for rendered href/src (blocks javascript:/data:/etc.). */
function isHttpUrl(value) {
  try {
    const parsed = new URL(String(value));
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function hrefForField(kind, value) {
  const raw = text(value).trim();
  if (!raw) return '';
  if (kind === 'openalex') {
    if (/^https?:\/\//i.test(raw)) return isHttpUrl(raw) ? raw : '';
    const built = `https://openalex.org/${encodeURIComponent(raw)}`;
    return isHttpUrl(built) ? built : '';
  }
  if (kind === 'link') {
    if (/^https?:\/\//i.test(raw)) return isHttpUrl(raw) ? raw : '';
    if (/^www\./i.test(raw)) {
      const built = `https://${raw}`;
      return isHttpUrl(built) ? built : '';
    }
    if (raw.includes('@') && !raw.includes(' ') && !/^https?:/i.test(raw)) {
      return `mailto:${raw}`;
    }
    if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(raw)) {
      const built = `https://${raw}`;
      return isHttpUrl(built) ? built : '';
    }
    if (/^orcid\.org\//i.test(raw)) {
      const built = `https://${raw}`;
      return isHttpUrl(built) ? built : '';
    }
    if (/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/i.test(raw)) {
      return `https://orcid.org/${raw}`;
    }
  }
  return isHttpUrl(raw) ? raw : '';
}

function setDetailLayoutOpen(open) {
  document.body.classList.toggle('detail-open', Boolean(open));
  if (!open) {
    document.body.classList.remove('social-preview-open');
    document.body.classList.remove('pubs-preview-open');
  }
}

function setSocialPreviewLayoutOpen(open) {
  document.body.classList.toggle('social-preview-open', Boolean(open) && document.body.classList.contains('detail-open'));
}

function closeSocialPreview() {
  if (!el.socialPreview) return;
  el.socialPreview.hidden = true;
  setSocialPreviewLayoutOpen(false);
  document.querySelectorAll('[data-social-preview].is-active').forEach((node) => {
    node.classList.remove('is-active');
  });
}

function hostFromHref(href) {
  try {
    return new URL(href).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function openSocialPreview({ href, icon, label }) {
  if (!el.socialPreview || !href) return;
  closePubsPreview();
  const network = label || socialLabelForIcon(icon) || 'Profile';
  const kind = icon || socialIconFromUrl(href) || 'homepage';
  const host = hostFromHref(href);

  if (el.socialPreviewIcon) {
    if (kind === 'sv') {
      el.socialPreviewIcon.innerHTML = `<img class="social-preview-sv-img" src="/assets/sv-logo.png" alt="SV" width="128" height="128" />`;
    } else if (kind === 'openalex') {
      el.socialPreviewIcon.innerHTML = `<img class="social-preview-openalex-img" src="/assets/openalex-logo.png" alt="OpenAlex" width="233" height="228" />`;
    } else if (kind === 'wikipedia') {
      el.socialPreviewIcon.innerHTML = `<img class="social-preview-wikipedia-img" src="/assets/wikipedia-icon.png" alt="Wikipedia" width="128" height="128" />`;
    } else if (kind === 'cv') {
      el.socialPreviewIcon.innerHTML = `<img class="social-preview-cv-img" src="/assets/cv-icon.png" alt="CV" width="128" height="128" />`;
    } else {
      el.socialPreviewIcon.innerHTML = socialIconSvg(kind);
    }
  }
  if (el.socialPreviewTitle) {
    el.socialPreviewTitle.textContent = network;
  }
  if (el.socialPreviewHost) {
    el.socialPreviewHost.textContent = host || '—';
    el.socialPreviewHost.hidden = !host;
  }
  if (el.socialPreviewUrl) {
    el.socialPreviewUrl.textContent = href;
  }
  if (el.socialPreviewOpen) {
    el.socialPreviewOpen.href = href;
  }
  if (el.socialPreviewCopy) {
    el.socialPreviewCopy.textContent = 'Link kopieren';
    el.socialPreviewCopy.disabled = false;
  }

  el.socialPreview.hidden = false;
  setSocialPreviewLayoutOpen(true);

  document.querySelectorAll('[data-social-preview]').forEach((node) => {
    const match = node.getAttribute('href') === href;
    node.classList.toggle('is-active', match);
  });
}

async function copySocialPreviewLink() {
  const href = el.socialPreviewOpen?.getAttribute('href') || '';
  if (!href || href === '#' || !el.socialPreviewCopy) return;
  try {
    await navigator.clipboard.writeText(href);
    el.socialPreviewCopy.textContent = 'Kopiert';
    window.setTimeout(() => {
      if (el.socialPreviewCopy) el.socialPreviewCopy.textContent = 'Link kopieren';
    }, 1600);
  } catch {
    el.socialPreviewCopy.textContent = 'Kopieren fehlgeschlagen';
  }
}

function closeDoctorDetail() {
  if (!el.doctorDetail) return;
  closeSocialPreview();
  closePubsPreview();
  el.doctorDetail.hidden = true;
  moduleState.openEvoid = null;
  setDetailLayoutOpen(false);
  if (typeof callbacks.onOpenEvoidChange === 'function') callbacks.onOpenEvoidChange(null);
  if (typeof callbacks.markOpenRow === 'function') callbacks.markOpenRow();
}

async function openDoctorDetail(doc) {
  if (!el.doctorDetail || !doc) return;
  const wasHidden = el.doctorDetail.hidden;

  // Resolve a real OpenAlex A-id when the API stored a name (or nothing usable).
  await resolveOpenAlexAuthorId(doc);
  // Related data for this EvoID — force refresh so a failed page-batch cannot hide PubMed.
  await ensureRelatedForEvoids([doctorKey(doc)], { force: true });
  // FFF / FWF Forschungsradar — always re-fetch on detail open so a prior
  // filter-sweep empty/429 cannot hide grants for this person.
  const fffProjects = await fetchFffProjects(doctorOrcid(doc), { force: true });
  const fffBlock = renderFffBlock(fffProjects);

  const academicTitle = text(pickDoctorField(doc, ['title', 'Title']).value).trim();
  const givenName = text(
    pickDoctorField(doc, ['firstname', 'firstName', 'FirstName']).value
  ).trim();
  const familyName = text(
    pickDoctorField(doc, ['lastname', 'lastName', 'LastName']).value
  ).trim();
  const personName = [givenName, familyName].filter(Boolean).join(' ');
  const displayName = [academicTitle, personName].filter(Boolean).join(' ') || 'Person';
  // Prefer one line; if the header wraps, break after title so Vorname+Nachname stay together.
  el.doctorDetailTitle.replaceChildren();
  if (academicTitle && personName) {
    const titleSpan = document.createElement('span');
    titleSpan.className = 'doctor-detail-academic-title';
    titleSpan.textContent = academicTitle;
    const nameSpan = document.createElement('span');
    nameSpan.className = 'doctor-detail-person-name';
    nameSpan.textContent = personName;
    el.doctorDetailTitle.append(titleSpan, document.createTextNode(' '), nameSpan);
  } else {
    el.doctorDetailTitle.textContent = displayName;
  }
  // Ort + Hauptfach/Zusatzfach sit beside the photo; body rows are omitted (headerOnly).
  const city = text(doc.city).trim();
  const oakNumber = text(
    pickDoctorField(doc, ['oaknumber', 'oakNumber', 'OakNumber', 'Oaknumber']).value
  ).trim();
  if (el.doctorDetailSub) {
    // City + quiet ÖÄK-Nr. as secondary header meta (muted, smaller than name/title).
    const parts = [];
    if (city) parts.push(`<span class="doctor-detail-city">${escapeHtml(city)}</span>`);
    if (oakNumber) {
      parts.push(
        `<span class="doctor-detail-oak has-source-tip" title="Quelle: ÖÄK" data-tip="Quelle: ÖÄK">ÖÄK-Nr. ${escapeHtml(oakNumber)}</span>`
      );
    }
    el.doctorDetailSub.innerHTML = parts.length
      ? parts.join('<span class="doctor-detail-sub-sep" aria-hidden="true"> · </span>')
      : '';
    el.doctorDetailSub.hidden = parts.length === 0;
  }
  if (el.doctorDetailSpecialties) {
    const haupt = text(
      pickDoctorField(doc, ['specialization', 'Specialization']).value
    ).trim();
    const zusatz = text(
      pickDoctorField(doc, [
        'additionalspecialization',
        'additionalSpecialization',
        'AdditionalSpecialization',
      ]).value
    ).trim();
    const specialtyLines = [];
    if (haupt) {
      specialtyLines.push(
        `<p class="doctor-detail-specialty" title="Hauptfach">${escapeHtml(haupt)}</p>`
      );
    }
    if (zusatz) {
      specialtyLines.push(
        `<p class="doctor-detail-specialty" title="Additivfach">${escapeHtml(zusatz)}</p>`
      );
    }
    el.doctorDetailSpecialties.innerHTML = specialtyLines.join('');
    el.doctorDetailSpecialties.hidden = specialtyLines.length === 0;
  }

  const photo = pickDoctorField(doc, ['externalphoto', 'externalPhoto', 'ExternalPhoto', 'photo', 'image']);
  const photoUrl = hrefForField('link', photo.value);
  const birthYear = birthYearFromDoc(doc);
  const ageYears = ageFromBirthYear(doc);
  let photoVisible = false;

  if (photoUrl && el.doctorDetailPhoto) {
    el.doctorDetailPhoto.hidden = false;
    photoVisible = true;
    el.doctorDetailPhoto.href = photoUrl;
    el.doctorDetailPhoto.innerHTML = `<img src="${escapeHtml(photoUrl)}" alt="Foto von ${escapeHtml(displayName)}" loading="lazy" referrerpolicy="no-referrer" />`;
    const photoHost = hostFromHref(photoUrl);
    if (photoHost) {
      const tip = sourceTipText(photoHost);
      el.doctorDetailPhoto.classList.add('has-source-tip');
      el.doctorDetailPhoto.title = tip;
      el.doctorDetailPhoto.setAttribute('data-tip', tip);
    } else {
      el.doctorDetailPhoto.classList.remove('has-source-tip');
      el.doctorDetailPhoto.removeAttribute('title');
      el.doctorDetailPhoto.removeAttribute('data-tip');
    }
    // Broken / 404 photos: hide photo; keep age badge if present.
    const img = el.doctorDetailPhoto.querySelector('img');
    if (img) {
      const hideBrokenPhoto = () => {
        el.doctorDetailPhoto.hidden = true;
        el.doctorDetailPhoto.removeAttribute('href');
        el.doctorDetailPhoto.classList.remove('has-source-tip');
        el.doctorDetailPhoto.removeAttribute('title');
        el.doctorDetailPhoto.removeAttribute('data-tip');
        el.doctorDetailPhoto.innerHTML = '';
        syncDetailPhotoWrap(false);
      };
      img.addEventListener('error', hideBrokenPhoto, { once: true });
      if (img.complete && img.naturalWidth === 0) hideBrokenPhoto();
    }
  } else if (el.doctorDetailPhoto) {
    el.doctorDetailPhoto.hidden = true;
    el.doctorDetailPhoto.removeAttribute('href');
    el.doctorDetailPhoto.classList.remove('has-source-tip');
    el.doctorDetailPhoto.removeAttribute('title');
    el.doctorDetailPhoto.removeAttribute('data-tip');
    el.doctorDetailPhoto.innerHTML = '';
  }

  if (el.doctorDetailAge) {
    if (ageYears != null && birthYear != null) {
      const yearTip = `Geburtsjahr: ${birthYear}`;
      el.doctorDetailAge.hidden = false;
      el.doctorDetailAge.removeAttribute('hidden');
      el.doctorDetailAge.textContent = String(ageYears);
      el.doctorDetailAge.setAttribute('aria-label', `Alter ${ageYears} Jahre, ${yearTip}`);
      // App CSS tip (data-tip) — no native title, no help-cursor "?".
      el.doctorDetailAge.classList.add('has-source-tip');
      el.doctorDetailAge.setAttribute('data-tip', yearTip);
      el.doctorDetailAge.removeAttribute('title');
    } else {
      el.doctorDetailAge.hidden = true;
      el.doctorDetailAge.setAttribute('hidden', '');
      el.doctorDetailAge.textContent = '';
      el.doctorDetailAge.classList.remove('has-source-tip');
      el.doctorDetailAge.removeAttribute('aria-label');
      el.doctorDetailAge.removeAttribute('data-tip');
      el.doctorDetailAge.removeAttribute('title');
    }
  }

  syncDetailPhotoWrap(photoVisible);

  const usedKeys = new Set(DETAIL_OMITTED_KEY_SET);
  const rows = [];
  const socialLinks = collectSocialLinksFromDoc(doc);

  for (const def of DETAIL_FIELD_DEFS) {
    const picked = pickDoctorField(doc, def.keys);
    if (!picked.key) continue;
    usedKeys.add(picked.key.toLocaleLowerCase('en-US'));
    if (def.headerOnly) continue;

    let display = text(picked.value).trim();
    if (def.kind === 'yesno') display = formatYesNo(picked.value);

    // Social / profile links are rendered as icons below (and skipped here),
    // except a true personal homepage URL (not a LinkedIn/RG/etc. profile).
    if (def.kind === 'social' || def.kind === 'openalex') {
      if (!display) continue;
      const href = hrefForField(def.kind === 'openalex' ? 'openalex' : 'link', picked.value);
      if (!href) continue;
      const fromUrl = socialIconFromUrl(href);
      const icon = fromUrl || def.icon || socialIconForKey(picked.key) || 'homepage';
      if (icon === 'homepage') {
        rows.push(renderHomepageRow({ href, display }));
      }
      continue;
    }

    // Hide empty / null / blank detail rows (VPNR, h-Index, …).
    if (!display) continue;

    let valueHtml;
    if (def.kind === 'link') {
      const href = hrefForField('link', picked.value);
      valueHtml = href
        ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(display)}</a>`
        : escapeHtml(display);
    } else {
      valueHtml = escapeHtml(display);
    }
    const classes = [];
    if (def.compact) classes.push('detail-evoid');
    if (def.sourceTip) classes.push('has-source-tip');
    const rowClass = classes.length ? ` class="${classes.join(' ')}"` : '';
    const tip = def.sourceTip ? sourceTipAttrs(def.sourceTip) : '';
    rows.push(`<div${rowClass}${tip}><dt>${escapeHtml(def.label)}</dt><dd>${valueHtml}</dd></div>`);
  }

  // Any additional API fields not in the known map (skip social keys — handled via icons).
  const extras = Object.keys(doc)
    .filter((k) => !k.startsWith('_'))
    .filter((k) => !usedKeys.has(k.toLocaleLowerCase('en-US')))
    .sort(compareDe);
  for (const key of extras) {
    const value = doc[key];
    if (value !== null && typeof value === 'object') continue;
    const display = text(value).trim();
    if (!display) continue;
    if (SOCIAL_EXTRA_KEY_RE.test(key)) continue;
    if (socialIconFromUrl(display)) continue;
    rows.push(
      `<div><dt>${escapeHtml(labelForExtraField(key))}</dt><dd>${escapeHtml(display)}</dd></div>`
    );
  }

  const isSv = doctorHasPresence(doc, 'sv');
  const evoidKey = doctorKey(doc);
  const pubmedCount = pubmedItemsForEvoid(evoidKey).length;
  const profileMeta = renderProfileMeta(evoidKey, pubmedCount, hindexNumber(doc));
  if (socialLinks.length || isSv) {
    const ordered = sortSocialLinksForProfile(socialLinks);
    const openAlexHasAwards = resolvedOpenAlexHasAwards(doc);
    const icons = [
      ...ordered.map((s) =>
        renderSocialIconLink({
          ...s,
          showAwards: s.icon === 'openalex' && openAlexHasAwards,
        })
      ),
      ...(isSv ? [renderSvProfileBadge(doc)] : []),
    ].join('');
    const iconsHtml = icons
      ? `<div class="detail-social-icons">${icons}</div>`
      : '';
    rows.push(
      `<div class="detail-socials"><div class="detail-social-list">${iconsHtml}</div></div>`
    );
  }
  // Publikationen + h-Index: own left-aligned row (not nested under Profile icons).
  if (profileMeta) {
    rows.push(`<div class="detail-profile-meta-row">${profileMeta}</div>`);
  }
  // FFF sits below Profile (and the photo/header above) as its own readable block with amounts.
  if (fffBlock) rows.push(fffBlock);
  // Marken / brand scores intentionally omitted from person detail.
  // YouTube / WKO / Medienpräsenz — PubMed uses the dedicated publications pane.
  const relatedBlock = renderRelatedBlock(evoidKey);
  if (relatedBlock) rows.push(relatedBlock);

  el.doctorDetailFields.innerHTML = rows.join('') || '<div><dt>–</dt><dd class="doctor-detail-empty">Keine Felder</dd></div>';
  moduleState.openEvoid = evoidKey;
  closeSocialPreview();
  closePubsPreview();
  el.doctorDetail.hidden = false;
  setDetailLayoutOpen(true);
  if (typeof callbacks.onOpenEvoidChange === 'function') callbacks.onOpenEvoidChange(evoidKey);
  if (typeof callbacks.markOpenRow === 'function') callbacks.markOpenRow();
  // Focus close only on first open — keep list keyboard-friendly when swapping rows.
  if (wasHidden && el.doctorDetailClose) el.doctorDetailClose.focus();
}

function escapeHtml(value) {
  return text(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

  function init(opts) {
    opts = opts || {};
    const map = opts.elements || opts;
    el = {
      doctorDetail: map.doctorDetail || document.getElementById('doctor-detail'),
      doctorDetailTitle: map.doctorDetailTitle || document.getElementById('doctor-detail-title'),
      doctorDetailSub: map.doctorDetailSub || document.getElementById('doctor-detail-sub'),
      doctorDetailSpecialties: map.doctorDetailSpecialties || document.getElementById('doctor-detail-specialties'),
      doctorDetailPhotoWrap: map.doctorDetailPhotoWrap || document.getElementById('doctor-detail-photo-wrap'),
      doctorDetailPhoto: map.doctorDetailPhoto || document.getElementById('doctor-detail-photo'),
      doctorDetailAge: map.doctorDetailAge || document.getElementById('doctor-detail-age'),
      doctorDetailFields: map.doctorDetailFields || document.getElementById('doctor-detail-fields'),
      doctorDetailClose: map.doctorDetailClose || document.getElementById('doctor-detail-close'),
      socialPreview: map.socialPreview || document.getElementById('social-preview'),
      socialPreviewClose: map.socialPreviewClose || document.getElementById('social-preview-close'),
      socialPreviewIcon: map.socialPreviewIcon || document.getElementById('social-preview-icon'),
      socialPreviewTitle: map.socialPreviewTitle || document.getElementById('social-preview-title'),
      socialPreviewHost: map.socialPreviewHost || document.getElementById('social-preview-host'),
      socialPreviewUrl: map.socialPreviewUrl || document.getElementById('social-preview-url'),
      socialPreviewOpen: map.socialPreviewOpen || document.getElementById('social-preview-open'),
      socialPreviewCopy: map.socialPreviewCopy || document.getElementById('social-preview-copy'),
      pubsPreview: map.pubsPreview || document.getElementById('pubs-preview'),
      pubsPreviewClose: map.pubsPreviewClose || document.getElementById('pubs-preview-close'),
      pubsPreviewList: map.pubsPreviewList || document.getElementById('pubs-preview-list'),
    };
    callbacks = {
      onOpenEvoidChange: opts.onOpenEvoidChange || null,
      markOpenRow: opts.markOpenRow || null,
      findDoctor: opts.findDoctor || null,
      mergeDoctorPatch: opts.mergeDoctorPatch || null,
    };
    return api;
  }

  function bindChrome(extra) {
    if (chromeBound) return api;
    chromeBound = true;
    extra = extra || {};
    if (el.doctorDetailClose) {
      el.doctorDetailClose.addEventListener('click', () => closeDoctorDetail());
    }
    if (el.socialPreviewClose) {
      el.socialPreviewClose.addEventListener('click', () => closeSocialPreview());
    }
    if (el.pubsPreviewClose) {
      el.pubsPreviewClose.addEventListener('click', () => closePubsPreview());
    }
    if (el.socialPreviewCopy) {
      el.socialPreviewCopy.addEventListener('click', () => {
        copySocialPreviewLink();
      });
    }
    function onSocialPreviewClick(event) {
      const expandBtn = event.target.closest('[data-expand-list]');
      if (expandBtn) {
        event.preventDefault();
        expandCollapsedList(expandBtn);
        return;
      }
      const pubsBtn = event.target.closest('[data-open-pubs]');
      if (pubsBtn) {
        event.preventDefault();
        openPubsPreview(pubsBtn.getAttribute('data-open-pubs'));
        return;
      }
      const link = event.target.closest('[data-social-preview]');
      if (!link) return;
      if (event.defaultPrevented) return;
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      openSocialPreview({
        href: link.getAttribute('href') || PRODUKTINFO_FACHINFO_URL,
        icon: link.getAttribute('data-social-icon'),
        label: link.getAttribute('data-social-label'),
      });
    }
    if (el.doctorDetailFields) {
      el.doctorDetailFields.addEventListener('click', onSocialPreviewClick);
    }
    if (el.pubsPreview) {
      el.pubsPreview.addEventListener('click', (event) => {
        const expandBtn = event.target.closest('[data-expand-list]');
        if (!expandBtn) return;
        event.preventDefault();
        expandCollapsedList(expandBtn);
      });
    }
    if (extra.produktinfoButton) {
      extra.produktinfoButton.href = PRODUKTINFO_FACHINFO_URL;
      extra.produktinfoButton.addEventListener('click', onSocialPreviewClick);
    }
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (el.pubsPreview && !el.pubsPreview.hidden) {
        closePubsPreview();
        return;
      }
      if (el.socialPreview && !el.socialPreview.hidden) {
        closeSocialPreview();
        return;
      }
      if (el.doctorDetail && !el.doctorDetail.hidden) {
        closeDoctorDetail();
      }
    });
    return api;
  }

  function syncOpenRelatedIfOnPage(pageEvoids) {
    if (!moduleState.openEvoid || !el.doctorDetailFields) return;
    const open = text(moduleState.openEvoid);
    if (Array.isArray(pageEvoids) && !pageEvoids.includes(open)) return;
    syncPubsLinkInOpenDetail(moduleState.openEvoid);
    const block = renderRelatedBlock(moduleState.openEvoid);
    const existing = el.doctorDetailFields.querySelector('.detail-related-block');
    if (!block) {
      if (existing) existing.remove();
      return;
    }
    if (existing) existing.outerHTML = block;
    else el.doctorDetailFields.insertAdjacentHTML('beforeend', block);
  }

  const api = {
    init,
    bindChrome,
    open: (...args) => openDoctorDetail(...args),
    close: () => closeDoctorDetail(),
    ensureRelatedForEvoids: (...args) => ensureRelatedForEvoids(...args),
    ensureFffPresenceForDoctors: (...args) => ensureFffPresenceForDoctors(...args),
    syncPubsLinkInOpenDetail: (...args) => syncPubsLinkInOpenDetail(...args),
    syncOpenRelatedIfOnPage,
    renderRelatedBlock: (...args) => renderRelatedBlock(...args),
    doctorHasPresence: (...args) => doctorHasPresence(...args),
    doctorHasFwfFunding: (...args) => doctorHasFwfFunding(...args),
    hindexNumber: (...args) => hindexNumber(...args),
    renderHindexStar: (...args) => renderHindexStar(...args),
    socialIconFromUrl: (...args) => socialIconFromUrl(...args),
    getOpenEvoid: () => moduleState.openEvoid,
    PRODUKTINFO_FACHINFO_URL,
  };

  global.NeoTargetDoctorDetail = api;
})(typeof window !== 'undefined' ? window : globalThis);
