import s from "./auth.module.css";

export default function Brand() {
  return (
    <span className={s.brand}>
      <svg
        aria-hidden="true"
        width="34"
        height="34"
        viewBox="0 0 34 34"
        fill="none"
      >
        <rect width="34" height="34" rx="9" fill="#08786b" />
        <path
          d="M7 24V10l20 14V10M7 10l10 7 10-7M7 24l10-7 10 7"
          stroke="#fff"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="17" cy="17" r="2.5" fill="#fff" />
      </svg>
      Nexus<span>Workforce</span>
    </span>
  );
}
