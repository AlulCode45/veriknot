export type OutputPortId = 'pass' | 'fail' | 'always';

export interface PortDef {
  id: OutputPortId;
  label: string;
  topPx: number;
  colorVar: string;
}

/** Shared exact pixel offsets for output handles and outside labels so they never misalign. */
export const INPUT_PORT_TOP_PX = 52;

export const OUTPUT_PORTS: PortDef[] = [
  { id: 'pass', label: 'pass', topPx: 24, colorVar: 'var(--pass)' },
  { id: 'fail', label: 'fail', topPx: 52, colorVar: 'var(--fail)' },
  { id: 'always', label: 'always', topPx: 80, colorVar: 'var(--text-faint)' },
];

export function getPortColor(port: string): string {
  switch (port) {
    case 'fail':
      return 'var(--fail-strong)';
    case 'always':
      return 'var(--port-always)';
    default:
      return 'var(--pass-strong)';
  }
}
