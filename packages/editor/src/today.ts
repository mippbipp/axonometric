import { DateTime } from "effect";

export const today = (): string =>
  DateTime.formatIsoDate(
    DateTime.setZone(DateTime.nowUnsafe(), DateTime.zoneMakeLocal())
  );
