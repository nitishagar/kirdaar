# Device QA

Owner/autopilot rows are not run by a worker. Mark each with date, build sha and result.

| Device / browser | Check | Status |
|---|---|---|
| Physical iPhone Safari | Open gated site, enter Idgah, read one line aloud, finish scene, hear performance, own-page camera upload | Partly run on 27 Dec: a reader opened Idgah, allowed the microphone and read lines aloud on the live site; the end of the scene, the replay and the camera upload were not reached |
| Physical Android Chrome | Same flow on a mid-range phone; check tap targets and audio autoplay after tap | Partly run on 25 Dec, Galaxy A55, Chrome, live site: a recorded human voice was played to the phone's microphone; two lines accepted, a wrong line refused; a public-domain page photo was cast correctly in 26 s. Run to the end on 28 Dec, same phone, live site (036b08d): two lines accepted and one asked for again, Finish, the replay with the recorded voice in all three places, and Save my play (a 59-second sound file in Downloads). The stage was found to push the play buttons below the screen; fixed the same day. The camera shot itself was not tried |
| Desktop Chrome/Firefox | Bundled play + own-page upload with file picker | Automated Chromium/WebKit e2e only; Firefox not run |
| Owner listen | All three plays: distinctness per character, every voice Sarvam, veto any persona | Not run (owner) |
| Human read check | One real line per language read aloud and followed by Saaras | Not run (owner; synthetic TTS passed 10/10 in R6) |
| Mock compare | Compare built landing/stage/your-turn/performance/recall/readon/upload/menu with the approved designs | Compared by eye on 25 Dec; no automated screenshot diff |
