"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { Camera, CameraOff } from "lucide-react";

// Rear camera + jsQR, so scanning works in any modern mobile browser (including iOS Safari).
// The same code is reported at most once every few seconds to avoid double scans.
export default function QrScanner({ onDetect, paused }: { onDetect: (text: string) => void; paused?: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameRef = useRef<number>(0);
  const lastRef = useRef<{ text: string; at: number }>({ text: "", at: 0 });
  const pausedRef = useRef(paused);
  const onDetectRef = useRef(onDetect);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");

  // The animation loop outlives renders; read the latest props through refs.
  pausedRef.current = paused;
  onDetectRef.current = onDetect;

  const stop = useCallback(() => {
    cancelAnimationFrame(frameRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setRunning(false);
  }, []);

  useEffect(() => stop, [stop]);

  async function start() {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      streamRef.current = stream;
      const video = videoRef.current!;
      video.srcObject = stream;
      await video.play();
      setRunning(true);
      tick();
    } catch {
      setError("Camera unavailable. Allow camera access for this site, or type the code below.");
    }
  }

  function tick() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !streamRef.current) return;
    if (video.readyState === video.HAVE_ENOUGH_DATA && !pausedRef.current) {
      // Downscale for speed; QR codes on a phone screen decode fine at this size.
      const scale = Math.min(1, 640 / video.videoWidth);
      canvas.width = Math.floor(video.videoWidth * scale);
      canvas.height = Math.floor(video.videoHeight * scale);
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(image.data, image.width, image.height, { inversionAttempts: "dontInvert" });
      const now = Date.now();
      if (code?.data && (code.data !== lastRef.current.text || now - lastRef.current.at > 4000)) {
        lastRef.current = { text: code.data, at: now };
        onDetectRef.current(code.data);
      }
    }
    frameRef.current = requestAnimationFrame(tick);
  }

  return (
    <div className="scanner">
      <div className={`scanner-view ${running ? "on" : ""}`}>
        <video ref={videoRef} playsInline muted />
        <canvas ref={canvasRef} hidden />
        {running && <div className="scanner-frame" aria-hidden />}
        {!running && (
          <button type="button" className="premium-button" onClick={start}>
            <Camera size={18} /> Start camera
          </button>
        )}
      </div>
      {running && (
        <button type="button" className="text-button" style={{ color: "#743b42", marginLeft: 0 }} onClick={stop}>
          <CameraOff size={14} /> Stop camera
        </button>
      )}
      {error && <p className="small" style={{ color: "#a03434" }}>{error}</p>}
    </div>
  );
}
