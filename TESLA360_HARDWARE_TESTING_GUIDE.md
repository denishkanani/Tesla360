# Tesla360 Real-World Hardware Testing Guide

This guide defines the verification procedure for testing physical automotive sensors, cameras, GNSS receivers, and external traffic providers outside the headless software environment.

---

## 1. Multi-Camera Hardware Verification (Linux / V4L2 / USB / CSI)
1. Attach physical USB/CSI cameras to the target host and list video nodes:
   ```bash
   ls -la /dev/video*
   v4l2-ctl --list-devices
   ```
2. Start the Python FastAPI perception service (`uvicorn main:app --host 127.0.0.1 --port 8000`).
3. Bind each canonical slot (`front_main`, `front_wide`, `front_tele`, `rear_main`, `left_pillar`, `right_pillar`, `left_repeater`, `right_repeater`, `cabin_interior`):
   ```bash
   curl -X POST http://127.0.0.1:8000/api/cameras/front_main/bind \
     -H "Content-Type: application/json" \
     -d '{"adapter_type":"opencv_hardware","device_index":0}'
   ```
4. Inspect queue backpressure, FPS, latency, and sync status via `GET /api/cameras/health`.
5. **Disconnect / Reconnect Check**: Physically unplug an active USB camera and confirm the slot transitions to `disconnected` (`videoTrack.onended` in browser UI / `hardware_unavailable` on backend) cleanly without crashing or leaking frames.

---

## 2. Camera Intrinsics Calibration (Required Before Speed Estimation)
- Distance uncertainty propagation and camera-based traffic speed estimation (`speedAvailable: true`) require calibrated intrinsics (`fx`, `fy`, `cx`, `cy`, `camera_height_m`, `pitch_deg`).
- Run a checkerboard calibration on each mounted camera and post parameters to `POST /api/cameras/calibration/{position}`, then evaluate RMSE against laser-measured ground-truth markers via `POST /api/calibration/evaluate`.

---

## 3. Physical GNSS / NMEA-0183 Verification
1. Connect a USB/UART NMEA-0183 GNSS receiver (`/dev/ttyACM0`) or start `gpsd` on TCP `2947`.
2. Export `TESLA360_GNSS_SERIAL_DEVICE=/dev/ttyACM0` (or `TESLA360_GNSS_TCP_HOST=127.0.0.1`).
3. Verify `GET /api/gnss/status` transitions cleanly from `disconnected` to `device_node_present_unpolled` / `connected`.
4. Confirm in browser cockpit on HTTPS/`localhost` that Geolocation fixes validate accuracy (`<= 50m` green active, `> 50m` amber `Poor Accuracy`, `> 15s` without updates transitions to `Stale Signal`) and reject Null-Island `(0, 0)` coordinates.

---

## 4. Non-Neural ANPR Field Check
1. Position a stationary vehicle displaying a standard Indian RTO or BH-series registration plate in clear daylight within the calibrated `front_main` ROI.
2. Open the Live Camera View and inspect masked output (`GJ05••••34`).
3. Confirm in `GET /api/anpr/audit-logs` (authenticated) and `tesla360_platform.db` that only `hmac-*` tokens and masked characters are recorded—never raw plate images or unmasked plate strings.
4. Confirm oblique/blurred plates honestly report `"Number plate not readable."`.

---

## 5. External Traffic & Adajan → Pal RTO Corridor Validation
1. Configure valid server-side `HERE_API_KEY` and/or `TOMTOM_API_KEY` in `.env`.
2. Verify `GET /api/traffic/live?lat=21.1924&lng=72.7755` returns `status: "ok"` with live speed, free-flow speed, `freshnessStatus`, and `fetchedAt`.
3. Drive or test the **Adajan Patiya → L.P. Savani → Gaurav Path / Honey Park Bypass → Pal RTO** corridor and confirm route switch suggestions always prompt the driver (`requiresDriverApproval: true`, `autoActuationAllowed: false`).
