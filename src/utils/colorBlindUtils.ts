/**
 * Generates a simple pattern class based on hue value for color blind accessibility.
 * Returns a CSS class string for a repeating linear gradient pattern.
 */
export function getColorPattern(hue: number): string {
  // Normalize hue to 0-360
  const normalizedHue = ((hue % 360) + 360) % 360;
  
  // Generate pattern angle based on hue
  const angle = normalizedHue;
  
  // Generate stripe width based on saturation-like value derived from hue
  const stripeWidth = 2 + (normalizedHue % 4);
  
  return `repeating-linear-gradient(${angle}deg, transparent, transparent ${stripeWidth}px, rgba(255,255,255,0.15) ${stripeWidth}px, rgba(255,255,255,0.15) ${stripeWidth * 2}px)`;
}

/**
 * Returns a descriptive label for a color based on its hue.
 */
export function getColorName(hue: number): string {
  const normalized = ((hue % 360) + 360) % 360;
  
  if (normalized < 15 || normalized >= 345) return 'Red';
  if (normalized < 45) return 'Orange';
  if (normalized < 75) return 'Yellow';
  if (normalized < 105) return 'Lime';
  if (normalized < 135) return 'Green';
  if (normalized < 165) return 'Cyan';
  if (normalized < 195) return 'Light Blue';
  if (normalized < 225) return 'Blue';
  if (normalized < 255) return 'Purple';
  if (normalized < 285) return 'Magenta';
  if (normalized < 315) return 'Pink';
  return 'Rose';
}

/**
 * Returns a brightness descriptor.
 */
export function getBrightnessLabel(brightness: number): string {
  if (brightness < 20) return 'Very Dark';
  if (brightness < 40) return 'Dark';
  if (brightness < 60) return 'Medium';
  if (brightness < 80) return 'Light';
  return 'Very Light';
}

/**
 * Returns a saturation descriptor.
 */
export function getSaturationLabel(saturation: number): string {
  if (saturation < 20) return 'Grayish';
  if (saturation < 40) return 'Muted';
  if (saturation < 60) return 'Moderate';
  if (saturation < 80) return 'Vivid';
  return 'Intense';
}

/**
 * Generates a full color description for screen readers.
 */
export function getColorDescription(h: number, s: number, b: number): string {
  const colorName = getColorName(h);
  const saturation = getSaturationLabel(s);
  const brightness = getBrightnessLabel(b);
  
  if (s < 10) {
    return `${brightness} Gray`;
  }
  
  return `${brightness} ${saturation} ${colorName}`;
}
