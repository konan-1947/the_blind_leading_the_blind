// tbltb: type stub. The OMP engine runs in core's AI CLI host; terminalTypes.ts only names this type.
export interface TspSnapshot {
  sf: string | null;
  nodes: Record<string, unknown>;
  focus: string | null;
  blobs: Record<string, { mime: string; data: string }>;
}
