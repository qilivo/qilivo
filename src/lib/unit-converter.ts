type Unit = {
  id: string;
  label: string;
  symbol: string;
  scale: bigint;
  offset: bigint;
};

function unit(id: string, label: string, symbol: string, scale: bigint, offset = 0n): Unit {
  return { id, label, symbol, scale, offset };
}

type Measurement = {
  id: string;
  label: string;
  from: string;
  to: string;
  units: Unit[];
};

// Each category has its own exact integer scale. Units from different categories never mix.
export const measurements: Measurement[] = [
  { id: 'length', label: 'Length', from: 'mi', to: 'km', units: [
    // Micrometres
    unit('mm', 'Millimetres', 'mm', 1_000n), unit('cm', 'Centimetres', 'cm', 10_000n),
    unit('m', 'Metres', 'm', 1_000_000n), unit('km', 'Kilometres', 'km', 1_000_000_000n),
    unit('in', 'Inches', 'in', 25_400n), unit('ft', 'Feet', 'ft', 304_800n),
    unit('yd', 'Yards', 'yd', 914_400n), unit('mi', 'Miles', 'mi', 1_609_344_000n),
  ] },
  { id: 'mass', label: 'Mass', from: 'lb', to: 'kg', units: [
    // Nanograms, with international avoirdupois ounces and pounds
    unit('mg', 'Milligrams', 'mg', 1_000_000n), unit('g', 'Grams', 'g', 1_000_000_000n),
    unit('kg', 'Kilograms', 'kg', 1_000_000_000_000n), unit('oz', 'Ounces', 'oz', 28_349_523_125n),
    unit('lb', 'Pounds', 'lb', 453_592_370_000n),
  ] },
  { id: 'temperature', label: 'Temperature', from: 'c', to: 'f', units: [
    // 900 ticks per kelvin. Zero kelvin equals −273.15 °C or −459.67 °F.
    unit('c', 'Celsius', '°C', 900n, 27_315n * 9n),
    unit('f', 'Fahrenheit', '°F', 500n, 45_967n * 5n), unit('k', 'Kelvin', 'K', 900n),
  ] },
  { id: 'area', label: 'Area', from: 'ft2', to: 'm2', units: [
    // Hundredths of a square millimetre
    unit('cm2', 'Square centimetres', 'cm²', 10_000n), unit('m2', 'Square metres', 'm²', 100_000_000n),
    unit('km2', 'Square kilometres', 'km²', 100_000_000_000_000n),
    unit('in2', 'Square inches', 'in²', 64_516n), unit('ft2', 'Square feet', 'ft²', 9_290_304n),
    unit('acre', 'Acres', 'ac', 404_685_642_240n), unit('ha', 'Hectares', 'ha', 1_000_000_000_000n),
  ] },
  { id: 'volume', label: 'Volume', from: 'us-gal', to: 'l', units: [
    // Tenths of a picolitre; US liquid measures differ from imperial measures.
    unit('ml', 'Millilitres', 'mL', 10_000_000_000n), unit('l', 'Litres', 'L', 10_000_000_000_000n),
    unit('m3', 'Cubic metres', 'm³', 10_000_000_000_000_000n),
    unit('us-floz', 'US fluid ounces', 'US fl oz', 295_735_295_625n),
    unit('us-gal', 'US liquid gallons', 'US gal', 37_854_117_840_000n),
    unit('imp-gal', 'Imperial gallons', 'imp gal', 45_460_900_000_000n),
  ] },
  { id: 'time', label: 'Time', from: 'h', to: 'min', units: [
    // Milliseconds
    unit('ms', 'Milliseconds', 'ms', 1n), unit('s', 'Seconds', 's', 1_000n),
    unit('min', 'Minutes', 'min', 60_000n), unit('h', 'Hours', 'h', 3_600_000n),
    unit('d', 'Days', 'd', 86_400_000n),
  ] },
];

function readDecimal(input: string) {
  const text = input.trim();
  if (!text) throw new Error('Enter a value to convert.');
  if (text.length > 200) throw new Error('Use 200 characters or fewer.');
  const match = /^([+-]?)(\d+(?:\.\d*)?|\.\d+)(?:e([+-]?\d+))?$/i.exec(text);
  if (!match) throw new Error('Enter a number such as 1.5 or 2e-3. Use a decimal point and omit thousands separators.');
  const exponent = Number(match[3] ?? 0);
  if (Math.abs(exponent) > 1000) throw new Error('Use an exponent between −1000 and 1000.');
  const [whole, fraction = ''] = match[2].split('.');
  const coefficient = BigInt((match[1] === '-' ? '-' : '') + whole + fraction);
  const power = exponent - fraction.length;
  return {
    numerator: coefficient * 10n ** BigInt(Math.max(0, power)),
    denominator: 10n ** BigInt(Math.max(0, -power)),
  };
}

// Round the exact ratio once, to twelve significant digits. Avoid binary float
// overflow, underflow and cancellation around temperature scale offsets.
function formatRatio(numerator: bigint, denominator: bigint): string {
  if (numerator === 0n) return '0';
  const sign = numerator < 0n ? '-' : '';
  let magnitude = numerator < 0n ? -numerator : numerator;
  let exponent = magnitude.toString().length - denominator.toString().length;
  if (exponent >= 0 ? magnitude < denominator * 10n ** BigInt(exponent)
                    : magnitude * 10n ** BigInt(-exponent) < denominator) exponent--;

  const shift = 11 - exponent;
  if (shift >= 0) magnitude *= 10n ** BigInt(shift);
  else denominator *= 10n ** BigInt(-shift);
  const rounded = (2n * magnitude + denominator) / (2n * denominator);
  let digits = rounded.toString();
  if (digits.length > 12) exponent++;
  digits = digits.replace(/0+$/, '');

  if (exponent < -6 || exponent >= 12) {
    const mantissa = digits.length === 1 ? digits : digits[0] + '.' + digits.slice(1);
    return sign + mantissa + 'e' + exponent;
  }
  if (exponent < 0) return sign + '0.' + '0'.repeat(-exponent - 1) + digits;
  const point = exponent + 1;
  return sign + (digits.length <= point ? digits.padEnd(point, '0') : digits.slice(0, point) + '.' + digits.slice(point));
}

export function convertUnit(input: string, category: string, from: string, to: string): string {
  const measurement = measurements.find(item => item.id === category);
  const source = measurement?.units.find(item => item.id === from);
  const target = measurement?.units.find(item => item.id === to);
  if (!source || !target) throw new Error('Choose two units from the same measurement.');
  const { numerator, denominator } = readDecimal(input);
  const base = numerator * source.scale + source.offset * denominator;
  if (category === 'temperature' && base < 0n) throw new Error('Enter a temperature at or above absolute zero (0 K, −273.15 °C or −459.67 °F).');
  return formatRatio(base - target.offset * denominator, denominator * target.scale);
}
