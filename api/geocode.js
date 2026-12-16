export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { type } = req.query || {};
  const timeoutFetch = async (url) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      return await fetch(url, {
        signal: controller.signal,
        headers: {
          "Accept": "application/json",
          "User-Agent": "PixelPass/1.0 (location address lookup)",
          "Referer": "https://pixelpass-continuous.vercel.app/"
        }
      });
    } finally {
      clearTimeout(timer);
    }
  };

  const readableNominatimAddress = (a) => {
    const street = a.house_number && (a.road || a.pedestrian) ? a.house_number + " " + (a.road || a.pedestrian) : (a.road || a.pedestrian || a.footway || a.path || a.building);
    const locality = a.neighbourhood || a.suburb || a.quarter || a.city_district || a.borough || a.residential || a.hamlet || a.village;
    const town = a.city || a.town || a.municipality || a.county;
    const parts = [
      street,
      locality,
      town,
      a.state_district,
      a.state,
      a.postcode,
      a.country
    ].filter((v, i, arr) => v && arr.indexOf(v) === i);
    return parts.length && a.country ? parts.join(", ") : "";
  };

  try {
    if (type === "reverse") {
      const googleKey = process.env.GOOGLE_MAPS_API_KEY;
      if (googleKey) {
        try {
          const googleUrl = new URL("https://maps.googleapis.com/maps/api/geocode/json");
          googleUrl.search = new URLSearchParams({ latlng: lat + "," + lon, key: googleKey, language: "en", region: "ng" }).toString();
          const googleResponse = await timeoutFetch(googleUrl);
          if (googleResponse.ok) {
            const googleData = await googleResponse.json();
            const match = googleData.results?.find(item => item.formatted_address);
            if (googleData.status === "OK" && match) return res.status(200).json({ address: match.formatted_address, lat, lon, source: "google" });
          }
        } catch (_) {}
      }
      const lat = Number(req.query.lat), lon = Number(req.query.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
        return res.status(400).json({ error: "Valid GPS coordinates are required." });
      }

      try {
        const url = new URL("https://nominatim.openstreetmap.org/reverse");
        url.search = new URLSearchParams({ format: "jsonv2", lat: String(lat), lon: String(lon), zoom: "18", addressdetails: "1", "accept-language": "en" }).toString();
        const response = await timeoutFetch(url);
        if (response.ok) {
          const data = await response.json();
          const address = readableNominatimAddress(data.address || {});
          if (address) return res.status(200).json({ address, lat, lon, source: "openstreetmap" });
        }
      } catch (_) {}

      try {
        const url = new URL("https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/reverseGeocode");
        url.search = new URLSearchParams({ location: lon + "," + lat, forStorage: "false", f: "pjson" }).toString();
        const response = await timeoutFetch(url);
        if (response.ok) {
          const data = await response.json();
          const a = data.address || {};
          const address = a.Match_addr || a.LongLabel || [a.Address, a.Neighborhood, a.City, a.Subregion, a.Region, a.Postal, a.CountryCode].filter(Boolean).join(", ");
          if (address) return res.status(200).json({ address, lat: Number(data.location?.y ?? lat), lon: Number(data.location?.x ?? lon), source: "arcgis" });
        }
      } catch (_) {}

      return res.status(502).json({ error: "We received your GPS position, but the map providers could not return an address. Please try again or type your address." });
    }

    if (type === "search") {
      const q = String(req.query.q || "").trim();
      if (!q || q.length > 300) return res.status(400).json({ error: "Enter a valid place or address." });
      const query = /\bnigeria\b/i.test(q) ? q : q + ", Nigeria";

      try {
        const url = new URL("https://nominatim.openstreetmap.org/search");
        url.search = new URLSearchParams({ format: "jsonv2", q: query, addressdetails: "1", limit: "1", "accept-language": "en", countrycodes: "ng" }).toString();
        const response = await timeoutFetch(url);
        if (response.ok) {
          const data = await response.json();
          if (Array.isArray(data) && data[0]?.display_name) return res.status(200).json({ address: data[0].display_name, lat: Number(data[0].lat), lon: Number(data[0].lon), source: "openstreetmap" });
        }
      } catch (_) {}

      try {
        const url = new URL("https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates");
        url.search = new URLSearchParams({ SingleLine: query, outFields: "Addr_type,Match_addr,LongLabel,Address,Neighborhood,City,Subregion,Region,Postal,CountryCode", maxLocations: "1", f: "pjson" }).toString();
        const response = await timeoutFetch(url);
        if (response.ok) {
          const data = await response.json();
          if (data.candidates?.[0]?.address) return res.status(200).json({ address: data.candidates[0].address, lat: Number(data.candidates[0].location?.y), lon: Number(data.candidates[0].location?.x), source: "arcgis" });
        }
      } catch (_) {}

      return res.status(404).json({ error: "We couldn't find that place. Add a nearby area, town or city, and state." });
    }

    return res.status(400).json({ error: "Choose a valid location lookup type." });
  } catch (_) {
    return res.status(500).json({ error: "Location lookup failed. Please try again." });
  }
}
