import type { SVGProps } from 'react';
import type { NodeTypeId } from '../../lib/nodeMeta';

type GlyphProps = SVGProps<SVGSVGElement>;

export function VeriKnotMark(props: GlyphProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      width={32}
      height={32}
      aria-hidden="true"
      {...props}
    >
      <rect x="1" y="1" width="30" height="30" rx="7" fill="var(--accent)" />
      <path
        d="M7.5 8.5 14.2 20.7M24.5 8.5 17.8 20.7M7.5 23.5 14.2 11.3M24.5 23.5 17.8 11.3"
        fill="none"
        stroke="var(--accent)"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M7.5 8.5 14.2 20.7M24.5 8.5 17.8 20.7M7.5 23.5 14.2 11.3M24.5 23.5 17.8 11.3"
        fill="none"
        stroke="var(--accent-fg)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="7.5" cy="8.5" r="2" fill="var(--accent-fg)" />
      <circle cx="24.5" cy="8.5" r="2" fill="var(--accent-fg)" />
      <circle cx="7.5" cy="23.5" r="2" fill="var(--accent-fg)" />
      <circle cx="24.5" cy="23.5" r="2" fill="var(--accent-fg)" />
    </svg>
  );
}

export function StepGlyph({ type, ...props }: GlyphProps & { type: NodeTypeId }) {
  let shape;
  switch (type) {
    case 'arrange':
      shape = (
        <>
          <path d="M8 6.5h11M8 12h11M8 17.5h11" />
          <circle cx="5" cy="6.5" r="1" fill="currentColor" stroke="none" />
          <circle cx="5" cy="12" r="1" fill="currentColor" stroke="none" />
          <circle cx="5" cy="17.5" r="1" fill="currentColor" stroke="none" />
        </>
      );
      break;
    case 'delay':
      shape = (
        <>
          <circle cx="12" cy="12.5" r="8" />
          <path d="M12 8v4.5l3 1.8M9 2.5h6" />
        </>
      );
      break;
    case 'subflow':
      shape = (
        <>
          <path d="M4 7h5a3 3 0 0 1 3 3v4a3 3 0 0 0 3 3h5" />
          <path d="m17 14 3 3-3 3M4 17h3" />
          <circle cx="4" cy="7" r="1.5" />
          <circle cx="4" cy="17" r="1.5" />
        </>
      );
      break;
    case 'http_act':
      shape = (
        <>
          <path d="M3 12h11m-4-4 4 4-4 4" />
          <rect x="16.5" y="6.5" width="5" height="11" rx="1" />
          <path d="M18 10h2M18 13h2" />
        </>
      );
      break;
    case 'cli_act':
      shape = (
        <>
          <rect x="3.5" y="5" width="17" height="14" rx="2" />
          <path d="m7 10 2.5 2L7 14m5.5 0H16" />
        </>
      );
      break;
    case 'adapter_act':
      shape = (
        <>
          <path d="m4.5 7 1.5 1.5L8.5 6M11 7h8.5M4.5 13l1.5 1.5L8.5 12M11 13h8.5M4.5 19l1.5 1.5L8.5 18M11 19h8.5" />
        </>
      );
      break;
    case 'graphql_act':
      shape = (
        <>
          <path d="m7 7 10 0 3 9-8 4-8-4 3-9ZM7 7l5 13m5-13-5 13m8-4L7 7m13 9L4 16" />
          <circle cx="7" cy="7" r="1.5" />
          <circle cx="17" cy="7" r="1.5" />
          <circle cx="20" cy="16" r="1.5" />
          <circle cx="12" cy="20" r="1.5" />
          <circle cx="4" cy="16" r="1.5" />
        </>
      );
      break;
    case 'ws_act':
      shape = (
        <>
          <circle cx="5" cy="12" r="2" />
          <circle cx="19" cy="12" r="2" />
          <path d="M7.5 9.5h8l-2.5-2.5m2.5 2.5L13 12M16.5 14.5h-8L11 17m-2.5-2.5L11 12" />
        </>
      );
      break;
    case 'browser_act':
      shape = (
        <>
          <rect x="3" y="4.5" width="18" height="15" rx="2" />
          <path d="M3 9h18M6.5 6.8h.1m3 0h.1M7 12.5h4v4H7zm7 0h3m-3 3h3" />
        </>
      );
      break;
    case 'tcp_act':
      shape = (
        <>
          <path d="M5 7h14M5 17h14M8 7v10m8-10v10" />
          <circle cx="5" cy="7" r="1.5" />
          <circle cx="19" cy="7" r="1.5" />
          <circle cx="5" cy="17" r="1.5" />
          <circle cx="19" cy="17" r="1.5" />
        </>
      );
      break;
    case 'dns_act':
      shape = (
        <>
          <path d="M12 5v5m0 0H6v4m6-4h6v4m-12 0v5m12-5v5" />
          <circle cx="12" cy="4" r="2" />
          <circle cx="6" cy="16" r="2" />
          <circle cx="18" cy="16" r="2" />
          <circle cx="6" cy="21" r="1" />
          <circle cx="18" cy="21" r="1" />
        </>
      );
      break;
    case 'tls_act':
      shape = (
        <>
          <path d="M12 3 19 6v5c0 4.5-2.8 7.7-7 10-4.2-2.3-7-5.5-7-10V6l7-3Z" />
          <path d="m9 12 2 2 4-4" />
        </>
      );
      break;
    case 'assert':
      shape = (
        <>
          <path d="M8 4H5v3m11-3h3v3M5 17v3h3m11-3v3h-3" />
          <path d="m8.5 12 2.3 2.3 4.8-5" />
        </>
      );
      break;
  }

  return (
    <svg
      viewBox="0 0 24 24"
      width={24}
      height={24}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {shape}
    </svg>
  );
}

export function StatusGlyph({
  status,
  ...props
}: GlyphProps & { status: 'passed' | 'failed' | 'degraded' | 'unknown' | 'info' }) {
  let shape;
  switch (status) {
    case 'passed':
      shape = (
        <>
          <circle cx="12" cy="12" r="8.5" />
          <path d="m8.5 12 2.2 2.2 4.8-4.8" />
        </>
      );
      break;
    case 'failed':
      shape = (
        <>
          <circle cx="12" cy="12" r="8.5" />
          <path d="m9 9 6 6m0-6-6 6" />
        </>
      );
      break;
    case 'degraded':
      shape = (
        <>
          <path d="M12 3.5 21 19H3l9-15.5Z" />
          <path d="M12 9v4m0 3h.01" />
        </>
      );
      break;
    case 'unknown':
      shape = (
        <>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M9.7 9a2.4 2.4 0 1 1 4.5 1.2c-.9 1.2-2.2 1.3-2.2 3m0 2.3h.01" />
        </>
      );
      break;
    case 'info':
      shape = (
        <>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 11v5m0-8h.01" />
        </>
      );
      break;
  }

  return (
    <svg
      viewBox="0 0 24 24"
      width={24}
      height={24}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {shape}
    </svg>
  );
}
