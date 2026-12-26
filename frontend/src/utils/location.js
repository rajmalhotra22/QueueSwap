import toast from "react-hot-toast";
export function locate(callback) {
  if (!navigator.geolocation)
    return toast.error(
      "Location unavailable. Enter your area or travel time manually.",
    );
  navigator.geolocation.getCurrentPosition(
    ({ coords }) =>
      callback({ latitude: coords.latitude, longitude: coords.longitude }),
    () =>
      toast.error(
        "Location unavailable. Enter your area or travel time manually.",
      ),
    { timeout: 10000 },
  );
}
export function distance(a, b) {
  if (!a || b?.latitude == null) return Infinity;
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.latitude - a.latitude) * rad) / 2) ** 2 +
    Math.cos(a.latitude * rad) *
      Math.cos(b.latitude * rad) *
      Math.sin(((b.longitude - a.longitude) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
}
