import { useCallback, useEffect, useRef, useState } from "react";
import { CameraIcon } from "./icons";
import { Notice } from "./ui";

/**
 * A live photo: taken through the camera here and now, not picked from the gallery. The one-time
 * code and the time are stamped along the bottom, and the checker is asked to have the code
 * written on paper in the shot as well.
 *
 * This raises the cost of an old or edited picture; it does not make one impossible. A person
 * with a virtual camera can still feed it a fake (docs/TRUST.md).
 */
export function Camera({ code, onPhoto }: { code: string; onPhoto: (dataUrl: string | null) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [on, setOn] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(true);

  const stop = useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setOn(false);
  }, []);
  useEffect(() => stop, [stop]);

  async function open() {
    setError(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("no-camera");
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false });
      stream.current = s;
      setOn(true);
      // The <video> element only exists once `on` is true.
      requestAnimationFrame(() => {
        if (video.current) {
          video.current.srcObject = s;
          void video.current.play().catch(() => undefined);
        }
      });
    } catch (e) {
      const name = e instanceof DOMException ? e.name : "";
      setError(name === "NotAllowedError" ? "The camera was not allowed. Allow it in your browser and try again." : "No camera was found on this device.");
    }
  }

  /** Draw the frame and stamp the code and the time along the bottom. */
  function stamp(draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, w: number, h: number, isLive: boolean) {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    draw(ctx, w, h);
    const bar = Math.max(44, Math.round(h * 0.085));
    ctx.fillStyle = "rgba(15, 16, 13, 0.82)";
    ctx.fillRect(0, h - bar, w, bar);
    ctx.fillStyle = "#f2f0e8";
    ctx.font = `700 ${Math.round(bar * 0.42)}px monospace`;
    ctx.textBaseline = "middle";
    const when = `${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`;
    ctx.fillText(`LANDED  code ${code}  ${when}${isLive ? "" : "  NOT A LIVE PHOTO"}`, Math.round(bar * 0.4), h - bar / 2);
    const url = canvas.toDataURL("image/jpeg", 0.72);
    setPhoto(url);
    setLive(isLive);
    onPhoto(url);
    stop();
  }

  function take() {
    const v = video.current;
    if (!v || !v.videoWidth) return;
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
    onPhoto(null);
    void open();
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
      {on ? (
        <>
          <video ref={video} className="photo" playsInline muted aria-label="Camera preview" />
          <button type="button" className="btn btn-primary btn-block" onClick={take} data-testid="take-photo">
            <CameraIcon size={16} />
            Take the photo
          </button>
        </>
      ) : (
        <button type="button" className="btn btn-secondary btn-block" onClick={open} data-testid="open-camera">
          <CameraIcon size={16} />
          Open the camera
        </button>
      )}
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
