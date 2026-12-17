-- IndoorStep PostgreSQL + PostGIS Integration Schema
-- Pattern used by civic & venue platforms (e.g. indoorstep.org) to guarantee:
--   1. One canonical 3.33 m physical spot = one database record (anti-spoofing!)
--   2. Fast spatial radius & geofence routing via PostGIS GiST index
--   3. Fast prefix queries by 5-char City Anchor or 100m Privacy Block

CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE places (
    id                  BIGSERIAL PRIMARY KEY,
    -- Always populate via IndoorStep.canonicalize(code).canonicalCode in app/API layer!
    canonical_code      VARCHAR(48) NOT NULL UNIQUE,
    anchor_id           CHAR(5) NOT NULL,                 -- e.g. 'GBLON', 'USNYC', 'FRPAR'
    privacy_100m        CHAR(18) NOT NULL,                -- e.g. 'GBLON-N39X-E84X-0P'
    floor_tag           VARCHAR(10) DEFAULT '',           -- e.g. 'U0', 'U3', 'D2.5', 'U38M', '2580M'
    spot_tag            VARCHAR(12) DEFAULT '',           -- e.g. 'C42', 'WARD4B', 'PARK'
    geom                GEOGRAPHY(POINT, 4326) NOT NULL,  -- Exact WGS84 cell center
    authority_id        BIGINT,                           -- Registered place authority (Stage 2)
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_indoorstep_format
        CHECK (canonical_code ~ '^[A-Z01][A-Z0-9]{4}-[NS][0-9]{3}-[EW][0-9]{3}-[0-9][0-9A-HJKMNP-TV-Z](/([UD]([0-9]{1,3}(\.5)?|[0-9]{1,4}M)|[0-9]{1,4}M)(/[A-Z0-9-]{1,12})?([·:][0-9A-HJKMNP-TV-Z])?)?$')
);

CREATE INDEX idx_places_anchor       ON places (anchor_id);
CREATE INDEX idx_places_privacy_100m ON places (privacy_100m);
CREATE INDEX idx_places_geom         ON places USING GIST (geom);

-- Example 1: Insert or deduplicate a physical place by canonical IndoorStep
INSERT INTO places (canonical_code, anchor_id, privacy_100m, floor_tag, spot_tag, geom)
VALUES (
    'GBLON-N398-E843-30-U3:C42',
    'GBLON',
    'GBLON-N39X-E84X-0P',
    'U3',
    'C42',
    ST_SetSRID(ST_MakePoint(-0.00612, 51.54321), 4326)::geography
)
ON CONFLICT (canonical_code) DO NOTHING;

-- Example 2: Find all open places within 500 meters of a scanned IndoorStep
SELECT canonical_code, floor_tag,
       ROUND(ST_Distance(geom, ST_SetSRID(ST_MakePoint(-0.00612, 51.54321), 4326)::geography)::numeric, 1) AS dist_m
FROM places
WHERE ST_DWithin(geom, ST_SetSRID(ST_MakePoint(-0.00612, 51.54321), 4326)::geography, 500)
ORDER BY dist_m ASC;
