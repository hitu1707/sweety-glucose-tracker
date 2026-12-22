export function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export function isValidEmail(email) {
  return email.length <= 254 && /^[^\s@\0]+@[^\s@\0]+\.[^\s@\0]+$/.test(email);
}

export function isValidNewPassword(password) {
  return typeof password === 'string' && [...password].length >= 8 &&
    Buffer.byteLength(password) <= 72 && !password.includes('\0');
}
