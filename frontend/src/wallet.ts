// Small CIP-30 helpers. Wallets inject themselves under window.cardano.
// Addresses come back as hex, so we turn them into bech32 for display.

export type Cip30Api = {
  getNetworkId: () => Promise<number>;
  getUsedAddresses: () => Promise<string[]>;
  getChangeAddress: () => Promise<string>;
};

export type Cip30WalletInfo = {
  name: string;
  icon?: string;
  apiVersion?: string;
  enable: () => Promise<Cip30Api>;
  isEnabled: () => Promise<boolean>;
};


export function listWallets(): Cip30WalletInfo[] {
  const injected = (window as unknown as { cardano?: Record<string, Cip30WalletInfo | undefined> }).cardano;
  if (typeof window === "undefined" || !injected) return [];
  const seen = new Set<string>();
  return Object.values(injected).filter(
    (wallet): wallet is Cip30WalletInfo => {
      if (!wallet || typeof wallet.name !== "string") return false;
      if (typeof wallet.enable !== "function") return false;
      // Some wallets register under two keys. Show each wallet once.
      const key = wallet.name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    },
  );
}

const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

function bech32Polymod(values: number[]): number {
  const generators = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let checksum = 1;
  for (const value of values) {
    const top = checksum >> 25;
    checksum = ((checksum & 0x1ffffff) << 5) ^ value;
    for (let i = 0; i < 5; i += 1) {
      if ((top >> i) & 1) checksum ^= generators[i];
    }
  }
  return checksum;
}

function bech32HrpExpand(hrp: string): number[] {
  const expanded: number[] = [];
  for (let i = 0; i < hrp.length; i += 1) expanded.push(hrp.charCodeAt(i) >> 5);
  expanded.push(0);
  for (let i = 0; i < hrp.length; i += 1) expanded.push(hrp.charCodeAt(i) & 31);
  return expanded;
}

function convertBits(data: number[], fromBits: number, toBits: number, pad: boolean): number[] | null {
  let accumulator = 0;
  let bits = 0;
  const result: number[] = [];
  const maxValue = (1 << toBits) - 1;
  for (const value of data) {
    accumulator = (accumulator << fromBits) | value;
    bits += fromBits;
    while (bits >= toBits) {
      bits -= toBits;
      result.push((accumulator >> bits) & maxValue);
    }
  }
  if (pad) {
    if (bits > 0) result.push((accumulator << (toBits - bits)) & maxValue);
  } else if (bits >= fromBits || ((accumulator << (toBits - bits)) & maxValue) !== 0) {
    return null;
  }
  return result;
}

export function bech32Encode(hrp: string, bytes: number[]): string {
  const data = convertBits(bytes, 8, 5, true) ?? [];
  const values = [...bech32HrpExpand(hrp), ...data, 0, 0, 0, 0, 0, 0];
  const polymod = bech32Polymod(values) ^ 1;
  const checksum: number[] = [];
  for (let i = 0; i < 6; i += 1) checksum.push((polymod >> (5 * (5 - i))) & 31);
  const combined = [...data, ...checksum];
  return hrp + "1" + combined.map((value) => BECH32_CHARSET[value]).join("");
}

export function isValidTestnetAddress(address: string): boolean {
  const trimmed = address.trim();
  if (!trimmed.startsWith("addr_test1")) return false;
  const separator = trimmed.lastIndexOf("1");
  if (separator < 1) return false;
  const hrp = trimmed.slice(0, separator);
  if (hrp !== "addr_test") return false;
  const dataPart = trimmed.slice(separator + 1);
  if (dataPart.length < 20) return false;
  const values: number[] = [];
  for (const char of dataPart) {
    const index = BECH32_CHARSET.indexOf(char);
    if (index === -1) return false;
    values.push(index);
  }
  if (bech32Polymod([...bech32HrpExpand(hrp), ...values]) !== 1) return false;
  // Decoded payload must be a real payment address: 29 bytes enterprise
  // or 57 bytes base, first byte a payment address header for testnet.
  const bytes = convertBits(values.slice(0, -6), 5, 8, false);
  if (!bytes || (bytes.length !== 29 && bytes.length !== 57)) return false;
  const header = bytes[0];
  return header % 16 === 0 && header >> 4 <= 7;
}

export function hexAddressToBech32(hex: string, networkId: number): string {
  const trimmed = hex.trim();
  if (trimmed.startsWith("addr")) return trimmed;
  if (!/^[0-9a-fA-F]+$/.test(trimmed) || trimmed.length % 2 !== 0) return trimmed;
  const bytes: number[] = [];
  for (let i = 0; i < trimmed.length; i += 2) {
    bytes.push(parseInt(trimmed.slice(i, i + 2), 16));
  }
  return bech32Encode(networkId === 0 ? "addr_test" : "addr", bytes);
}

export function shortAddress(address: string): string {
  if (address.length <= 24) return address;
  return `${address.slice(0, 14)}...${address.slice(-8)}`;
}
