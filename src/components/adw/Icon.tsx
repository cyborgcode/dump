import type { SVGProps } from "react";

/** Symbolic icons drawn on a 16×16 grid in the style of GNOME's symbolic icon set. */
const paths: Record<string, React.ReactNode> = {
  record: <circle cx="8" cy="8" r="6" fill="currentColor" />,
  stop: <rect x="3" y="3" width="10" height="10" rx="2" fill="currentColor" />,
  pause: (
    <>
      <rect x="3.5" y="2.5" width="3" height="11" rx="1" fill="currentColor" />
      <rect x="9.5" y="2.5" width="3" height="11" rx="1" fill="currentColor" />
    </>
  ),
  play: <path d="M4.5 2.6v10.8c0 .8.9 1.2 1.5.8l8-5.4a1 1 0 0 0 0-1.6L6 1.8c-.6-.4-1.5 0-1.5.8z" fill="currentColor" />,
  add: <path d="M8 2.5v11M2.5 8h11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />,
  folder: (
    <path
      d="M1.5 4A1.5 1.5 0 0 1 3 2.5h3.2l1.6 1.6H13A1.5 1.5 0 0 1 14.5 5.6v6.9A1.5 1.5 0 0 1 13 14H3a1.5 1.5 0 0 1-1.5-1.5z"
      fill="currentColor"
    />
  ),
  "folder-new": (
    <>
      <path
        d="M1.5 4A1.5 1.5 0 0 1 3 2.5h3.2l1.6 1.6H13A1.5 1.5 0 0 1 14.5 5.6V8h-1.6A3.4 3.4 0 0 0 9.6 14H3a1.5 1.5 0 0 1-1.5-1.5z"
        fill="currentColor"
      />
      <path d="M13 9.5v5M10.5 12h5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </>
  ),
  document: (
    <>
      <path
        d="M3.5 1.5h5.6L12.5 5v8.5a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M5.5 8h5M5.5 10.5h5M5.5 5.5h2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </>
  ),
  menu: <path d="M2.5 4h11M2.5 8h11M2.5 12h11" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />,
  more: (
    <>
      <circle cx="8" cy="3.2" r="1.5" fill="currentColor" />
      <circle cx="8" cy="8" r="1.5" fill="currentColor" />
      <circle cx="8" cy="12.8" r="1.5" fill="currentColor" />
    </>
  ),
  back: (
    <path d="M10 2.5L4.5 8l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  ),
  next: (
    <path d="M6 2.5L11.5 8 6 13.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  ),
  expander: <path d="M5 2.5l6 5.5-6 5.5z" fill="currentColor" />,
  search: (
    <>
      <circle cx="6.8" cy="6.8" r="4.3" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M10 10l4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  settings: (
    <path
      fillRule="evenodd"
      d="M6.6 1.5h2.8l.4 1.9c.4.2.8.4 1.1.7l1.9-.6 1.4 2.4-1.5 1.3a4.6 4.6 0 0 1 0 1.6l1.5 1.3-1.4 2.4-1.9-.6c-.3.3-.7.5-1.1.7l-.4 1.9H6.6l-.4-1.9a4.5 4.5 0 0 1-1.1-.7l-1.9.6-1.4-2.4 1.5-1.3a4.6 4.6 0 0 1 0-1.6L1.8 5.9l1.4-2.4 1.9.6c.3-.3.7-.5 1.1-.7zM10 8a2 2 0 1 0-4 0 2 2 0 0 0 4 0z"
      fill="currentColor"
    />
  ),
  cloud: (
    <path
      d="M4.5 13.5a3.5 3.5 0 0 1-.4-7A4.5 4.5 0 0 1 12.8 6a3.8 3.8 0 0 1-.3 7.5z"
      fill="currentColor"
    />
  ),
  sync: (
    <>
      <path d="M13 6.5A5.2 5.2 0 0 0 3.6 4.6M3 9.5a5.2 5.2 0 0 0 9.4 1.9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M13.8 2.3v4.5H9.3zM2.2 13.7V9.2h4.5z" fill="currentColor" />
    </>
  ),
  trash: (
    <>
      <path d="M2.5 4h11M6 4V2.5h4V4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3.8 5.5h8.4l-.7 8a1 1 0 0 1-1 .9H5.5a1 1 0 0 1-1-.9z" fill="currentColor" />
    </>
  ),
  edit: (
    <>
      <path d="M10.6 2.2a1.5 1.5 0 0 1 2.1 0l1.1 1.1a1.5 1.5 0 0 1 0 2.1L6.4 12.8 2.5 13.5l.7-3.9z" fill="currentColor" />
    </>
  ),
  copy: (
    <>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M10.5 3.5V3A1.5 1.5 0 0 0 9 1.5H3A1.5 1.5 0 0 0 1.5 3v6A1.5 1.5 0 0 0 3 10.5h.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </>
  ),
  share: (
    <>
      <path d="M8 1.8v8M4.8 4.8L8 1.6l3.2 3.2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5 7.5H4A1.5 1.5 0 0 0 2.5 9v4A1.5 1.5 0 0 0 4 14.5h8a1.5 1.5 0 0 0 1.5-1.5V9A1.5 1.5 0 0 0 12 7.5h-1" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </>
  ),
  download: (
    <>
      <path d="M8 1.8v8.4M4.8 7.2L8 10.4l3.2-3.2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M2.5 12v1a1.5 1.5 0 0 0 1.5 1.5h8a1.5 1.5 0 0 0 1.5-1.5v-1" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </>
  ),
  check: (
    <path d="M2.8 8.4l3.4 3.4 7-7.2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  ),
  close: <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />,
  microphone: (
    <>
      <rect x="5.2" y="1.5" width="5.6" height="8.5" rx="2.8" fill="currentColor" />
      <path d="M3 7.8a5 5 0 0 0 10 0M8 12.8v1.9M5.5 14.7h5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </>
  ),
  warning: (
    <>
      <path d="M7.1 2.2a1 1 0 0 1 1.8 0l5.8 10.6a1 1 0 0 1-.9 1.5H2.2a1 1 0 0 1-.9-1.5z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M8 6v3.4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="8" cy="11.6" r="1" fill="currentColor" />
    </>
  ),
  refresh: (
    <>
      <path d="M13 8a5 5 0 1 1-1.6-3.7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M13.8 1.8v4.6H9.2z" fill="currentColor" />
    </>
  ),
  notes: (
    <>
      <rect x="2" y="1.5" width="12" height="13" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M5 5h6M5 8h6M5 11h3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </>
  ),
  transcript: (
    <>
      <path d="M2.5 3.5h11M2.5 6.5h11M2.5 9.5h7M2.5 12.5h9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </>
  ),
  upload: (
    <>
      <path d="M8 10.2V2M4.8 5L8 1.8 11.2 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M2.5 12v1a1.5 1.5 0 0 0 1.5 1.5h8a1.5 1.5 0 0 0 1.5-1.5v-1" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </>
  ),
  "audio-file": (
    <>
      <path d="M6 12.5V3.2l7-1.7v9.3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <circle cx="4.2" cy="12.5" r="2" fill="currentColor" />
      <circle cx="11.2" cy="10.8" r="2" fill="currentColor" />
    </>
  ),
  info: (
    <>
      <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 7.2v4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="8" cy="4.8" r="1" fill="currentColor" />
    </>
  ),
  move: (
    <>
      <path
        d="M1.5 4A1.5 1.5 0 0 1 3 2.5h3.2l1.6 1.6H13A1.5 1.5 0 0 1 14.5 5.6v6.9A1.5 1.5 0 0 1 13 14H3a1.5 1.5 0 0 1-1.5-1.5z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path d="M5 9h5.5M8.5 6.8L10.7 9l-2.2 2.2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  "sidebar-show": (
    <>
      <rect x="1.5" y="2.5" width="13" height="11" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M2.2 3.2h3.8v9.6H2.2z" fill="currentColor" />
    </>
  ),
  lock: (
    <>
      <rect x="3" y="7" width="10" height="7.5" rx="1.5" fill="currentColor" />
      <path d="M5 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </>
  ),
  sparkle: (
    <path
      d="M8 1.2l1.4 4 4 1.4-4 1.4L8 12l-1.4-4-4-1.4 4-1.4zM12.8 10.6l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z"
      fill="currentColor"
    />
  ),
  offline: (
    <>
      <path d="M1.5 5.6a9.5 9.5 0 0 1 13 0M3.8 8.2a6.2 6.2 0 0 1 8.4 0M6.1 10.8a3 3 0 0 1 3.8 0" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity=".45" />
      <path d="M2.5 2.5l11 11" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </>
  ),
};

export type IconName = keyof typeof paths;

export function Icon({ name, className, ...rest }: { name: IconName | string } & SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 16 16" className={`icon${className ? ` ${className}` : ""}`} aria-hidden="true" focusable="false" {...rest}>
      {paths[name] ?? null}
    </svg>
  );
}
