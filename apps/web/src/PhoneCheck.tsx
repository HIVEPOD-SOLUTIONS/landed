import { useEffect, useMemo, useState } from "react";
import {
  analyseAssertion,
  bytesEqual,
  cameraProblem,
  explainError,
  formatReport,
  isIpAddress,
  locationProblem,
  looksBlank,
  publicKeyFromAttestation,
  sectionVerdict,
  summariseLocation,
  type AssertionReport,
  type ReportLine,
  type CheckVerdict,
  type WebEnv,
} from "@landed/shared-browser";
import { AlertIcon, BlockIcon, CameraIcon, CheckIcon, ClockIcon, CopyIcon, InfoIcon, KeyIcon } from "./icons";
import { createPasskey, getAssertion, type CreatedPasskey } from "./passkey";
import { readEnv, useCameraStream } from "./secure";
import { Busy, Notice } from "./ui";

// A pre-flight for a real phone: does the passkey, the camera and the location work here?
//
// Nothing on this page touches the chain or sends anything to a server. The throwaway passkey is made by the
// device and used only in this page. The page was tested with Chrome's software authenticator and fake camera,
// never with a real phone: this is the test that finds out (docs/PHONE-TEST.md).

const line = (verdict: CheckVerdict, label: string, value?: string, note?: string, detail?: string): ReportLine => ({ verdict, label, value, note, detail });
const yes = (b: boolean): string => (b ? "yes" : "no");
const utcNow = (): string => `${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`;

const STYLE = `
.pc-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}
.pc-label{min-width:0;font-size:14px;line-height:1.5;color:var(--tx-0);overflow-wrap:anywhere}
.pc-head .status{flex:none;font-family:var(--font-mono);font-size:12px;letter-spacing:.04em}
.pc-value{margin-top:2px;color:var(--tx-1);font-size:12px}
.pc-note{margin-top:2px}
.pc-btn{min-height:56px;font-size:16px}
.pc-item{padding:12px 0}
.pc-sum{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 0}
.pc-sum .pc-label{font-size:15px;font-weight:600}
.pc-text{min-height:220px;padding:12px;font-family:var(--font-mono);font-size:12px;line-height:1.5;resize:vertical}
`;

function Mark({ v }: { v: CheckVerdict | "not-run" }) {
  if (v === "pass") return <span className="status status-ok"><CheckIcon size={14} />PASS</span>;
  if (v === "fail") return <span className="status status-error"><BlockIcon size={14} />FAIL</span>;
  if (v === "warn") return <span className="status status-warn"><AlertIcon size={14} />WARN</span>;
  if (v === "info") return <span className="status status-quiet"><InfoIcon size={14} />INFO</span>;
  return <span className="status status-quiet"><ClockIcon size={14} />NOT RUN</span>;
}

function Lines({ lines }: { lines: ReportLine[] }) {
  return (
    <ul className="rows" aria-live="polite">
      {lines.map((l, i) => (
        <li key={i} className="pc-item">
          <div className="pc-head">
            <span className="pc-label">{l.label}</span>
            <Mark v={l.verdict} />
          </div>
          {l.value !== undefined && <div className="mono pc-value">{l.value}</div>}
          {l.note && <div className="caption pc-note">{l.note}</div>}
          {l.detail && <div className="caption mono pc-note">Browser said: {l.detail}</div>}
        </li>
      ))}
    </ul>
  );
}

// ---------- 1. this page -----------------------------------------------------------------------------------

function pageLines(env: WebEnv, platform: boolean | null | undefined, capabilities: string[] | null): ReportLine[] {
  const ip = isIpAddress(env.hostname);
  const secureNote = "Passkeys, the camera and location are all blocked on a page that is not secure. Open the https link that ./landed phone prints.";
  const lines: ReportLine[] = [
    line(env.isSecureContext ? "pass" : "fail", "Secure page (https or localhost)", yes(env.isSecureContext), env.isSecureContext ? undefined : secureNote),
    line(ip ? "fail" : "pass", "Address used as the passkey ID", env.hostname, ip ? "An IP number cannot be a passkey ID. Use an address with a name." : "A passkey made here only works at this exact address."),
    line(env.hasPublicKeyCredential ? "pass" : "fail", "Passkeys offered by this browser", yes(env.hasPublicKeyCredential)),
  ];
  // Without passkey support there is nothing to ask the device, and a "no" here would be misleading.
  if (env.hasPublicKeyCredential) {
    if (platform === undefined) lines.push(line("info", "Fingerprint, face or PIN passkey on this device", "checking…"));
    else if (platform === null) lines.push(line("warn", "Fingerprint, face or PIN passkey on this device", "unknown", "The browser did not say."));
    else lines.push(line(platform ? "pass" : "fail", "Fingerprint, face or PIN passkey on this device", yes(platform), platform ? undefined : "This device did not report a built-in passkey option. A passkey may still work through a security key or another phone."));
  }
  // Both are refused on a page that is not secure, even when the browser still has the objects.
  const camera = cameraProblem(env) === null;
  const where = locationProblem(env) === null;
  lines.push(line(camera ? "pass" : "fail", "Camera available to this page", yes(camera)), line(where ? "pass" : "fail", "Location available to this page", yes(where)));
  if (capabilities) lines.push(line("info", "The browser says it supports", capabilities.length ? capabilities.join(", ") : "nothing listed"));
  lines.push(
    line("info", "Page address", location.origin),
    line("info", "Browser", navigator.userAgent),
    line("info", "Screen", `${screen.width} x ${screen.height}, pixel ratio ${devicePixelRatio}, touch points ${navigator.maxTouchPoints ?? 0}, window ${innerWidth} x ${innerHeight}`),
  );
  return lines;
}

// ---------- 2. passkey -------------------------------------------------------------------------------------

function describeCreated(c: CreatedPasskey): ReportLine[] {
  let attestationFormat = "unreadable";
  let fallbackAgrees: ReportLine | null = null;
  try {
    const att = publicKeyFromAttestation(c.attestationObject);
    attestationFormat = att.format;
    // Only a real cross-check when getPublicKey() was used: otherwise the two are the same read.
    if (c.keySource === "getPublicKey") {
      fallbackAgrees = bytesEqual(att.point, c.publicKey)
        ? line("pass", "Backup way of reading the key agrees", "yes", "The attestation data holds the same public key as getPublicKey() gave.")
        : line("fail", "Backup way of reading the key agrees", "no", "The attestation data holds a different public key. Report this.");
    }
  } catch (e) {
    fallbackAgrees = line(c.keySource === "attestationObject" ? "fail" : "warn", "Backup way of reading the key agrees", "could not read it", "Only matters on a browser without getPublicKey().", e instanceof Error ? e.message : String(e));
  }
  const alg = c.algorithm;
  return [
    line("pass", "Passkey made on this device"),
    line(alg === -7 ? "pass" : alg === undefined ? "warn" : "fail", "Algorithm", alg === -7 ? "ES256 (-7)" : alg === undefined ? "not reported" : String(alg), alg === -7 ? undefined : "Landed needs ES256."),
    line("pass", "Public key read from", c.keySource === "getPublicKey" ? "getPublicKey()" : "the attestation data", c.keySource === "attestationObject" ? "This browser has no getPublicKey(), so the backup reader was used." : undefined),
    ...(fallbackAgrees ? [fallbackAgrees] : []),
    line("info", "Credential id length", `${c.credentialIdLength} bytes`),
    line("info", "How the passkey is reached (transports)", c.transports.length ? c.transports.join(", ") : "not reported"),
    line("info", "Kept on", c.attachment === "platform" ? "this device (platform)" : c.attachment === "cross-platform" ? "a security key or another device (cross-platform)" : "not reported"),
    line("info", "Attestation format", attestationFormat),
  ];
}

function describeAssertion(r: AssertionReport, pause: boolean): ReportLine[] {
  const clientOk = r.clientData.typeOk && r.clientData.challengeOk && r.clientData.originOk;
  const copy = r.backupEligible ? (r.backedUp ? "yes, and it is backed up" : "yes, not backed up yet") : "no, it stays on this device";
  return [
    line("pass", pause ? "Signed after a short pause" : "Signed a random challenge"),
    line(r.userPresent ? "pass" : "fail", "User present flag (the contract needs it)", yes(r.userPresent)),
    line(r.userVerified ? "pass" : "warn", "Fingerprint, face or PIN confirmed (user verified flag)", yes(r.userVerified), r.userVerified ? undefined : "The device did not say it checked who you are. The contract does not need it."),
    line("info", "Passkey can be copied to other devices", copy, "This is the backup-eligible flag. It says whether iCloud Keychain or Google Password Manager may sync the passkey."),
    line("info", "Sign counter", String(r.signCount), "Passkeys that sync between devices often keep this at 0."),
    line(r.rpIdHashMatches ? "pass" : "fail", "Signed for this address (rpIdHash)", yes(r.rpIdHashMatches)),
    line(clientOk ? "pass" : "fail", "Challenge, type and origin in clientDataJSON", clientOk ? "all match" : `type ${yes(r.clientData.typeOk)}, challenge ${yes(r.clientData.challengeOk)}, origin ${yes(r.clientData.originOk)}`),
    line(r.originalVerifies ? "pass" : "fail", "Signature verifies in the browser (WebCrypto)", yes(r.originalVerifies), "ECDSA P-256 with SHA-256 over authenticatorData and the hash of clientDataJSON, against the public key of the passkey just made."),
    line("info", "High-s signature returned", r.highS ? "yes: lowS() flipped it" : "no: s was already low", r.highS ? "The contract refuses a high s, so the flip is needed. About half of all signatures are high-s." : "About half of all signatures are high-s. Sign again to see one."),
    line(r.normalisedVerifies ? "pass" : "fail", "Signature after lowS() verifies", yes(r.normalisedVerifies), "This is the signature the contract receives."),
  ];
}

// ---------- 4. location ------------------------------------------------------------------------------------

async function permissionState(): Promise<string> {
  try {
    const status = await navigator.permissions?.query({ name: "geolocation" });
    return status ? status.state : "not available";
  } catch {
    return "not available";
  }
}

// ---------- the page ---------------------------------------------------------------------------------------

const PAUSE_MS = 3000;

export function PhoneCheck() {
  const cam = useCameraStream();
  const [platform, setPlatform] = useState<boolean | null | undefined>(undefined);
  const [capabilities, setCapabilities] = useState<string[] | null>(null);
  const [made, setMade] = useState<CreatedPasskey | null>(null);
  const [createLines, setCreateLines] = useState<ReportLine[] | null>(null);
  const [signLines, setSignLines] = useState<ReportLine[] | null>(null);
  const [tally, setTally] = useState({ signs: 0, high: 0, flippedOk: 0 });
  const [pkBusy, setPkBusy] = useState<string | null>(null);
  const [camLines, setCamLines] = useState<ReportLine[] | null>(null);
  const [thumb, setThumb] = useState<string | null>(null);
  const [locLines, setLocLines] = useState<ReportLine[] | null>(null);
  const [locBusy, setLocBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const env = useMemo(() => readEnv(), []);

  useEffect(() => {
    let off = false;
    // Two questions the browser may be slow to answer, or never answer. Each gets 4 seconds, and neither waits for the other.
    const ask = <T,>(p: () => Promise<T>): Promise<T | null> =>
      Promise.race([Promise.resolve().then(p).catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 4000))]);
    void ask(() => (env.hasPublicKeyCredential ? PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable() : Promise.resolve(false))).then((p) => {
      if (!off) setPlatform(p);
    });
    // Newer browsers can list what they support in one call.
    const pkc = env.hasPublicKeyCredential ? (PublicKeyCredential as unknown as { getClientCapabilities?: () => Promise<Record<string, boolean>> }) : null;
    if (pkc && typeof pkc.getClientCapabilities === "function") {
      void ask(() => pkc.getClientCapabilities!()).then((c) => {
        if (!off && c) setCapabilities(Object.entries(c).filter(([, v]) => v).map(([k]) => k));
      });
    }
    return () => {
      off = true;
    };
  }, [env]);

  const pageSection = useMemo(() => pageLines(env, platform, capabilities), [env, platform, capabilities]);

  // ----- passkey -----
  const passkeyLines = useMemo<ReportLine[] | null>(() => {
    if (!createLines) return null;
    const out = [...createLines, ...(signLines ?? [])];
    if (tally.signs > 0) {
      out.push(line("info", "Signatures made so far", `${tally.signs}, of which high-s ${tally.high}`, tally.flippedOk === tally.signs ? "Every one verified after lowS()." : `Only ${tally.flippedOk} verified after lowS(). Report this.`));
    }
    return out;
  }, [createLines, signLines, tally]);

  async function sign(c: CreatedPasskey, pauseMs: number) {
    setPkBusy(pauseMs ? `Waiting ${pauseMs / 1000} seconds, then asking for the passkey…` : "Waiting for the passkey prompt…");
    setSignLines(null);
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    try {
      if (pauseMs) await new Promise((r) => setTimeout(r, pauseMs));
      const a = await getAssertion({ challenge, credentialId: c.credentialId });
      const r = await analyseAssertion({ authenticatorData: a.authenticatorData, clientDataJson: a.clientDataJson, signature: a.signature, publicKey: c.publicKey, challenge, rpId: location.hostname, origin: location.origin });
      setTally((t) => ({ signs: t.signs + 1, high: t.high + (r.highS ? 1 : 0), flippedOk: t.flippedOk + (r.normalisedVerifies ? 1 : 0) }));
      setSignLines(describeAssertion(r, pauseMs > 0));
    } catch (e) {
      const x = explainError(e, "passkey-sign", env);
      setSignLines([line(x.cancelled ? "warn" : "fail", pauseMs ? "Sign after a short pause" : "Sign a random challenge", "failed", x.text, x.detail)]);
    } finally {
      setPkBusy(null);
    }
  }

  async function testPasskey() {
    setCreateLines(null);
    setSignLines(null);
    setMade(null);
    setTally({ signs: 0, high: 0, flippedOk: 0 });
    setPkBusy("Waiting for the passkey prompt…");
    let c: CreatedPasskey;
    try {
      c = await createPasskey(`Landed phone check ${new Date().toISOString().slice(11, 16)}`);
    } catch (e) {
      const x = explainError(e, "passkey-create", env);
      setCreateLines([line(x.cancelled ? "warn" : "fail", "Make a passkey", "failed", x.text, x.detail)]);
      setPkBusy(null);
      return;
    }
    setMade(c);
    setCreateLines(describeCreated(c));
    await sign(c, 0); // straight away, as one test
  }

  // ----- camera -----
  useEffect(() => {
    if (cam.error) setCamLines([line("fail", "Camera opened", "failed", cam.error, cam.errorDetail ?? undefined)]);
  }, [cam.error, cam.errorDetail]);

  async function openCamera() {
    setCamLines(null);
    setThumb(null);
    await cam.open();
  }

  async function takeFrame() {
    const v = cam.videoRef.current;
    if (!v || !cam.ready) return;
    const stream = v.srcObject instanceof MediaStream ? v.srcObject : null;
    const tracks = stream?.getTracks() ?? [];
    const info = cam.info;
    const w = v.videoWidth;
    const h = v.videoHeight;
    const out: ReportLine[] = [line("pass", "Camera opened", info?.label || "(the browser gave no name)")];
    try {
      const scale = Math.min(1, 1280 / w);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no canvas");
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      const blank = looksBlank(ctx.getImageData(0, 0, canvas.width, canvas.height).data, 13);
      const small = document.createElement("canvas");
      small.width = 240;
      small.height = Math.round((240 * h) / w);
      small.getContext("2d")?.drawImage(canvas, 0, 0, small.width, small.height);
      setThumb(small.toDataURL("image/jpeg", 0.7));
      const facing = info?.facingMode;
      out.push(
        line("info", "Which camera", facing === "environment" ? "back camera" : facing === "user" ? "front camera" : "not reported", info?.usedFallback ? "The back camera was asked for first. The browser used another camera." : undefined),
        line("info", "Size the camera reports", info?.width && info?.height ? `${info.width} x ${info.height}${info.frameRate ? `, ${Math.round(info.frameRate)} frames a second` : ""}` : "not reported"),
        line(w > 0 && h > 0 ? "pass" : "fail", "One frame captured", `${w} x ${h}`),
        line(blank.blank ? "warn" : "pass", "Frame is not blank", `average brightness ${blank.averageBrightness} of 255`, blank.blank ? "The frame is black. If the lens was not covered, the camera sent nothing." : undefined),
      );
    } catch (e) {
      out.push(line("fail", "One frame captured", "failed", "The page could not draw the frame to a canvas.", e instanceof Error ? e.message : String(e)));
    }
    cam.stop();
    const released = tracks.length > 0 && tracks.every((t) => t.readyState === "ended");
    out.push(line(released ? "pass" : "fail", "Camera released (every track stopped)", yes(released), released ? undefined : "The camera light may stay on. Close the tab to turn it off."));
    try {
      const n = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput").length;
      out.push(line("info", "Cameras found", String(n)));
    } catch {
      /* not every browser lists devices */
    }
    setCamLines(out);
  }

  // ----- location -----
  async function testLocation() {
    setLocLines(null);
    setLocBusy(true);
    try {
      const blocked = locationProblem(env);
      if (blocked) {
        setLocLines([line("fail", "Location", "not available", blocked.text)]);
        return;
      }
      // Ask first and read the permission state while the prompt is up: some browsers want the request right after the tap.
      const before = permissionState();
      const started = performance.now();
      const result = await new Promise<{ pos: GeolocationPosition } | { err: unknown }>((resolve) => {
        try {
          navigator.geolocation.getCurrentPosition((pos) => resolve({ pos }), (err) => resolve({ err }), { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 });
        } catch (err) {
          resolve({ err });
        }
      });
      const elapsed = performance.now() - started;
      const was = await before;
      const now = await permissionState();
      const out: ReportLine[] = [line("info", "Permission before and after", `${was} -> ${now}`, "From navigator.permissions. Not every browser has it.")];
      if ("err" in result) {
        const x = explainError(result.err, "location", env);
        out.unshift(line("fail", "Location found", "no", x.text, x.detail));
        out.push(line("info", "Time taken", `${(elapsed / 1000).toFixed(1)} s`));
      } else {
        const s = summariseLocation(result.pos.coords, elapsed);
        out.unshift(
          line("pass", "Location found", "yes", "High accuracy was asked for."),
          line("info", "Latitude, longitude (rounded to 3 decimals)", `${s.latitude}, ${s.longitude}`, "3 decimals is about 100 metres."),
          line(s.quality === "good" ? "pass" : s.quality === "fair" ? "warn" : "fail", "Accuracy", s.accuracyText, s.note),
          line("info", "Time taken", `${s.seconds} s`),
        );
      }
      setLocLines(out);
    } finally {
      setLocBusy(false);
    }
  }

  // ----- results -----
  const sections = [
    { title: "This page", lines: pageSection },
    { title: "Passkey", lines: passkeyLines },
    { title: "Camera", lines: camLines },
    { title: "Location", lines: locLines },
  ];
  const text = formatReport(sections, { when: utcNow(), page: location.href });

  async function copy() {
    const now = formatReport(sections, { when: utcNow(), page: location.href });
    try {
      if (!navigator.clipboard?.writeText) throw new Error("no clipboard API");
      await navigator.clipboard.writeText(now);
      setCopied("Copied. Paste it into a message or a note.");
    } catch {
      // Older browsers: copy through a hidden text box.
      const box = document.createElement("textarea");
      box.value = now;
      box.setAttribute("readonly", "");
      box.style.cssText = "position:fixed;top:0;left:0;opacity:0";
      document.body.appendChild(box);
      box.select();
      box.setSelectionRange(0, now.length);
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch {
        ok = false;
      }
      document.body.removeChild(box);
      setCopied(ok ? "Copied. Paste it into a message or a note." : "Could not copy. Open Show the text below and copy it by hand.");
    }
  }

  return (
    <div className="stack-24">
      <style>{STYLE}</style>
      <header className="stack-8">
        <h1 className="page-heading">Phone check</h1>
        <p className="support">Try this phone's passkey, camera and location before you try the real demo. Run each test, then tap Copy results.</p>
      </header>

      <Notice kind="info">
        <div className="stack-8">
          <div><strong>Nothing here touches the chain or sends anything to a server.</strong></div>
          <div className="caption">Tested only with Chrome's software passkey and fake camera so far. A real phone is the first real test.</div>
        </div>
      </Notice>

      <section className="panel stack-12" aria-labelledby="pc-results">
        <h2 id="pc-results" className="section-heading">Results</h2>
        <ul className="rows">
          {sections.map((s) => (
            <li key={s.title} className="pc-sum">
              <span className="pc-label">{s.title}</span>
              <Mark v={sectionVerdict(s.lines)} />
            </li>
          ))}
        </ul>
        <button type="button" className="btn btn-secondary btn-block pc-btn" onClick={() => void copy()}>
          <CopyIcon size={18} />
          Copy results
        </button>
        {copied && <p className="caption" role="status">{copied}</p>}
        <p className="caption">The copied text includes your location, rounded to about 100 metres, if you ran that test. Delete that line before you share it if you prefer.</p>
        <details>
          <summary className="caption" style={{ cursor: "pointer", minHeight: 32 }}>Show the text</summary>
          <textarea className="input pc-text" readOnly value={text} aria-label="Results as text" onFocus={(e) => e.currentTarget.select()} style={{ marginTop: 8 }} />
        </details>
      </section>

      <section className="panel stack-12" aria-labelledby="pc-page">
        <h2 id="pc-page" className="section-heading">1. This page</h2>
        <p className="small">Passkeys, the camera and location only work on a secure page: https, or localhost on the same device.</p>
        <Lines lines={pageSection} />
      </section>

      <section className="panel stack-12" aria-labelledby="pc-passkey">
        <h2 id="pc-passkey" className="section-heading">2. Test passkey</h2>
        <p className="small">Makes a throwaway passkey, signs a random challenge with it, and checks the signature here in the page. Nothing is saved by Landed. Your phone keeps the passkey under the name "Landed phone check": delete it afterwards if you like.</p>
        <button type="button" className="btn btn-primary btn-block pc-btn" onClick={() => void testPasskey()} disabled={pkBusy !== null} aria-busy={pkBusy !== null}>
          {pkBusy ? <Busy label={pkBusy} /> : (<><KeyIcon size={18} />Test passkey</>)}
        </button>
        {made && (
          <div className="stack-8">
            <div className="grid-2">
              <button type="button" className="btn btn-secondary btn-block pc-btn" onClick={() => void sign(made, 0)} disabled={pkBusy !== null}>Sign again</button>
              <button type="button" className="btn btn-secondary btn-block pc-btn" onClick={() => void sign(made, PAUSE_MS)} disabled={pkBusy !== null}>Sign after a pause</button>
            </div>
            <p className="caption">About half of signatures have a high s, so sign a few times to see one. Some browsers only allow a passkey prompt right after a tap. The real app asks a moment after you tap, once it has talked to the server: the pause imitates that.</p>
          </div>
        )}
        {passkeyLines && <Lines lines={passkeyLines} />}
      </section>

      <section className="panel stack-12" aria-labelledby="pc-camera">
        <h2 id="pc-camera" className="section-heading">3. Test camera</h2>
        <p className="small">Opens the camera, shows the picture, takes one frame and switches the camera off. The frame is not saved or sent.</p>
        {cam.on ? (
          <div className="stack-12">
            <video ref={cam.videoRef} className="photo" autoPlay playsInline muted aria-label="Camera preview" onClick={cam.tap} />
            {!cam.ready && <p className="caption" role="status">{cam.needsTap ? "Tap the picture to start the camera preview." : "Starting the camera…"}</p>}
            <button type="button" className="btn btn-primary btn-block pc-btn" onClick={() => void takeFrame()} disabled={!cam.ready}>
              <CameraIcon size={18} />
              Take one frame
            </button>
            <button type="button" className="btn btn-ghost btn-block" onClick={cam.stop}>Stop the camera</button>
          </div>
        ) : (
          <button type="button" className="btn btn-primary btn-block pc-btn" onClick={() => void openCamera()}>
            <CameraIcon size={18} />
            Test camera
          </button>
        )}
        {cam.notice && !cam.on && <Notice kind="info">{cam.notice}</Notice>}
        {thumb && !cam.on && <img className="photo" style={{ maxWidth: 240 }} src={thumb} alt="The frame the camera test took" />}
        {camLines && <Lines lines={camLines} />}
      </section>

      <section className="panel stack-12" aria-labelledby="pc-location">
        <h2 id="pc-location" className="section-heading">4. Test location</h2>
        <p className="small">Asks the phone where it is, with high accuracy, and says how long that took. Landed does not use location yet. This is a check for a later feature.</p>
        <button type="button" className="btn btn-primary btn-block pc-btn" onClick={() => void testLocation()} disabled={locBusy} aria-busy={locBusy}>
          {locBusy ? <Busy label="Finding the location…" /> : "Test location"}
        </button>
        {locLines && <Lines lines={locLines} />}
      </section>

      <p className="caption">Testnet demo. Nothing on this page is a real payment or a real check.</p>
    </div>
  );
}

export default PhoneCheck;
