// Client-safe. Digits with country code, as wa.me needs them, or null if it isn't a phone number.
// Numbers without a country code are read as Indonesian: 0812… and 812… become 62812….
export function whatsappNumber(input: string): string | null {
  const raw = input.trim();
  if (!/^\+?[\d\s().-]+$/.test(raw)) return null;
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  else if (!raw.startsWith("+") && /^0?8/.test(digits)) digits = `62${digits.replace(/^0/, "")}`;
  digits = digits.replace(/^620+/, "62"); // +62 (0)812…
  return /^[1-9]\d{8,14}$/.test(digits) ? digits : null;
}

export const whatsappLink = (number: string, text: string) => `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
