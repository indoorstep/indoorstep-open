// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2027 INDOTEC LIMITED (https://indoorstep.org)

export type PrecisionTier = "3m" | "10m" | "100m";
export type AnchorType = "metro" | "city" | "grid" | "custom" | "place";
export type LangCode = "en" | "es" | "fr" | "de" | "pt" | "it" | "ja" | "ko" | "zh" | "zh-TW" | "ar" | "tr" | "hi";
export type UnitSystem = "metric" | "imperial";

export interface Anchor {
  id: string;
  alias: string | null;
  tileId: string;
  tileIdx: number;
  name: string;
  country: string;
  lat: number;
  lon: number;
  landmark: string;
  type: AnchorType;
  aliasedFrom?: string;
}

export interface BoundingBox {
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
}

export interface IndoorStepParts {
  anchorId: string;
  ns: "N" | "S";
  n10: number;
  ew: "E" | "W";
  e10: number;
  keypad: number;
  check: string;
}

export interface EncodeOptions {
  floor?: string;
  spot?: string;
  checkedFloor?: boolean;
  forceGrid?: boolean;
  anchorId?: string;
  lang?: LangCode;
  units?: UnitSystem;
}

export interface EncodeResult {
  code: string;
  coreCode: string;
  tail: string;
  urlCode: string;
  checkedFloorCode: string;
  compact: string;
  display: string;
  gridCode: string;
  local: string;
  building10m: string;
  privacy100m: string;
  floor: string;
  spot: string;
  floorCheck: string;
  floorChecked: boolean;
  floorUncheckedWarning: boolean;
  isCanonical: boolean;
  anchor: Anchor;
  parts: IndoorStepParts;
  offsets: { dN: number; dE: number; dist: number };
  cell: BoundingBox;
  block10m: BoundingBox;
  center: { lat: number; lon: number };
  summary: string;
  spoken: string;
  natoSpoken: string;
}

export interface VerticalInfo {
  raw: string;
  kind: "floor" | "height" | "altitude";
  direction: "U" | "D" | "A";
  value: number;
  signedValue: number;
  label: string;
}

export interface Navigate3DResult {
  from: DecodeResult;
  to: DecodeResult;
  arrived: boolean;
  horizontalMeters: number;
  bearing: number;
  compassDirection: string;
  compassName: string;
  cardinal: string;
  cardinalName: string;
  deltaN: number;
  deltaE: number;
  stepsEstimate: number;
  verticalAction: "same" | "up" | "down" | "info";
  verticalDelta: number;
  verticalUnit: "floors" | "meters" | "2d";
  verticalHeadline: string;
  verticalDetail: string;
  horizontalHeadline: string;
  horizontalDetail: string;
  targetSign: string;
  fromSign: string;
  spokenSummary: string;
}

export interface DecodeResult {
  code: string;
  coreCode: string;
  tail: string;
  urlCode: string;
  canonicalCode: string;
  isCanonical: boolean;
  precision: PrecisionTier;
  lat: number;
  lon: number;
  floor: string;
  spot: string;
  via: string;
  floorInfo: VerticalInfo | null;
  floorCheck: string;
  floorChecked: boolean;
  floorUncheckedWarning: boolean;
  anchor: Anchor;
  parts: IndoorStepParts;
  offsets: { dN: number; dE: number; dist: number };
  cell: BoundingBox;
  block10m: BoundingBox;
  summary: string;
}

export interface CorrectionSuggestion {
  code: string;
  legCode?: string;
  display: string;
  kind: "adjacent-swap" | "digit-typo" | "hemisphere-typo" | "anchor-typo" | "check-char" | "extra-char" | "missing-char" | "floor-typo" | "floor-check" | "spot-typo" | "spot-format" | "spot-to-note" | "zero-pad" | "anchor-disambiguation";
  pos: number;
  explanation: string;
  lat: number;
  lon: number;
  distanceM: number | null;
  anchor: Pick<Anchor, "id" | "name" | "country" | "type">;
}

export interface ValidationResult {
  valid: boolean;
  reason?: string;
  anchor?: Anchor;
  core14?: string;
  expectedCheck?: string;
  givenCheck?: string;
  precision?: PrecisionTier;
  canonicalAnchorId?: string;
  floorChecked?: boolean;
  confusableHealed?: boolean;
  invalidSpot?: boolean;
  swappedFloorSpot?: boolean;
  healedSpot?: boolean;
  isHub?: boolean;
  hub?: HubDirectoryResult;
  possibleDroppedCheckColon?: boolean;
  checkedHint?: string;
  suggestions?: Array<{ anchor: Anchor; dist: number }>;
  corrections?: CorrectionSuggestion[];
}

export interface CanonicalizeResult {
  input: string;
  code: string;
  canonicalCode: string;
  isCanonical: boolean;
  lat: number;
  lon: number;
  anchor: Anchor;
}

export interface DistanceResult {
  meters: number;
  bearing: number;
  compassDirection: string;
  sameAnchor: boolean;
  deltaN: number | null;
  deltaE: number | null;
  from: DecodeResult;
  to: DecodeResult;
}

export interface AllFormatsResult {
  indoorstep: EncodeResult;
  decimal: string;
  dms: string;
  plusCode: string;
  geohash: string;
  utm: string;
  mgrs: string;
  maidenhead: string;
  digipin: string;
  geoUri: string;
  googleMapsUrl: string;
  appleMapsUrl: string;
  osmUrl: string;
}

export interface ParseAnyOptions {
  referenceAnchorId?: string;
  refLat?: number;
  refLon?: number;
  lang?: LangCode;
  units?: UnitSystem;
  hint?: string;
}

export interface ParseAnyResult {
  ok: boolean;
  detected?: string;
  error?: string;
  lat?: number;
  lon?: number;
  floor?: string;
  spot?: string;
  via?: string;
  note?: string;
  autoPadded?: boolean;
  isRoute?: boolean;
  route?: FingerpostRouteParseResult;
  floorChecked?: boolean;
  swappedFloorSpot?: boolean;
  healedSpot?: boolean;
  isHub?: boolean;
  hub?: HubDirectoryResult;
  possibleDroppedCheckColon?: boolean;
  checkedHint?: string;
  isCanonical?: boolean;
  canonicalCode?: string;
  precision?: PrecisionTier;
  anchorId?: string;
  disambiguations?: Anchor[];
  suggestions?: Array<{ anchor: Anchor; dist: number }>;
  corrections?: CorrectionSuggestion[];
  validation?: ValidationResult;
  formats?: AllFormatsResult;
}

export interface CityPack {
  v?: number;
  m?: string;
  d?: string;
  t?: string;
  n?: string;
}

export interface SearchPack {
  v?: number;
  p: string;
  n?: string;
}

export interface NearestPlaceResult {
  name: string;
  admin1: string;
  country: string;
  lat: number;
  lon: number;
  distanceM: number;
  bearing: number;
  compassDirection: string;
  source: "metro" | "city" | "village";
  summary: string;
}

export const VERSION: string;
export const B32: string;
export const CITY_SAFE: string;
export const METROS: Anchor[];
export const NATIVE_CITY_ALIASES: Record<string, string>;
export const TOTAL_GRID_TILES: number;
export const KEYPAD_LABELS: Record<number, string>;
export const LANG_DIRS: Record<string, Record<string, unknown>>;
export const NATO_ALPHABET: Record<string, string>;

export function normalizeLang(raw?: string): string;
export function formatFloorLabel(info: VerticalInfo | null, lang?: string): string;
export function findMatchingAnchorsForLocal(localCode: string, refLat?: number, refLon?: number): Array<{ anchor: Anchor; dist: number }>;
export function toNato(code: string, options?: { speech?: boolean }): string;
export function toSpoken(code: string): string;
export function normalizeVertical(v: string): string;
export function normalizeSpot(s: string): string;
export function parseVerticalInfo(v: string): VerticalInfo | null;
export function navigate3D(fromCode: string | DecodeResult, toCode: string | DecodeResult, options?: { refAnchorId?: string; units?: UnitSystem; lang?: string }): Navigate3DResult;

export function loadCityPack(pack: CityPack): number;
export function loadSearchPack(pack: SearchPack): number;
export function getCityCount(): number;
export function getSearchPlaceCount(): number;
export function nearestPlace(lat: number, lon: number, maxDistKm?: number): NearestPlaceResult | null;
export function searchCities(query: string, limit?: number): Anchor[];
export function registerAnchor(aliasCode: string, lat: number, lon: number, name?: string): Anchor;
export function getAnchor(id: string): Anchor | null;
export function anchorForLatLon(lat: number, lon: number, forceGrid?: boolean): Anchor;
export function tileIdxForLatLon(lat: number, lon: number): number;
export function mPerDegLat(latDeg: number): number;
export function mPerDegLon(latDeg: number): number;
export function wrapDeltaLon(dLon: number): number;
export function calcCheckChar(core14: string): string | null;
export const FORMAT_VERSION: number;
export function detectFormatVersion(input: string): { version: number; rest: string } | null;
export function formatVerticalSuffix(floor?: string, spot?: string, floorCheck?: string, useCheckedFloor?: boolean): string;
export function splitVerticalTail(rawUpper: string): { main: string; floor: string; spot: string; floorCheck: string; validTail: boolean; invalidSpot?: boolean; rawSpot?: string; swappedFloorSpot?: boolean; healedSpot?: boolean };
export function calcFloorCheckChar(core14: string, floor: string, spot?: string): string | null;
export function extractIndoorStepFromUrl(input: string): string | null;
export const MAX_NOTE_LEN: number;
export function validateNote(raw?: string | null): { ok: boolean; text: string; reason: string };
export function sanitizeNote(raw?: string | null): string;
export function extractNoteFromUrl(input: string): string;
export function extractFromNoteFromUrl(input: string): string;
export interface FacingInfo { code: string; plaqueFacingDeg: number; viewerHeadingDeg: number; }
export function normalizeFacing(raw?: string | number | null): FacingInfo | null;
export function extractFacingFromUrl(input: string): FacingInfo | null;
export function extractFixedPlaqueFromUrl(input: string): boolean;
export function extractMovableFromUrl(input: string): boolean;
export function buildShareUrl(codeOrEnc: string | EncodeResult, options?: { note?: string; facing?: string | number; plaque?: boolean; fullDomain?: boolean }): string;
export interface FingerpostRouteBuildResult {
  ok: boolean;
  routeKind: "chain";
  originMode: "gps" | "step1";
  movable: boolean;
  plaque?: boolean;
  routeCode: string;
  routePath: string;
  routeLines: string[];
  shareUrl: string;
  fullShareUrl: string;
  qrPayload: string;
  compactTo: boolean;
  allSameAnchor: boolean;
  hasVia: boolean;
  note: string;
  from: DecodeResult;
  via: DecodeResult | null;
  vias: DecodeResult[];
  waypoints: DecodeResult[];
  to: DecodeResult;
  stops: DecodeResult[];
}
export interface FingerpostRouteParseResult {
  ok: boolean;
  isRoute: boolean;
  routeKind?: "chain";
  originMode?: "gps" | "step1";
  movable?: boolean;
  plaque?: boolean;
  unsupportedVersion?: number;
  failedLeg?: "from" | "via" | "to";
  ambiguousAnchor?: boolean;
  error?: string;
  validation?: ValidationResult;
  corrections?: CorrectionSuggestion[];
  allSameAnchor?: boolean;
  from?: DecodeResult;
  via?: DecodeResult | null;
  vias?: DecodeResult[];
  waypoints?: DecodeResult[];
  to?: DecodeResult;
  stops?: DecodeResult[];
  note?: string;
  nav?: Navigate3DResult;
  legs?: Navigate3DResult[];
  totalMeters?: number;
  totalSteps?: number;
  spokenSummary?: string;
  routeCode?: string;
  routePath?: string;
  routeLines?: string[];
  shareUrl?: string;
  fullShareUrl?: string;
  qrPayload?: string;
}
export function buildRouteUrl(fromCode: string | EncodeResult | DecodeResult | Array<string | EncodeResult | DecodeResult>, toCode?: string | EncodeResult | DecodeResult | { via?: string | EncodeResult | DecodeResult | Array<string | EncodeResult | DecodeResult>; vias?: Array<string | EncodeResult | DecodeResult>; note?: string; facing?: string | number; plaque?: boolean; movable?: boolean; compact?: boolean; refAnchorId?: string; refLat?: number; refLon?: number } | null, options?: { via?: string | EncodeResult | DecodeResult | Array<string | EncodeResult | DecodeResult>; vias?: Array<string | EncodeResult | DecodeResult>; note?: string; facing?: string | number; plaque?: boolean; movable?: boolean; compact?: boolean; refAnchorId?: string; refLat?: number; refLon?: number }): FingerpostRouteBuildResult;
export function parseRoute(input: string, options?: ParseAnyOptions): FingerpostRouteParseResult;
export function isRouteInput(input: string): boolean;
export interface HubDirectoryResult {
  ok: boolean;
  isHub: boolean;
  error?: string;
  here?: DecodeResult;
  targets?: Array<DecodeResult & { nav?: Navigate3DResult }>;
  allSameAnchor?: boolean;
  facing?: FacingInfo | null;
  note?: string;
  count?: number;
  shareUrl?: string;
  qrPayload?: string;
  corrections?: CorrectionSuggestion[];
}
export function buildHubUrl(hereCode: string, targetCodes: string[], options?: { facing?: string | number; plaque?: boolean; note?: string; fullDomain?: boolean }): HubDirectoryResult;
export function parseHub(input: string, options?: ParseAnyOptions): HubDirectoryResult;
export function isHubInput(input: string): boolean;
export function classifyRouteOrigin(route: FingerpostRouteParseResult, options?: { userLat?: number; userLon?: number; gpsAccuracyM?: number; fromQrScan?: boolean; maxLocalMeters?: number }): { originMode: "gps" | "step1"; reason: string; stampStep1Visited: boolean; isMovableParcel: boolean; distanceToStep1M: number | null };
export function optimizeMultiDropOrder<T extends string | { code: string; urlCode?: string }>(startInput: T | null, dropInputs: T[], options?: { refAnchorId?: string; floorPenaltyM?: number; floorPenaltyPerLevelM?: number }): { ok: boolean; error?: string; start?: DecodeResult | null; stops?: T[]; decodedStops?: DecodeResult[]; orderedCodes?: string[]; beforeMeters?: number; totalMeters?: number; savedMeters?: number; floorChanges?: number };
export function normalizeMultilineInput(input: string): string;
export interface RelativeTurnResult { turnDeg: number; action: string; arrow: string; headline: string; }
export function computeRelativeTurn(viewerHeadingDeg: number, targetBearingDeg: number): RelativeTurnResult;
export function evaluateWalkStep(prevScan: string | { code: string; facing?: string | FacingInfo } | null, currScan: string | { code: string; facing?: string | FacingInfo }, target: string | { code: string }, options?: { units?: UnitSystem }): { status: string; stepMeters?: number; deltaMeters: number; progressLabel: string; walkHeadingDeg: number | null; relativeTurn: RelativeTurnResult | null; turnSource: string; nav: Navigate3DResult };
export function reverseBreadcrumbRoute(trail: Array<string | { code: string }>, options?: { note?: string; units?: UnitSystem }): FingerpostRouteParseResult & { isBreadcrumbReturn?: boolean; breadcrumbCount?: number };
export interface VenueGraphNode { id: string; code: string; label?: string; kind?: string; facing?: string; }
export interface VenueGraphEdge { id?: string; from: string; to: string; type?: "corridor" | "lift" | "stairs" | "escalator" | "ramp"; meters?: number; blocked?: boolean; oneWay?: boolean; label?: string; }
export interface VenueGraph { name?: string; nodes: VenueGraphNode[]; edges: VenueGraphEdge[]; }
export interface RoutingConfig {
  readonly outdoorDetourEquivM: number;
  readonly vertBoardLiftM: number;
  readonly vertBoardStairsM: number;
  readonly vertBoardEscalatorM: number;
  readonly vertBoardGenericM: number;
  readonly vertModeSwitchM: number;
  readonly perFloorLiftM: number;
  readonly perFloorStairsM: number;
  readonly perFloorEscalatorM: number;
  readonly wrongDirVertM: number;
  readonly turnCostMinDeg: number;
  readonly turnCostAt90DegM: number;
  readonly altMinWalkM: number;
  readonly altEdgePenaltyMult: number;
  readonly altEdgePenaltyEscMult: number;
  readonly altMinDivergenceRatio: number;
  readonly altMinDivergenceFloorM: number;
  readonly altMinDivergenceCeilM: number;
  readonly altMaxSharedRatio: number;
  readonly altMaxDetourRatio: number;
  readonly altMaxDetourAbsM: number;
  readonly altMaxVertDetourRatio: number;
  readonly altMaxVertDetourAbsM: number;
  readonly doorwayHealTriggerM: number;
  readonly doorwayCoLocatedM: number;
  readonly doorwayPerimeterMaxM: number;
  readonly osrmMaxBridgeRatio: number;
  readonly osrmMinWalkToBridgeRatio: number;
  readonly osrmSidewaysScopeM: number;
}
export const ROUTING_CONFIG: RoutingConfig;
export interface VenueMazeStep {
  index: number;
  fromId: string;
  toId: string;
  fromCode: string;
  toCode: string;
  fromLabel: string;
  toLabel: string;
  fromFloor: string;
  toFloor: string;
  edgeType: string;
  meters: number;
  bearing: number;
  icon: string;
  instruction: string;
}
export function solveVenueMaze(graph: VenueGraph, fromCode: string, toCode: string, options?: { stepFree?: boolean; avoidNodes?: string[]; avoidEdges?: string[]; units?: UnitSystem }): { ok: boolean; venueName?: string; stepFree?: boolean; nodeIds?: string[]; nodes?: Array<VenueGraphNode & { floor: string; lat: number; lon: number }>; steps?: VenueMazeStep[]; totalMeters?: number; totalSteps?: number; spokenSummary?: string; startSnapMeters?: number; endSnapMeters?: number; error?: string };
export function suggestCorrections(brokenCode: string, refLat?: number, refLon?: number, limit?: number, refAnchorId?: string): CorrectionSuggestion[];
export function canonicalize(input: string, referenceAnchorId?: string): CanonicalizeResult;
export function encode(lat: number, lon: number, options?: EncodeOptions): EncodeResult;
export function decode(input: string, referenceAnchorId?: string, refLat?: number, refLon?: number): DecodeResult;
export function validate(input: string, referenceAnchorId?: string, refLat?: number, refLon?: number): ValidationResult;
export function describe(dec: DecodeResult, options?: { lang?: LangCode; units?: UnitSystem }): string;
export function distanceBetween(codeA: string, codeB: string): DistanceResult;
export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number;
export function batchEncodeCSV(csvText: string): Array<{ label: string; lat: number; lon: number; floor: string; code: string; privacy100m: string; anchor: string; summary: string }>;
export function allFormats(lat: number, lon: number, options?: EncodeOptions): AllFormatsResult;
export function parseAny(input: string, options?: ParseAnyOptions): ParseAnyResult;

export const converters: {
  toDMS(lat: number, lon: number): string;
  fromDMS(str: string): { lat: number; lon: number } | null;
  toPlusCode(lat: number, lon: number, codeLength?: number): string;
  fromPlusCode(code: string): { lat: number; lon: number } | null;
  toGeohash(lat: number, lon: number, precision?: number): string;
  fromGeohash(hash: string): { lat: number; lon: number } | null;
  toUTM(lat: number, lon: number): { zone: number; band: string; easting: number; northing: number; text: string } | null;
  fromUTM(str: string): { lat: number; lon: number } | null;
  toMGRS(lat: number, lon: number): string | null;
  fromMGRS(str: string): { lat: number; lon: number } | null;
  toMaidenhead(lat: number, lon: number): string;
  fromMaidenhead(str: string): { lat: number; lon: number } | null;
  toDigipin(lat: number, lon: number): string | null;
  fromDigipin(str: string): { lat: number; lon: number } | null;
  fromMapUrl(str: string): { lat: number; lon: number; source: string } | null;
};

export interface AccessibilityMeta {
  stepFree?: boolean | "unknown";
  kind?: "passenger_lift" | "ramp" | "platform_lift" | "level_door" | "escalator" | "stairs" | string;
  publicAccess?: boolean;
  autoDoor?: boolean;
  maxSlopePct?: number;
  minWidthCm?: number;
  status?: "operational" | "out_of_service" | "restricted" | string;
}

export interface AccessibilityClassification {
  state: "verified_step_free" | "inferred_step_free" | "unknown" | "blocked";
  reason: string;
  kind: string;
  autoDoor?: boolean;
  maxSlopePct?: number;
  penalty: number;
  trustPenalty: number;
  badge: string;
}

export declare function extractAccessibleFromUrl(input: string): boolean;
export declare function classifyAccessibility(
  item: Record<string, unknown> | string,
  options?: { maxSlopePct?: number; minWidthCm?: number; isOfficial?: boolean; isGraphEdge?: boolean }
): AccessibilityClassification;

export interface DirectorySpotInput {
  id?: string;
  code: string;
  label?: string;
  building?: string;
  category?: string;
  status?: "official" | "unreviewed" | string;
  accessibility?: AccessibilityMeta;
}

export interface OptimalAreaRouteOptions {
  venueGraph?: VenueGraph;
  venueGraphs?: VenueGraph[];
  stepFree?: boolean;
  includeUnreviewedConnectors?: boolean;
  units?: UnitSystem;
  avoidNodes?: string[];
  avoidCodes?: string[];
  avoidEdges?: string[];
  maxGraphSnapM?: number;
  outdoorEntranceThresholdM?: number;
  skipAlternatives?: boolean;
}

export interface OptimalAreaRouteStop {
  code: string;
  label: string;
  floor: string;
  lat: number;
  lon: number;
  category: string;
  role: "origin" | "entrance" | "connector" | "waypoint" | "target";
}

export interface OptimalAreaRouteResult {
  ok: boolean;
  error?: string;
  tier?: 1 | 2 | 3;
  tierName?: "venue-graph" | "smart-connector" | "direct-3d" | "arrived";
  methodLabel?: string;
  stepFree?: boolean;
  totalMeters?: number;
  totalSteps?: number;
  stops?: OptimalAreaRouteStop[];
  steps?: VenueMazeStep[];
  viaConnectors?: string[];
  directNav?: Navigate3DResult;
  routeCode?: string;
  shareUrl?: string;
  summary?: string;
  warning?: string;
  venueName?: string;
  startSnapMeters?: number;
  endSnapMeters?: number;
}

export declare function computeOptimalAreaRoute(
  fromInput: string | { code?: string; lat?: number; lon?: number; floor?: string; spot?: string; label?: string; building?: string },
  targetInput: string | { code?: string; lat?: number; lon?: number; floor?: string; spot?: string; label?: string; building?: string },
  directorySpots?: DirectorySpotInput[],
  options?: OptimalAreaRouteOptions
): OptimalAreaRouteResult;

declare const IndoorStep: {
  VERSION: typeof VERSION;
  B32: typeof B32;
  CITY_SAFE: typeof CITY_SAFE;
  METROS: typeof METROS;
  NATIVE_CITY_ALIASES: typeof NATIVE_CITY_ALIASES;
  TOTAL_GRID_TILES: typeof TOTAL_GRID_TILES;
  KEYPAD_LABELS: typeof KEYPAD_LABELS;
  LANG_DIRS: typeof LANG_DIRS;
  normalizeLang: typeof normalizeLang;
  formatFloorLabel: typeof formatFloorLabel;
  NATO_ALPHABET: typeof NATO_ALPHABET;
  toNato: typeof toNato;
  toSpoken: typeof toSpoken;
  normalizeVertical: typeof normalizeVertical;
  normalizeSpot: typeof normalizeSpot;
  parseVerticalInfo: typeof parseVerticalInfo;
  navigate3D: typeof navigate3D;
  loadCityPack: typeof loadCityPack;
  loadSearchPack: typeof loadSearchPack;
  getCityCount: typeof getCityCount;
  getSearchPlaceCount: typeof getSearchPlaceCount;
  nearestPlace: typeof nearestPlace;
  searchCities: typeof searchCities;
  registerAnchor: typeof registerAnchor;
  getAnchor: typeof getAnchor;
  anchorForLatLon: typeof anchorForLatLon;
  tileIdxForLatLon: typeof tileIdxForLatLon;
  mPerDegLat: typeof mPerDegLat;
  mPerDegLon: typeof mPerDegLon;
  wrapDeltaLon: typeof wrapDeltaLon;
  calcCheckChar: typeof calcCheckChar;
  calcFloorCheckChar: typeof calcFloorCheckChar;
  FORMAT_VERSION: typeof FORMAT_VERSION;
  detectFormatVersion: typeof detectFormatVersion;
  formatVerticalSuffix: typeof formatVerticalSuffix;
  splitVerticalTail: typeof splitVerticalTail;
  extractIndoorStepFromUrl: typeof extractIndoorStepFromUrl;
  MAX_NOTE_LEN: typeof MAX_NOTE_LEN;
  validateNote: typeof validateNote;
  sanitizeNote: typeof sanitizeNote;
  extractNoteFromUrl: typeof extractNoteFromUrl;
  extractFromNoteFromUrl: typeof extractFromNoteFromUrl;
  normalizeFacing: typeof normalizeFacing;
  extractFacingFromUrl: typeof extractFacingFromUrl;
  extractFixedPlaqueFromUrl: typeof extractFixedPlaqueFromUrl;
  extractAccessibleFromUrl: typeof extractAccessibleFromUrl;
  extractMovableFromUrl: typeof extractMovableFromUrl;
  buildShareUrl: typeof buildShareUrl;
  buildRouteUrl: typeof buildRouteUrl;
  parseRoute: typeof parseRoute;
  isRouteInput: typeof isRouteInput;
  buildHubUrl: typeof buildHubUrl;
  parseHub: typeof parseHub;
  isHubInput: typeof isHubInput;
  classifyRouteOrigin: typeof classifyRouteOrigin;
  optimizeMultiDropOrder: typeof optimizeMultiDropOrder;
  normalizeMultilineInput: typeof normalizeMultilineInput;
  computeRelativeTurn: typeof computeRelativeTurn;
  evaluateWalkStep: typeof evaluateWalkStep;
  reverseBreadcrumbRoute: typeof reverseBreadcrumbRoute;
  classifyAccessibility: typeof classifyAccessibility;
  ROUTING_CONFIG: typeof ROUTING_CONFIG;
  solveVenueMaze: typeof solveVenueMaze;
  computeOptimalAreaRoute: typeof computeOptimalAreaRoute;
  suggestCorrections: typeof suggestCorrections;
  canonicalize: typeof canonicalize;
  encode: typeof encode;
  decode: typeof decode;
  validate: typeof validate;
  describe: typeof describe;
  findMatchingAnchorsForLocal: typeof findMatchingAnchorsForLocal;
  distanceBetween: typeof distanceBetween;
  haversineMeters: typeof haversineMeters;
  batchEncodeCSV: typeof batchEncodeCSV;
  allFormats: typeof allFormats;
  parseAny: typeof parseAny;
  converters: typeof converters;
};
export default IndoorStep;
