import { useCallback, useEffect, useMemo, useState } from "react";
import { cameraProblem, looksBlank } from "@landed/shared-browser";
import { CameraIcon } from "./icons";
import { SELFIE_QUALITY, SELFIE_SETTLE_MS, SELFIE_SIDE, fitWithin, selfieTooDark } from "./identity";
import { readEnv, useCameraStream } from "./secure";
import { Notice } from "./ui";

/**
 * The selfie the page holds, and a way to throw it away. The page calls `drop()` after every try, so a picture is
 * never kept for the next one and never outlives the call that used it.
 */
export function useSelfie() {
  const [selfie, setSelfie] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  /** Forget the picture and reset the box: give `round` to <Selfie key=…> so it starts again with the camera off. */
  const drop = useCallback(() => {
    setSelfie(null);
    setRound((n) => n + 1);
  }, []);
  return { selfie, setSelfie, round, drop };
}

/**
 * A selfie for the ID desk: a live picture from the front camera, taken here and now, never picked from a gallery.
 * It is a JPEG a little over 600 pixels wide, held in this page's memory, sent once with the ID number and then dropped.
 * There is no file upload and no test picture: a made-up picture would only be refused (or, at a real provider, paid for).
 *
 * Made for a phone, NOT YET RUN ON ONE. The camera is the one the check photo uses (secure.ts), facing the other way.
 */
export function Selfie({ onSelfie }: { onSelfie: (jpeg: string | null) => void }) {
  const cam = useCameraStream("front");
  const [photo, setPhoto] = useState<string | null>(null);
  const [fault, setFault] = useState<string | null>(null);
  const blocked = useMemo(() => cameraProblem(readEnv())?.text ?? null, []);
  const error = cam.error ?? fault ?? blocked;
  // A webcam's first pictures are dark until its exposure adjusts (a live selfie was once taken black on the first frame):
  // leave the camera running a moment after it is ready before the button works.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!cam.ready) {
      setSettled(false);
      return;
    }
    const t = setTimeout(() => setSettled(true), SELFIE_SETTLE_MS);
    return () => clearTimeout(t);
  }, [cam.ready]);

  function take() {
    const v = cam.videoRef.current;
    // Never from a camera that has not shown its first picture: that frame is 0 x 0 or empty.
    if (!v || !cam.ready || !settled || !v.videoWidth || !v.videoHeight) return;
    try {
      const { width, height } = fitWithin(v.videoWidth, v.videoHeight, SELFIE_SIDE);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no canvas");
      // Not mirrored: the preview is, as a phone's own camera is, but the picture the desk gets is the way round others see you.
      ctx.drawImage(v, 0, 0, width, height);
      // A paused or interrupted camera sends black, and a dark room sends a picture no face can be matched in. Keep the
      // camera on and ask again rather than send either.
      const { blank, averageBrightness } = looksBlank(ctx.getImageData(0, 0, width, height).data, 11);
      if (blank) {
        setFault("The picture came out black. Wait a second and take it again.");
        return;
      }
      if (selfieTooDark(averageBrightness)) {
        setFault("The picture is too dark. Face a window or a lamp, then take it again.");
        return;
      }
      const url = canvas.toDataURL("image/jpeg", SELFIE_QUALITY);
      if (!url.startsWith("data:image/jpeg")) throw new Error("no picture");
      setFault(null);
      setPhoto(url);
      onSelfie(url);
      cam.stop();
    } catch {
      setFault("This device could not make the picture. Try again.");
    }
  }

  function retake() {
    setPhoto(null);
    setFault(null);
    onSelfie(null);
    void cam.open();
  }

  if (photo) {
    return (
      <div className="stack-8">
        <img className="photo selfie" src={photo} alt="Your selfie" data-testid="selfie-preview" />
        <div>
          <button type="button" className="btn btn-ghost btn-compact" onClick={retake} data-testid="retake-selfie">Take it again</button>
        </div>
      </div>
    );
  }

  return (
    <div className="stack-12">
      {cam.on ? (
        <>
          <video ref={cam.videoRef} className="photo selfie selfie-live" autoPlay playsInline muted aria-label="Camera preview" onClick={cam.tap} />
          {!cam.ready && (
            <p className="caption" role="status">
              {cam.needsTap ? "Tap the picture to start the camera preview." : "Starting the camera…"}
            </p>
          )}
          {cam.ready && !settled && (
            <p className="caption" role="status">
              Hold still while the camera adjusts to the light…
            </p>
          )}
          <button type="button" className="btn btn-primary btn-block" onClick={take} disabled={!cam.ready || !settled} data-testid="take-selfie">
            <CameraIcon size={16} />
            Take the selfie
          </button>
        </>
      ) : (
        <button type="button" className="btn btn-secondary btn-block" onClick={() => void cam.open()} data-testid="open-selfie">
          <CameraIcon size={16} />
          Open the camera for a selfie
        </button>
      )}
      {cam.notice && !cam.on && <Notice kind="info">{cam.notice}</Notice>}
      {error && <Notice kind="warn">{error}</Notice>}
    </div>
  );
}
