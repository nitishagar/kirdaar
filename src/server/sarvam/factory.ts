import { ERR } from "../../shared/contracts";
import { FakeSarvamClient, SarvamFailure, type SarvamClient } from "../../shared/sarvam";
import type { Env } from "../types";
import { HttpSarvamClient } from "./live";

function unconfigured(): SarvamClient {
  const refuse = async () => { throw new SarvamFailure(ERR.CREDIT_EMPTY, "Live Sarvam access is not configured here.", 402); };
  return {
    visionSubmit: refuse, visionStatus: refuse, visionResult: refuse,
    tts: refuse, stt: refuse, dictate: refuse, translate: refuse, chat: refuse, decide: refuse,
  };
}

export function sarvamFor(env: Env): SarvamClient {
  if (env.FAKE_SARVAM === "on") return new FakeSarvamClient();
  if (!env.SARVAM_API_KEY) return unconfigured();
  return new HttpSarvamClient(env.SARVAM_API_KEY);
}
