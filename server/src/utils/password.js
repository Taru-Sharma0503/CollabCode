const bcrypt = require('bcryptjs');
const { AppError } = require('../middleware/errorHandler');
const { ERROR_CODES } = require('../../../shared/contracts/constants');

const BCRYPT_COST = 10;

// bcrypt only reads the first 72 bytes. Longer passwords would be silently truncated,
// so any two passwords sharing those bytes would both work. Refuse them instead.
const MAX_PASSWORD_BYTES = 72;

/** Throws a 422 when the password is longer than bcrypt can use. */
function assertPasswordFitsBcrypt(password, field = 'password') {
  if (typeof password === 'string' && Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
    const message = `Password must be at most ${MAX_PASSWORD_BYTES} bytes long.`;
    throw new AppError(message, 422, ERROR_CODES.VALIDATION_ERROR, [{ field, message }]);
  }
}

// Compared against when the email is unknown, so a login for a missing account takes as
// long as one for a real account and response times don't reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync('collabcode-timing-equaliser', BCRYPT_COST);

module.exports = { BCRYPT_COST, MAX_PASSWORD_BYTES, assertPasswordFitsBcrypt, DUMMY_HASH };
