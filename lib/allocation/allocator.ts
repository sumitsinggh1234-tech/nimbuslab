import { system as s } from "../config/systemParameters.js";
export type Host = {
  id: string;
  status: string;
  used_cpu: number;
  used_ram: number;
};
export function allocate(
  hosts: Host[],
  cpu: number,
  ram: number,
  policy: string = s.policies[0],
) {
  const online = hosts.filter((h) => h.status === "Online");
  const eligible = online.filter(
    (h) => s.cpu - h.used_cpu >= cpu && s.ram - h.used_ram >= ram,
  );
  const score = (h: Host) =>
    (s.cpu - h.used_cpu - cpu) / s.cpu + (s.ram - h.used_ram - ram) / s.ram;
  const host = eligible.sort(
    (a, b) =>
      (policy === s.policies[0] ? score(a) - score(b) : 0) ||
      a.id.localeCompare(b.id),
  )[0];
  const reason = host
    ? policy +
      " selected " +
      host.id +
      " with " +
      (s.cpu - host.used_cpu - cpu) +
      " vCPU and " +
      (s.ram - host.used_ram - ram) +
      " GB remaining."
    : !online.length
      ? "No online hosts."
      : !online.some((h) => s.cpu - h.used_cpu >= cpu)
        ? "No host has " + cpu + " free vCPU."
        : !online.some((h) => s.ram - h.used_ram >= ram)
          ? "No host has " + ram + " GB free RAM."
          : "No single online host has both requested resources.";
  return { host, reason };
}
