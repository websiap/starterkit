/** @jsxImportSource react */
/**
 * Calm success mark — a Dakwah Blue circle with a green check.
 * No bounce-in, no decorative ping rings. The check draws once
 * (functional motion); reduced-motion renders it instantly.
 */
export const SuccessCheckmark = () => {
  return (
    <span
      className="relative flex h-24 w-24 items-center justify-center rounded-full bg-secondary"
      aria-hidden="true"
    >
      <span className="flex h-20 w-20 items-center justify-center rounded-full bg-primary">
        <svg
          className="h-10 w-10 text-primary-foreground"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path
            d="M5 12l5 5L19 7"
            className="animate-[checkmark_0.4s_ease-out_0.1s_forwards]"
            style={{
              strokeDasharray: 100,
              strokeDashoffset: 100,
            }}
          />
        </svg>
      </span>
    </span>
  );
};
