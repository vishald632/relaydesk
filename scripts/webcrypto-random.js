// bcrypt's Node fallback, bundled for Workers. Entropy always comes from Web Crypto.
export default { randomBytes: length => crypto.getRandomValues(new Uint8Array(length)) };
