// Only start the local part at a token boundary. Retrying at every character
// of a long unbroken log line makes scanning for a missing @ quadratic.
export const emailAddress = /(?<![\p{L}\p{M}\p{N}.!#$%&'*+/=?^_\x60{|}~-])[\p{L}\p{M}\p{N}.!#$%&'*+/=?^_\x60{|}~-]+@[\p{L}\p{M}\p{N}-]+(?:\.[\p{L}\p{M}\p{N}-]+)+/gu;
