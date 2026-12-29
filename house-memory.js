"use strict";

// A failed or old-shaped visit record must not keep anyone outside the house.
// Reading never rewrites storage: a room saves again at its existing visit point.
(function (root) {
  function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function readVisits(storage) {
    try {
      const source = storage === undefined ? root.localStorage : storage;
      const value = JSON.parse(source.getItem("house-room-visits") || "{}");
      return isRecord(value) ? value : {};
    } catch (_) {
      return {};
    }
  }

  // With its switch on silent, an iPhone mutes Web Audio but not media elements
  // (WebKit bug 237322). Every page loads this file, so here the whole house asks
  // to be heard, as a music player would be. Only Safari knows the property.
  if (root.navigator?.audioSession) root.navigator.audioSession.type = "playback";

  const api = { isRecord, readVisits };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.HouseMemory = api;
})(typeof globalThis === "object" ? globalThis : this);
