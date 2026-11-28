import { useEffect, useRef, useState } from "react";
import { say } from "../text";

/** Finds a QR code in a video frame, giving its text */
type Detect = (video: HTMLVideoElement) => Promise<string | undefined>;

/** The browser's own barcode detector, where there is one (not in lib.dom's types yet) */
type BarcodeDetectorClass = {
  new (opts: { formats: string[] }): {
    detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
  };
  getSupportedFormats: () => Promise<string[]>;
};

/**
 * The browser's barcode detector (Chrome on Android and macOS), or else jsQR, which works
 * everywhere and is only downloaded when a scanner opens
 */
async function detector(): Promise<Detect> {
  const Native = (globalThis as { BarcodeDetector?: BarcodeDetectorClass })
    .BarcodeDetector;
  if (Native && (await Native.getSupportedFormats()).includes("qr_code")) {
    const native = new Native({ formats: ["qr_code"] });
    return async (video) => (await native.detect(video))[0]?.rawValue;
  }
  const { default: jsQR } = await import("jsqr");
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  return async (video) => {
    if (!context || !video.videoWidth) {
      return undefined;
    }
    // big enough for a dense code, small enough to read a few times a second
    const scale = Math.min(1, 960 / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    return (
      jsQR(image.data, image.width, image.height, {
        inversionAttempts: "dontInvert",
      })?.data ?? undefined
    );
  };
}

/**
 * Reads a QR code with the camera (the one facing away, on a phone), e.g. a player's reply
 * shown on their phone, for the host to connect without pasting anything
 */
export function QrScanner({
  onScan,
  onClose,
  hint,
}: {
  /** The code's text; return false to keep scanning (e.g. it wasn't the code wanted) */
  onScan: (text: string) => boolean;
  onClose: () => void;
  hint: string;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string>();
  const [wrong, setWrong] = useState(false);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError(say(isSecureContext ? "scan.noCamera" : "scan.insecure"));
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
          audio: false,
        });
      } catch (e) {
        setError(say("scan.denied", { error: (e as Error).message }));
        return;
      }
      if (stopped) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const v = video.current;
      if (!v) {
        return;
      }
      v.srcObject = stream;
      await v.play().catch(() => {});
      const detect = await detector();
      let last = "";
      const tick = async () => {
        if (stopped) {
          return;
        }
        try {
          const text = await detect(v);
          if (text && text !== last) {
            last = text;
            if (onScanRef.current(text)) {
              return;
            }
            setWrong(true);
          }
        } catch {
          // a frame that couldn't be read: try the next
        }
        timer = setTimeout(() => void tick(), 150);
      };
      void tick();
    })();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="overlay scanner-overlay">
      <section className="card scanner" aria-label={say("scan.title")}>
        <h2>{say("scan.title")}</h2>
        {error ? (
          <p className="form-error">{error}</p>
        ) : (
          <>
            <video ref={video} className="scanner-video" muted playsInline />
            <p className="hint">{hint}</p>
            {wrong && <p className="form-error">{say("scan.notACode")}</p>}
          </>
        )}
        <div className="form-actions">
          <button type="button" className="text-button" onClick={onClose}>
            {say("scan.cancel")}
          </button>
        </div>
      </section>
    </div>
  );
}
