import { sha } from "./io";
export type NodeInfo = {
  id: string;
  status: string;
  stats: { capacity: number; used: number; free: number };
};
export const point = (s: string) => parseInt(sha(s).slice(0, 12), 16) / 2 ** 48;
export function ring(nodes: NodeInfo[], bytes = 0) {
  return nodes
    .filter(
      (n) =>
        n.status === "active" &&
        n.stats.free >= bytes &&
        n.stats.used + bytes <=
          n.stats.capacity * Number(process.env.THRESHOLD || 0.85),
    )
    .flatMap((n) =>
      Array.from({ length: 128 }, (_, i) => ({
        id: n.id,
        x: point(n.id + ":" + i),
      })),
    )
    .sort((a, b) => a.x - b.x);
}
export function place(nodes: NodeInfo[], key: string, bytes: number, n = 2) {
  const r = ring(nodes, bytes),
    x = point(key),
    i = r.findIndex((v) => v.x >= x),
    off = i < 0 ? 0 : i;
  return [
    ...new Set([...r.slice(off), ...r.slice(0, off)].map((v) => v.id)),
  ].slice(0, n);
}
export const statusSQL = `select *,case when mode in ('removed','offline') or beat<now()-make_interval(secs=>$1) then 'unavailable' when mode!='active' then mode when beat<now()-make_interval(secs=>$1/2.0) then 'degraded' else 'active' end status from nodes order by id`;
export const timeout = Number(process.env.TIMEOUT || 30);
