export type MobileNetwork = 'mtn' | 'airtel';

export interface ParsedUgPhone {
  /** Local 10-digit format when complete, e.g. "0772123456" */
  local: string;
  /** International digits without plus, e.g. "256772123456" */
  intl: string;
  /** Human-friendly display format, e.g. "0772 123 456" */
  display: string;
  /** Auto-detected Ugandan mobile network */
  network: MobileNetwork | null;
  networkLabel: string | null;
  /** True when the number is a valid 10-digit Ugandan mobile number */
  isValid: boolean;
}

const MTN_PREFIXES = ['077', '078', '076', '079', '039'];
const AIRTEL_PREFIXES = ['075', '070', '074'];

export function detectUgNetwork(localDigits: string): MobileNetwork | null {
  if (localDigits.length < 3) return null;
  const p3 = localDigits.slice(0, 3);
  if (MTN_PREFIXES.includes(p3)) return 'mtn';
  if (AIRTEL_PREFIXES.includes(p3)) return 'airtel';
  return null;
}

export function formatUgDisplay(localDigits: string): string {
  if (localDigits.length <= 4) return localDigits;
  if (localDigits.length <= 7) return `${localDigits.slice(0, 4)} ${localDigits.slice(4)}`;
  return `${localDigits.slice(0, 4)} ${localDigits.slice(4, 7)} ${localDigits.slice(7, 10)}`;
}

export function parseUgPhone(input: string): ParsedUgPhone {
  const digits = (input || '').replace(/\D/g, '');
  let local = digits;

  if (digits.startsWith('256')) {
    const rest = digits.slice(3);
    local = rest.startsWith('0') ? rest : `0${rest}`;
  } else if (digits.length > 0 && !digits.startsWith('0') && (digits.startsWith('7') || digits.startsWith('3'))) {
    local = `0${digits}`;
  }

  local = local.slice(0, 10);
  const network = detectUgNetwork(local);
  const networkLabel = network === 'mtn' ? 'MTN MoMo' : network === 'airtel' ? 'Airtel Money' : null;
  const isValid = /^0(7[0456789]|39)\d{7}$/.test(local);
  const intl = local.startsWith('0') && local.length >= 2 ? `256${local.slice(1)}` : digits;

  return {
    local,
    intl,
    display: formatUgDisplay(local),
    network,
    networkLabel,
    isValid,
  };
}
