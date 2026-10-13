import bcrypt from 'bcryptjs';
export const hashPassword = password => bcrypt.hash(password, 12);
export const verifyPassword = (password, hash) => bcrypt.compare(password, hash);
export function validPassword(password) {
  return typeof password === 'string' && [...password].length >= 15 && new TextEncoder().encode(password).length <= 72;
}
