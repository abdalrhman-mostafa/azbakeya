"use client";

import { useEffect, useRef, useState } from "react";
import { Modal } from "@/components/Modal";
import { SpinnerIcon } from "@/components/icons";
import { cx, field, label, pill, pillBase, pillSize } from "@/lib/ui";

/** ISBN-13 (or ISBN-10) with a valid check digit, or null. */
export function normaliseIsbn(raw: string): string | null {
  const digits = raw.replace(/[^0-9Xx]/g, "").toUpperCase();

  if (digits.length === 13) {
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += Number(digits[i]) * (i % 2 === 0 ? 1 : 3);
    return (10 - (sum % 10)) % 10 === Number(digits[12]) ? digits : null;
  }

  if (digits.length === 10) {
    let sum = 0;
    for (let i = 0; i < 10; i++) {
      const value = digits[i] === "X" ? 10 : Number(digits[i]);
      if (Number.isNaN(value)) return null;
      sum += value * (10 - i);
    }
    return sum % 11 === 0 ? digits : null;
  }

  return null;
}

interface ScannerControls {
  stop: () => void;
}

/**
 * The camera scanner for the sell flow. It reads the EAN-13 barcode on the back cover, checks the
 * ISBN check digit, and hands the number back. If the camera cannot start (no permission, no
 * camera, or a desktop with none) it says so and offers the typed ISBN instead - it never pretends
 * a scan happened.
 */
export function IsbnScanner({
  open,
  onClose,
  onDetected,
}: {
  open: boolean;
  onClose: () => void;
  onDetected: (isbn: string) => void;
}) {
  // The dialog below holds the camera and its status, and it is mounted only while the scanner is
  // open: opening it again starts from a fresh "starting" status and no leftover message.
  if (!open) return null;

  return <IsbnScannerDialog onClose={onClose} onDetected={onDetected} />;
}

function IsbnScannerDialog({
  onClose,
  onDetected,
}: {
  onClose: () => void;
  onDetected: (isbn: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<ScannerControls | null>(null);
  const [status, setStatus] = useState<"starting" | "scanning" | "error">("starting");
  const [message, setMessage] = useState<string | null>(null);
  const [manual, setManual] = useState("");

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        const reader = new BrowserMultiFormatReader();

        // Prefer the rear camera on a phone; on a laptop the only one is fine.
        const devices = await BrowserMultiFormatReader.listVideoInputDevices().catch(() => []);
        const back =
          devices.find((device) => /back|rear|environment/i.test(device.label)) ??
          devices[devices.length - 1];

        if (cancelled || !videoRef.current) return;

        let controls: ScannerControls | null = null;
        controls = await reader.decodeFromVideoDevice(
          back?.deviceId,
          videoRef.current,
          (result) => {
            if (!result) return;
            const isbn = normaliseIsbn(result.getText());
            if (!isbn) {
              setMessage("That barcode is not a book ISBN. Aim at the barcode on the back cover.");
              return;
            }
            controls?.stop();
            controlsRef.current = null;
            onDetected(isbn);
          },
        );

        if (cancelled) {
          controls.stop();
          return;
        }
        controlsRef.current = controls;
        setStatus("scanning");
      } catch {
        if (cancelled) return;
        setStatus("error");
        setMessage(
          "The camera did not start. Allow camera access and try again, or type the ISBN below.",
        );
      }
    })();

    return () => {
      cancelled = true;
      controlsRef.current?.stop();
      controlsRef.current = null;
    };
  }, [onDetected]);

  function submitManual() {
    const isbn = normaliseIsbn(manual);
    if (!isbn) {
      setMessage("That is not a valid ISBN. It has 13 digits (or 10, ending in X).");
      return;
    }
    onClose();
    onDetected(isbn);
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Scan the ISBN barcode"
      description="Point the camera at the barcode on the back cover. The number is read on this device."
      size="md"
    >
      <div className="space-y-4">
        <div className="relative overflow-hidden border border-rule bg-brown">
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <video
            ref={videoRef}
            muted
            playsInline
            className="h-56 w-full object-cover"
            aria-label="Camera preview for the ISBN barcode"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-8 top-1/2 h-px -translate-y-1/2 bg-brass/80"
          />
          {status === "starting" && (
            <p className="absolute inset-0 flex items-center justify-center gap-2 text-[12px] text-cream-2">
              <SpinnerIcon size={15} className="animate-spin" />
              Starting the camera…
            </p>
          )}
        </div>

        {status === "scanning" && !message && (
          <p className="text-[12.5px] text-taupe">
            Hold the barcode inside the frame. Scanning happens here, nothing is uploaded.
          </p>
        )}

        {message && (
          <p role="alert" className="text-[12.5px] font-medium text-coral">
            {message}
          </p>
        )}

        <div className="border-t border-rule pt-4">
          <label htmlFor="scan-manual" className={label}>
            Or type the ISBN
          </label>
          <div className="flex gap-2">
            <input
              id="scan-manual"
              name="manualIsbn"
              inputMode="numeric"
              value={manual}
              onChange={(event) => setManual(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  submitManual();
                }
              }}
              className={cx(field, "tabular-nums")}
              placeholder="9780062315007"
            />
            <button
              type="button"
              onClick={submitManual}
              className={cx(pillBase, pillSize.md, pill.lavender, "shrink-0")}
            >
              Use ISBN
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={cx(pillBase, pillSize.md, pill.oatmeal, "mt-3 w-full")}
          >
            Cancel
          </button>
        </div>
      </div>
    </Modal>
  );
}
