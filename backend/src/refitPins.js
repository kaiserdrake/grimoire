// Keep the last complete update for each pin, as the sequential updates did.
export function refitPins(pins) {
  const updates = new Map();
  for (const pin of pins) {
    if (pin?.id == null || pin.x_percent == null || pin.y_percent == null) continue;
    updates.set(String(pin.id), pin);
  }
  return [...updates.values()];
}
