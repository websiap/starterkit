/** @jsxImportSource react */
import { useEffect, useState } from "react";
import { Clock } from "lucide-react";

interface CountdownTimerProps {
  initialSeconds: number;
  onComplete?: () => void;
}

export const CountdownTimer = ({ initialSeconds, onComplete }: CountdownTimerProps) => {
  const [seconds, setSeconds] = useState(initialSeconds);

  useEffect(() => {
    const deadline = Date.now() + Math.max(0, initialSeconds) * 1000;
    const update = () => setSeconds(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [initialSeconds]);

  useEffect(() => {
    if (seconds <= 0) onComplete?.();
  }, [seconds, onComplete]);

  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;

  return (
    <div className={`flex items-center gap-2 text-base font-medium ${seconds <= 60 ? "text-destructive" : "text-muted-foreground"}`}>
      <Clock className="w-5 h-5" />
      <span>
        Selesaikan dalam:{" "}
        <span className="font-bold tabular-nums">
          {String(minutes).padStart(2, "0")}:{String(remainingSeconds).padStart(2, "0")}
        </span>
      </span>
    </div>
  );
};
