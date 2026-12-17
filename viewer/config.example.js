// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
// Copy to web/config.local.js (gitignored) to override default OpenFreeMap tiles
// with your self-hosted Protomaps PMTiles style (Cloudflare R2), Overture Maps 3D buildings,
// or licensed satellite imagery.
window.INDOORSTEP_CONFIG = {
  pmtilesStyleUrl: "",
  // Optional Overture Maps 3D buildings PMTiles URL (defaults to live global Overture STAC if blank):
  // Generate a self-hosted regional pack with: ./scripts/build-overture-buildings.sh <minLon,minLat,maxLon,maxLat> overture-buildings.pmtiles
  overtureBuildingsUrl: "",
  overtureBuildingsSourceLayer: "building",
  // Optional UK Ordnance Survey OpenMap - Local (or Open Zoomstack) buildings PMTiles URL (Great Britain bbox only):
  // Fills 100% of UK residential houses (even under tree canopy). Free OGL v3.0.
  // Generate with: ./scripts/build-uk-os-buildings.sh opmplc_gb.gpkg uk-os-buildings.pmtiles
  ukOsBuildingsUrl: "",
  ukOsBuildingsSourceLayer: "building",
  satelliteTileUrl: "",
  satelliteAttribution: "Powered by Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community"
};
