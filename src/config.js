'use strict';

require('dotenv').config();

function positiveInt(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Fixed Zusatzfach / additionalspecialization used for Poractant alfa (default). */
const FOCUS_ADDITIONAL_SPECIALIZATION =
  'Neonatologie und Pädiatrische Intensivmedizin';

/**
 * Tacrolimus corpus: Zusatzfach „Gastroenterologie und Hepatologie“ OR Nephrologie.
 * Use the exact ÖÄK Zusatzfach string (bare „Hepatologie“ returns 0 upstream).
 */
const TACROLIMUS_ADDITIONAL_SPECIALIZATIONS = [
  'Gastroenterologie und Hepatologie',
  'Nephrologie',
];

/**
 * Tacrolimus corpus: Hauptfach „Allgemeinchirurgie und Viszeralchirurgie“.
 * Bare „Viszeralchirurgie“ returns 0 upstream; Thoraxchirurgie dropped (~2000 HCP target).
 * Country+specialization alone 400s — pair with city seeds in datamatcher.
 */
const TACROLIMUS_SPECIALIZATION_SEEDS = [
  'Allgemeinchirurgie und Viszeralchirurgie',
];

/**
 * Explicit Tacrolimus EvoIDs always pulled by ID (then specialty-matched).
 * Used for newly inserted HCPs that specialty/city seeds may miss until indexed.
 * Gerald Brandacher (Innsbruck VTT) — evoid 2549336.
 */
const TACROLIMUS_EVOID_SEEDS = ['2549336'];

/** Austrian cities used to unlock Tacrolimus Hauptfach pulls upstream. */
const TACROLIMUS_CITY_SEEDS = [
  'Wien',
  'Graz',
  'Linz',
  'Salzburg',
  'Innsbruck',
  'Klagenfurt',
  'Villach',
  'Wels',
  'St. Pölten',
  'Dornbirn',
  'Wiener Neustadt',
  'Steyr',
  'Feldkirch',
  'Bregenz',
  'Leonding',
  'Klosterneuburg',
  'Baden',
  'Wolfsberg',
  'Leoben',
  'Krems',
  'Traun',
  'Amstetten',
  'Kapfenberg',
  'Hallein',
  'Kufstein',
  'Traiskirchen',
  'Schwechat',
  'Modling',
  'Mödling',
  'Lustenau',
  'Ansfelden',
  'Telfs',
  'Braunau',
  'Stockerau',
  'Tulln',
];

/** Dev-only fallback — never allowed when NODE_ENV=production. */
const DEFAULT_SESSION_SECRET = 'neotarget-dev-session-secret-change-me';

const config = {
  port: positiveInt(process.env.PORT, 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  apiUrl: (process.env.DATAMATCHER_API_URL || '').replace(/\/+$/, ''),
  apiKey: process.env.DATAMATCHER_API_KEY || '',
  cacheTtlMs: positiveInt(process.env.CACHE_TTL_MINUTES, 15) * 60 * 1000,
  apiTimeoutMs: positiveInt(process.env.API_TIMEOUT_MS, 30000),
  pageSize: 500,
  focusAdditionalSpecialization: FOCUS_ADDITIONAL_SPECIALIZATION,
  tacrolimusAdditionalSpecializations: TACROLIMUS_ADDITIONAL_SPECIALIZATIONS,
  tacrolimusSpecializationSeeds: TACROLIMUS_SPECIALIZATION_SEEDS,
  tacrolimusEvoidSeeds: TACROLIMUS_EVOID_SEEDS,
  tacrolimusCitySeeds: TACROLIMUS_CITY_SEEDS,
  country: process.env.SEARCH_COUNTRY || 'Austria',
  /** Simple shared password gate (never expose to the browser). */
  appPassword: process.env.APP_PASSWORD || '',
  sessionSecret: process.env.SESSION_SECRET || DEFAULT_SESSION_SECRET,
  /** When true and API is not configured, serve local fixture doctors for UI demos. */
  useMockData: String(process.env.USE_MOCK_DATA || '') === '1',
  /**
   * FWF Open API read token (Forschungsradar / Meilisearch).
   * Used server-side only for ORCID → funding lookups (FFF badge).
   */
  fwfOpenApiToken: process.env.FWF_OPEN_API_TOKEN || '',
};

function hasApiCredentials() {
  return Boolean(config.apiUrl && config.apiKey);
}

function assertProductionSecrets() {
  if (config.nodeEnv !== 'production') return;
  const secret = process.env.SESSION_SECRET || '';
  if (!secret || secret === DEFAULT_SESSION_SECRET) {
    console.error(
      'Fatal: SESSION_SECRET must be set to a non-default value when NODE_ENV=production.'
    );
    process.exit(1);
  }
  if (!config.appPassword) {
    console.error('Fatal: APP_PASSWORD must be set when NODE_ENV=production.');
    process.exit(1);
  }
}

assertProductionSecrets();

module.exports = {
  config,
  hasApiCredentials,
  FOCUS_ADDITIONAL_SPECIALIZATION,
  TACROLIMUS_ADDITIONAL_SPECIALIZATIONS,
  TACROLIMUS_SPECIALIZATION_SEEDS,
  TACROLIMUS_EVOID_SEEDS,
  TACROLIMUS_CITY_SEEDS,
  DEFAULT_SESSION_SECRET,
  assertProductionSecrets,
};
