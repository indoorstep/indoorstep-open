/**
 * Express.js / Connect middleware that validates incoming IndoorStep codes,
 * returns HTTP 422 with offline GF(32) typo suggestions if invalid,
 * and attaches `req.indoorStep` with canonicalCode + WGS84 lat/lon!
 *
 * Usage:
 *   const express = require("express");
 *   const { requireIndoorStep } = require("./express-middleware");
 *   app.post("/issues", requireIndoorStep("location"), (req, res) => {
 *     const { canonicalCode, lat, lon, floor } = req.indoorStep;
 *     // Store canonicalCode as unique place key -> 1 spot = 1 thread!
 *   });
 */
"use strict";
const CP = require("../packages/js/indoorstep.js");

function requireIndoorStep(field = "indoorstep") {
  return function indoorStepMiddleware(req, res, next) {
    const raw = (req.body && req.body[field]) || (req.query && req.query[field]) || (req.params && req.params[field]);
    if (!raw) {
      return res.status(400).json({ error: `Missing required IndoorStep field '${field}'.` });
    }
    const refLat = req.body && req.body.refLat !== undefined ? Number(req.body.refLat) : undefined;
    const refLon = req.body && req.body.refLon !== undefined ? Number(req.body.refLon) : undefined;
    const refAnchor = req.body && req.body.refAnchor ? String(req.body.refAnchor) : undefined;

    const v = CP.validate(raw, refAnchor, refLat, refLon);
    if (!v.valid) {
      return res.status(422).json({
        error: v.reason,
        didYouMean: (v.corrections || []).map(c => ({
          code: c.code,
          explanation: c.explanation,
          city: c.anchor.name,
          distanceM: c.distanceM
        }))
      });
    }

    const dec = CP.decode(raw, refAnchor);
    req.indoorStep = {
      input: String(raw),
      code: dec.code,
      canonicalCode: dec.canonicalCode,
      isCanonical: dec.isCanonical,
      lat: dec.lat,
      lon: dec.lon,
      floor: dec.floor,
      spot: dec.spot,
      floorChecked: dec.floorChecked,
      precision: dec.precision,
      anchor: dec.anchor
    };
    return next();
  };
}

module.exports = { requireIndoorStep };
