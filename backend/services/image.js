module.exports = function validImage(value) {
  if (typeof value !== "string" || value.length > 180000) return false;
  const match =
    /^data:image\/(png|jpeg|webp);base64,([a-zA-Z0-9+/]+={0,2})$/.exec(value);
  if (!match) return false;
  const bytes = Buffer.from(match[2], "base64");
  if (bytes.length < 16 || bytes.toString("base64") !== match[2]) return false;
  if (match[1] === "png")
    return (
      bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" &&
      bytes.toString("latin1", 12, 16) === "IHDR"
    );
  if (match[1] === "jpeg")
    return (
      bytes.readUInt16BE(0) === 0xffd8 &&
      bytes[2] === 255 &&
      bytes.readUInt16BE(bytes.length - 2) === 0xffd9
    );
  return (
    bytes.toString("latin1", 0, 4) === "RIFF" &&
    bytes.toString("latin1", 8, 15) === "WEBPVP8" &&
    bytes.readUInt32LE(4) + 8 === bytes.length
  );
};
