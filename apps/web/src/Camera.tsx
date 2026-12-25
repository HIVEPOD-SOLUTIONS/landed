import { useMemo, useState } from "react";
import { cameraProblem, looksBlank } from "@landed/shared-browser";
import { CameraIcon } from "./icons";
import { readEnv, useCameraStream } from "./secure";
import { Notice } from "./ui";

/**
 * A live photo: taken through the camera here and now, not picked from the gallery. The one-time
 * code and the time are stamped along the bottom, and the checker is asked to have the code
 * written on paper in the shot as well.
 *
 * This raises the cost of an old or edited picture; it does not make one impossible. A person
 * with a virtual camera can still feed it a fake (docs/TRUST.md).
 *
 * Made for a real phone, NOT YET RUN ON ONE (docs/PHONE-TEST.md): the photo button waits for the first real
 * picture (so a 0 x 0 or black frame is never taken), the camera is switched off when the person leaves the
 * page and after the photo, and a page that is not secure (plain http at a LAN address) says so instead of
 * "No camera was found".
 */
export function Camera({ code, onPhoto }: { code: string; onPhoto: (dataUrl: string | null) => void }) {
  const cam = useCameraStream();
  const [photo, setPhoto] = useState<string | null>(null);
  const [live, setLive] = useState(true);
  const [fault, setFault] = useState<string | null>(null);
  // On a page the browser treats as insecure there is no camera API at all: say why before the person taps.
  const blocked = useMemo(() => cameraProblem(readEnv())?.text ?? null, []);
  const error = cam.error ?? fault ?? blocked;

  /** Draw the frame and stamp the code and the time along the bottom. */
  function stamp(draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, w: number, h: number, isLive: boolean) {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no canvas");
      draw(ctx, w, h);
      // A paused or interrupted camera sends black. Keep the camera on and ask again rather than save that.
      if (isLive && looksBlank(ctx.getImageData(0, 0, w, h).data, 11).blank) {
        setFault("The picture came out black. Wait a second and take it again, or use a test picture.");
        return;
      }
      const bar = Math.max(44, Math.round(h * 0.085));
      ctx.fillStyle = "rgba(15, 16, 13, 0.82)";
      ctx.fillRect(0, h - bar, w, bar);
      ctx.fillStyle = "#f2f0e8";
      ctx.font = `700 ${Math.round(bar * 0.42)}px monospace`;
      ctx.textBaseline = "middle";
      const when = `${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`;
      ctx.fillText(`LANDED  code ${code}  ${when}${isLive ? "" : "  NOT A LIVE PHOTO"}`, Math.round(bar * 0.4), h - bar / 2);
      const url = canvas.toDataURL("image/jpeg", 0.72);
      if (!url.startsWith("data:image/")) throw new Error("no picture");
      setFault(null);
      setPhoto(url);
      setLive(isLive);
      onPhoto(url);
      cam.stop();
    } catch {
      setFault("This device could not make the picture. Try again, or use a test picture.");
    }
  }

  function take() {
    const v = cam.videoRef.current;
    // Never from a camera that has not shown its first picture: that frame is 0 x 0 or empty.
    if (!v || !cam.ready || !v.videoWidth || !v.videoHeight) return;
    const w = Math.min(960, v.videoWidth);
    const h = Math.round((v.videoHeight / v.videoWidth) * w);
    stamp((ctx) => ctx.drawImage(v, 0, 0, w, h), w, h, true);
  }

  /** For a device with no camera: a plain picture that says what it is. */
  function placeholder() {
    stamp(
      (ctx, w, h) => {
        ctx.fillStyle = "#252620";
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = "#c9a84c";
        ctx.font = "700 30px monospace";
        ctx.fillText("NO CAMERA ON THIS DEVICE", 40, 90);
        ctx.fillStyle = "#a7a79a";
        ctx.font = "22px sans-serif";
        ctx.fillText("A test picture, not a photo of the place.", 40, 140);
      },
      800,
      600,
      false,
    );
  }

  function retake() {
    setPhoto(null);
    setFault(null);
    onPhoto(null);
    void cam.open();
  }

  if (photo) {
    return (
      <div className="stack-8">
        <img className="photo" src={photo} alt={`Your photo, stamped with the code ${code}`} data-testid="photo-preview" />
        {!live && <Notice kind="warn">This is a test picture, not a live photo. Whoever looks at it will see that.</Notice>}
        <button type="button" className="btn btn-ghost btn-compact" onClick={retake}>Take it again</button>
      </div>
    );
  }

  return (
    <div className="stack-12">
      {cam.on ? (
        <>
          <video ref={cam.videoRef} className="photo" autoPlay playsInline muted aria-label="Camera preview" onClick={cam.tap} />
          {!cam.ready && (
            <p className="caption" role="status">
              {cam.needsTap ? "Tap the picture to start the camera preview." : "Starting the camera…"}
            </p>
          )}
          <button type="button" className="btn btn-primary btn-block" onClick={take} disabled={!cam.ready} data-testid="take-photo">
            <CameraIcon size={16} />
            Take the photo
          </button>
        </>
      ) : (
        <button type="button" className="btn btn-secondary btn-block" onClick={() => void cam.open()} data-testid="open-camera">
          <CameraIcon size={16} />
          Open the camera
        </button>
      )}
      {cam.notice && !cam.on && <Notice kind="info">{cam.notice}</Notice>}
      {error && (
        <Notice kind="warn">
          <div className="stack-8">
            <span>{error}</span>
            <div>
              <button type="button" className="btn btn-ghost btn-compact" onClick={placeholder} data-testid="no-camera">Use a test picture instead</button>
            </div>
          </div>
        </Notice>
      )}
    </div>
  );
}
