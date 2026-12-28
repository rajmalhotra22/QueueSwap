// TiDB rejects mysql2's DOUBLE parameters in LIMIT and OFFSET.
module.exports = function pagination(limit, offset) {
  if (
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 500 ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset > 21474836470
  ) {
    throw Object.assign(Error("Invalid pagination"), { status: 400 });
  }
  return ` LIMIT ${limit} OFFSET ${offset}`;
};
