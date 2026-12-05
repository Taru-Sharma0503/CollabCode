/**
 * True only for a 24-character hex string, the form every MongoDB ObjectId takes on the wire.
 *
 * Socket payloads are arbitrary JSON, so an "id" can arrive as an object such as
 * { "$ne": null }. Passed into a Mongoose filter, that operator matches any document
 * and silently bypasses membership and ownership checks. Check every client-supplied
 * id with this before it reaches a query.
 */
function isObjectIdString(value) {
  return typeof value === 'string' && /^[0-9a-fA-F]{24}$/.test(value);
}

module.exports = { isObjectIdString };
