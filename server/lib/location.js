export async function getLocationInsights(location) {
  const mapsSearchUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    location,
  )}`;

  try {
    const response = await fetch(
      `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(
        location,
      )}`,
      {
        headers: {
          "User-Agent": "AI-Real-Estate-War-Room/1.0",
        },
      },
    );

    if (!response.ok) {
      throw new Error(`Location lookup failed with ${response.status}`);
    }

    const [result] = await response.json();

    if (!result) {
      return {
        mapsSearchUrl,
        source: "fallback",
        headline: "Location signal unavailable",
        detail: "Using internal market assumptions because live geocoding returned no result.",
      };
    }

    return {
      mapsSearchUrl,
      source: "openstreetmap",
      headline: result.display_name,
      detail: `Latitude ${Number(result.lat).toFixed(3)}, longitude ${Number(result.lon).toFixed(
        3,
      )}.`,
    };
  } catch {
    return {
      mapsSearchUrl,
      source: "fallback",
      headline: "Map search ready",
      detail: "Live geocoding is optional; the investment model still works without it.",
    };
  }
}
