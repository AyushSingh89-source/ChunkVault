import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
export default function StorageChart({
  chart,
}: {
  chart: { key: string; MiB: number }[];
}) {
  return (
    <ResponsiveContainer width="100%" height={300}>
      <BarChart data={chart}>
        <XAxis dataKey="key" />
        <YAxis />
        <Tooltip />
        <Bar dataKey="MiB" fill="#376bed" radius={7} />
      </BarChart>
    </ResponsiveContainer>
  );
}
