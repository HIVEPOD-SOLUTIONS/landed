// What this page and this browser can do, read from `window`, and the camera, shared by the pages that need it.
//
// The rules (what is unavailable and why, what an error means) live in packages/shared/src/webauthn-support.ts,
// where they are unit tested. This file only reads the browser and drives the camera.
//
// Passkeys, the camera and location work only on a secure page: https, or http://localhost. A phone that
// reaches the computer at http://192.168.x.x gets none of them, and some browsers then say "no camera".
// `./landed phone` opens an https address for a real phone (docs/PHONE-TEST.md).
//
// NOT YET RUN ON A REAL PHONE. The camera code is exercised with Chrome's fake camera device only.

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { ExplainedError, cameraProblem, explainError, isLocalhostName, type WebEnv } from "@landed/shared-browser";

/** The facts about this page that decide whether passkeys, the camera and location can work. */
export function readEnv(): WebEnv {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return { isSecureContext: false, protocol: "", hostname: "", hasPublicKeyCredential: false, hasCredentials: false, hasMediaDevices: false, hasGetUserMedia: false, hasGeolocation: false };
  }
  return {
    isSecureContext: typeof window.isSecureContext === "boolean" ? window.isSecureContext : location.protocol === "https:" || isLocalhostName(location.hostname),
    protocol: location.protocol,
    hostname: location.hostname,
    hasPublicKeyCredential: !!window.PublicKeyCredential,
    hasCredentials: !!navigator.credentials,
    hasMediaDevices: !!navigator.mediaDevices,
    hasGetUserMedia: typeof navigator.mediaDevices?.getUserMedia === "function",
    hasGeolocation: "geolocation" in navigator,
  };
}

const BACK_CAMERA: MediaStreamConstraints = { video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false };
const FRONT_CAMERA: MediaStreamConstraints = { video: { facingMode: { ideal: "user" }, width: { ideal: 960 } }, audio: false };

/** Which way the camera faces: the back one takes a photo of a place, the front one a selfie. */
export type Facing = "back" | "front";

/**
 * Open the camera: the one that faces the way asked for if there is one, otherwise any camera. A refusal (the person
 * said no, or the browser blocks the page) is not retried, because retrying would only ask the person again.
 */
export async function openCameraStream(facing: Facing = "back"): Promise<{ stream: MediaStream; usedFallback: boolean }> {
  const problem = cameraProblem(readEnv());
  if (problem) throw new ExplainedError(problem);
  const media = navigator.mediaDevices;
  try {
    return { stream: await media.getUserMedia(facing === "front" ? FRONT_CAMERA : BACK_CAMERA), usedFallback: false };
  } catch (first) {
    const name = (first as { name?: unknown } | null)?.name;
    if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") throw first;
    return { stream: await media.getUserMedia({ video: true, audio: false }), usedFallback: true };
  }
}

/** What the camera said about itself once it was open. Not every browser fills every field. */
export interface CameraInfo {
  label: string;
  facingMode: string | undefined;
  width: number | undefined;
  height: number | undefined;
  frameRate: number | undefined;
  /** The camera facing the way asked for was not available, so any camera was used. */
  usedFallback: boolean;
}

function describeTrack(track: MediaStreamTrack | undefined, usedFallback: boolean): CameraInfo {
  const s: MediaTrackSettings = track?.getSettings?.() ?? {};
  return { label: track?.label ?? "", facingMode: s.facingMode, width: s.width, height: s.height, frameRate: s.frameRate, usedFallback };
}

export interface CameraControl {
  /** Give this to the <video autoPlay muted playsInline>. */
  videoRef: RefObject<HTMLVideoElement>;
  /** A camera is open: show the <video>. */
  on: boolean;
  /** The first real picture has arrived and the camera is live: only now is a photo safe to take. */
  ready: boolean;
  /** The browser would not start the preview by itself: the person has to tap it. */
  needsTap: boolean;
  /** Why the camera could not open, in plain words. */
  error: string | null;
  /** The browser's own error name and words, for someone who reports the problem. */
  errorDetail: string | null;
  /** A calm note, for example that the camera was switched off because the person left the page. */
  notice: string | null;
  info: CameraInfo | null;
  open: () => Promise<void>;
  /** Switch the camera off (every track stopped, so the phone's camera light goes out). */
  stop: () => void;
  tap: () => void;
}

const WENT_AWAY = "The camera was switched off because you left this page. Tap Open the camera to start it again.";
const TAKEN = "The camera was switched off. Another app may have taken it. Tap Open the camera to start it again.";
const NO_PICTURE = "The camera opened but sent no picture. Close other apps that use the camera, then try again.";
const GIVE_UP_MS = 10_000;

/**
 * The camera for a <video>: opens it, says when the first picture has really arrived (a frame taken before
 * that is 0 x 0 or black), switches it off when the person leaves the page, and never leaves it running.
 */
export function useCameraStream(facing: Facing = "back"): CameraControl {
  const videoRef = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const opening = useRef(false);
  const mounted = useRef(true);
  const [on, setOn] = useState(false);
  const [ready, setReady] = useState(false);
  const [needsTap, setNeedsTap] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [info, setInfo] = useState<CameraInfo | null>(null);

  const stop = useCallback(() => {
    const s = stream.current;
    stream.current = null;
    s?.getTracks().forEach((t) => t.stop());
    if (videoRef.current) videoRef.current.srcObject = null;
    if (mounted.current) {
      setOn(false);
      setReady(false);
      setNeedsTap(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stop();
    };
  }, [stop]);

  const open = useCallback(async () => {
    if (opening.current || stream.current) return; // a second tap while the first is still asking must not open a second stream
    opening.current = true;
    setError(null);
    setErrorDetail(null);
    setNotice(null);
    try {
      const { stream: s, usedFallback } = await openCameraStream(facing);
      if (!mounted.current || document.hidden) {
        // The page was left while the browser was asking: do not keep the camera.
        s.getTracks().forEach((t) => t.stop());
        if (mounted.current) setNotice(WENT_AWAY);
        return;
      }
      stream.current = s;
      setInfo(describeTrack(s.getVideoTracks()[0], usedFallback));
      setOn(true);
    } catch (e) {
      if (mounted.current) {
        const x = explainError(e, "camera", readEnv());
        setError(x.text);
        setErrorDetail(x.detail || null);
      }
    } finally {
      opening.current = false;
    }
  }, [facing]);

  // Connect the stream to the <video> once it exists, and watch for the first real picture.
  useEffect(() => {
    if (!on) return;
    const video = videoRef.current;
    const s = stream.current;
    if (!video || !s) return;
    const track = s.getVideoTracks()[0];
    // iOS Safari plays a live camera inline and silent only.
    video.muted = true;
    video.playsInline = true;
    video.setAttribute("muted", "");
    video.setAttribute("playsinline", "");
    video.srcObject = s;

    let done = false;
    let isReady = false;
    let waitingForTap = false;
    const check = () => {
      if (done) return;
      const live = !track || (track.readyState === "live" && !track.muted); // a muted track (a phone call, another app) sends black
      const now = live && video.videoWidth > 0 && video.videoHeight > 0 && video.readyState >= 2;
      if (now !== isReady) {
        isReady = now;
        setReady(now);
        if (now) setNeedsTap(false);
      }
    };
    const ended = () => {
      if (done) return;
      stop();
      setNotice(TAKEN);
    };
    const events = ["loadedmetadata", "loadeddata", "canplay", "playing", "resize"];
    events.forEach((n) => video.addEventListener(n, check));
    track?.addEventListener("mute", check);
    track?.addEventListener("unmute", check);
    track?.addEventListener("ended", ended);
    const poll = setInterval(check, 200); // not every browser fires every event on a live stream
    const giveUp = setTimeout(() => {
      if (!done && !isReady && !waitingForTap) {
        stop();
        setError(NO_PICTURE);
      }
    }, GIVE_UP_MS);
    // Older browsers return nothing from play(); newer ones a promise that fails when autoplay is refused.
    video.play()?.catch(() => {
      // Autoplay refused (a power-saving mode, for example): the person taps the picture.
      waitingForTap = true;
      if (!done) setNeedsTap(true);
    });
    check();
    return () => {
      done = true;
      clearInterval(poll);
      clearTimeout(giveUp);
      events.forEach((n) => video.removeEventListener(n, check));
      track?.removeEventListener("mute", check);
      track?.removeEventListener("unmute", check);
      track?.removeEventListener("ended", ended);
    };
  }, [on, stop]);

  // Leaving the page switches the camera off, and it stays off until the person asks again.
  useEffect(() => {
    if (!on) return;
    const hidden = () => {
      if (document.hidden) {
        stop();
        setNotice(WENT_AWAY);
      }
    };
    const leaving = () => stop();
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", leaving);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", leaving);
    };
  }, [on, stop]);

  const tap = useCallback(() => {
    videoRef.current?.play()?.then(
      () => setNeedsTap(false),
      () => undefined,
    );
  }, []);

  return { videoRef, on, ready, needsTap, error, errorDetail, notice, info, open, stop, tap };
}
