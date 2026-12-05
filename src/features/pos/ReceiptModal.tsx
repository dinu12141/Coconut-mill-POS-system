import { useEffect, useMemo, useRef, useState } from "react";
import { Printer, Terminal } from "lucide-react";
import { ReceiptSheet, type ReceiptTarget } from "@/components/pos/ReceiptSheet";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { buildEscPosPayload, triggerIsolatedPrint } from "@/lib/escpos";
import { useMillStore } from "@/store/millStore";

export type { ReceiptTarget };

interface ReceiptModalProps {
  target: ReceiptTarget | null;
  autoPrint?: boolean;
  onClose: () => void;
}

export function ReceiptModal({
  target,
  autoPrint = false,
  onClose,
}: ReceiptModalProps) {
  const { state, markReceiptReprint } = useMillStore();
  const [showEscPos, setShowEscPos] = useState(false);
  const autoPrintedIdRef = useRef<string | null>(null);

  const escPos = useMemo(
    () => (target ? buildEscPosPayload(target, state.hardware) : null),
    [target, state.hardware]
  );

  useEffect(() => {
    if (!target) {
      autoPrintedIdRef.current = null;
      return;
    }

    let autoTimer: number | undefined;
    if (autoPrint && autoPrintedIdRef.current !== target.bill.id) {
      autoPrintedIdRef.current = target.bill.id;
      autoTimer = window.setTimeout(() => {
        triggerIsolatedPrint("receipt");
      }, 90);
    }

    // Defer manual Enter listener so the Enter key that opened/confirmed the bill never double-fires print
    let active = false;
    const armTimer = window.setTimeout(() => {
      active = true;
    }, 280);

    const onKeyDown = (e: KeyboardEvent) => {
      if (!active || e.repeat) return;
      if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        if (target.kind === "sale" && target.isReprint) {
          markReceiptReprint(target.bill.id);
        }
        triggerIsolatedPrint("receipt");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      if (autoTimer !== undefined) window.clearTimeout(autoTimer);
      window.clearTimeout(armTimer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [target, autoPrint, markReceiptReprint]);

  if (!target) return null;

  const is58mm = state.hardware.printerWidth === "58 mm Thermal";

  const handlePrint = () => {
    if (target.kind === "sale" && target.isReprint) {
      markReceiptReprint(target.bill.id);
    }
    triggerIsolatedPrint("receipt");
  };

  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      title={`19 · Receipt Preview (${state.hardware.printerWidth})`}
      subtitle={
        target.isReprint
          ? "Reprint mode — stock and revenue are never modified."
          : `Ready for ${state.hardware.printerWidth} POS printer.`
      }
      size="sm"
    >
      <div className="space-y-4">
        <ReceiptSheet target={target} hardware={state.hardware} printable />

        {showEscPos && escPos && (
          <div className="rounded-xl bg-forest-950 text-[#D7E6DB] p-3 text-[10.5px] font-mono overflow-x-auto space-y-1.5">
            <div className="flex items-center justify-between text-[#9BB4A7]">
              <span>ESC/POS Command Buffer</span>
              <span>{escPos.bytes.length} bytes</span>
            </div>
            <pre className="whitespace-pre-wrap leading-snug">
              {escPos.previewText}
            </pre>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => setShowEscPos((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-muted hover:text-ink cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>{showEscPos ? "Hide ESC/POS" : "ESC/POS"}</span>
          </button>

          <div className="flex items-center gap-2">
            <Button variant="outline" size="md" onClick={onClose}>
              Close
            </Button>
            <Button variant="primary" size="md" onClick={handlePrint} autoFocus>
              <Printer className="w-4 h-4" />
              <span>
                {target.isReprint
                  ? "Reprint receipt (Enter)"
                  : `Print ${is58mm ? "58 mm" : "80 mm"} (Enter)`}
              </span>
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
