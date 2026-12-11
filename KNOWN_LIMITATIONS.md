# Known Limitations

1. **Deterministic Classical Computer Vision (No Deep Learning Models)**
   - Browser object/motion detection (`ClassicalBrowserDetector`) relies on Sobel gradients and frame differencing, which requires camera motion or moving road objects to separate foreground targets from static backgrounds. When stationary, moving-object detection stays conservative.
   - Classical pothole and surface contrast scoring depends on lighting, road texture, and wet glare; heavy rain, night darkness without headlights, or dirty windshields degrade contrast accuracy.

2. **Monocular Camera Distance & Speed Uncertainty**
   - Single-lens height/pinhole scaling (`distanceMeters`) carries real-world calibration uncertainty (`±m`), especially on steep inclines, speed bumps, or uncalibrated mount angles. Displayed gaps and TTC values are strictly advisory.

3. **Classical 5×7 NCC ANPR Constraints**
   - Non-neural glyph template matching requires clear high-contrast front/rear plate crops without extreme tilt, motion blur, or mud/glare occlusion. Ambiguous or partial reads intentionally degrade to `Unreadable Plate` rather than guessing.

4. **Public OpenStreetMap, Nominatim, Overpass & OSRM Rate Limits**
   - Default public endpoints (`tile.openstreetmap.org`, Nominatim, Overpass, OSRM) enforce fair-use rate limits and are unsuitable for high-volume commercial fleet deployment without dedicated self-hosted or commercial OSM tile/routing infrastructure. Configure `VITE_OSM_TILE_URL`, `VITE_OSM_TILE_ATTRIBUTION`, and `OVERPASS_API_URLS` for dedicated providers.

5. **Device Location Accuracy**
   - Desktop browsers without hardware GPS receivers rely on IP/Wi-Fi geolocation, which can be coarse (`>150m`) or denied in headless/sandboxed contexts. Always validate precision badges or use the map-click / manual coordinate fallback when indoors.

6. **Advisory-Only Vehicle Status**
   - Tesla360 never transmits CAN frames or actuates steering, throttle, or brakes (`autoActuationAllowed: false`). Route alternates always require manual driver confirmation.
