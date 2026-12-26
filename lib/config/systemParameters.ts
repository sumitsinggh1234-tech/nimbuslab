export const system = {
  hosts: Array.from({ length: 4 }, (_, i) => ({
    id: "host-" + (i + 1),
    name: "nimbus-node-0" + (i + 1),
  })),
  cores: 16,
  ratio: 1.5,
  ram: 32,
  get cpu() {
    return this.cores * this.ratio;
  },
  policies: ["Best-Fit", "First-Fit"] as const,
  rates: { cpu: 3, ram: 0.5 },
  images: [
    "Ubuntu 24.04 LTS",
    "Debian 12 Bookworm",
    "Windows Server 2022 Datacenter",
    "CentOS Stream 9",
  ],
  idleWatts: 100,
};
export const hourly = (cpu: number, ram: number) =>
  cpu * system.rates.cpu + ram * system.rates.ram;
