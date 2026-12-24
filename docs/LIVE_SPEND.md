# Live spend log (documented rates; key never printed)

These are estimated provider-billed costs at documented rates (Bulbul v4-flash ₹2/1,000 chars, Bulbul v3 ₹3/1,000 chars, Mayura ₹2/1,000 chars, Saaras ₹0.49/min, Vision ₹0.50/page, 105B cast ~₹0.07/call). They are not the ledger's upper-bound reserve.

- 2026-12-24T19:12:06Z build-pages idgah,kabuliwala,kalki: ₹15.61 ≤ ₹27 budget (213 calls: TTS, Saaras timings, Mayura meanings; before REVIEW1 removed bundled Mayura).
- 2026-12-25 STT refill after fuzzy alignment (65 calls): ₹1.81; bundled meanings now come from reviewed content (no Mayura).
- 2026-12-25 live-upload-check run 1: 5 segments, 2206 chars, ₹10.78 = Vision 0.50 + cast 0.07 + TTS 4.40 + translate 4.40 + Saaras 1.40. OVER the ₹8.00 cap; the old script logged it anyway — bug fixed, not accepted as a pass.
- 2026-12-25 live-upload-check run 2: 4 segments, 1459 chars, ₹7.31 = Vision 0.50 + cast 0.07 + TTS 2.91 + translate 2.91 + Saaras 0.91 (within ₹8 cap but above the ₹6.50 fixture target; fixture cropped smaller).
- 2026-12-25 live-upload-check run 3 (accepted fixture): 3 segments, 1010 chars, ₹5.23 = Vision 0.50 + cast 0.07 + TTS 2.02 + translate 2.02 + Saaras 0.63 (≤ ₹6.50 target, ≤ ₹8.00 cap).
- Total live test spend so far: ₹15.61 + ₹1.81 + ₹10.78 + ₹7.31 + ₹5.23 = ₹40.74, within the brief's ₹150 build/test budget.
- Normal 15-20 line page (≤2,500 chars): Vision 0.50 + cast 0.07 (0.14 with retry) + TTS ≤5.00 + translate ≤5.00 + Saaras ≤1.60 ≈ ₹12.24-12.31, inside the ₹15 visitor cap. The live check script now preflights and stops if a run would exceed its cap.
- 2026-12-24T20:43:04.257Z live-upload-check provider-estimate ₹5.25 ≤ ₹8.00: 3 segments; Vision ₹0.50; cast ₹0.07; line 1: TTS ₹0.89 + translate ₹0.89 + Saaras ₹0.29 (446 chars, 35380 ms); line 2: TTS ₹0.89 + translate ₹0.89 + Saaras ₹0.28 (445 chars, 34820 ms); line 3: TTS ₹0.23 + translate ₹0.23 + Saaras ₹0.08 (117 chars, 9280 ms)
- 2026-12-25 live-upload-check accepted rerun with per-call breakdown: 3 segments, 1010 chars, ₹5.25 = Vision 0.50 + cast 0.07 + line1 TTS 0.89 + translate 0.89 + Saaras 0.29 (446 chars, 35.38 s) + line2 TTS 0.89 + translate 0.89 + Saaras 0.28 (445 chars, 34.82 s) + line3 TTS 0.23 + translate 0.23 + Saaras 0.08 (117 chars, 9.28 s). Estimated provider-billed cost at documented rates, not ledger reserve upper bound.
- 2026-12-25 live-upload-check cap-stop proof (`--cap-paise 300`): STOPPED before voicing: preflight estimate ₹5.24 exceeds cap ₹3.00 (Vision ₹0.50 already spent); exit 1, no cast/line calls.
- Updated total live test spend: ₹40.74 + ₹5.25 + ₹0.50 = ₹46.49, within the brief's ₹150 budget.
- 2026-12-24T22:56:41.233Z build-pages idgah,kabuliwala,kalki spend ₹0.00 ≤ ₹27: 0 paid calls
