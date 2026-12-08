const letters = 'ACDEFHJKMNPRTUVWXY';
const digits = '23456789';
const alphabet = letters + digits;
const hasBoth = code => /[A-Z]/.test(code) && /[0-9]/.test(code);

// The two longer forms let players join rooms created before this format shipped.
const acceptedLetters = letters + letters.toLowerCase();
export const roomCodePattern = `(?=.*[${acceptedLetters}])(?=.*[${digits}])[${acceptedLetters}${digits}]{4}|[0-9]{5}|[A-Fa-f0-9]{6}`;
export const validRoomCode = new RegExp('^(?:' + roomCodePattern + ')$');

export function newRoomCode() {
  let code;
  do {
    const values = crypto.getRandomValues(new Uint32Array(4));
    code = Array.from(values, value => alphabet[value % alphabet.length]).join('');
  } while (!hasBoth(code));
  return code;
}
