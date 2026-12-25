import http from "k6/http";
import { check, sleep } from "k6";
export const options = {
  vus: 3,
  duration: "15s",
  thresholds: { checks: ["rate==1"] },
};
export default function () {
  const result = http.get("http://web/api/ready");
  check(result, { ready: (r) => r.status === 200 });
  sleep(0.2);
}
