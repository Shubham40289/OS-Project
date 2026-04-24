import { seededEvents } from "./data.js";

const KEYS = {
  events: "pulsepass-events",
  wishlist: "pulsepass-wishlist",
  bookings: "pulsepass-bookings",
  seatMaps: "pulsepass-seatmaps",
  pending: "pulsepass-pending-booking",
  latest: "pulsepass-latest-booking",
  theme: "pulsepass-theme",
};

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function hashCode(value) {
  return [...value].reduce((acc, char) => acc + char.charCodeAt(0), 0);
}

export function initStorage() {
  if (!read(KEYS.events, null)) write(KEYS.events, seededEvents);
  if (!read(KEYS.wishlist, null)) write(KEYS.wishlist, []);
  if (!read(KEYS.bookings, null)) write(KEYS.bookings, []);
  if (!read(KEYS.seatMaps, null)) write(KEYS.seatMaps, {});
}

export function getTheme() {
  return localStorage.getItem(KEYS.theme) || "dark";
}

export function setTheme(theme) {
  localStorage.setItem(KEYS.theme, theme);
}

export function getEvents() {
  return read(KEYS.events, seededEvents);
}

export function saveEvents(events) {
  write(KEYS.events, events);
}

export function getEventById(id) {
  return getEvents().find((event) => event.id === id);
}

export function getWishlist() {
  return read(KEYS.wishlist, []);
}

export function toggleWishlist(id) {
  const wishlist = getWishlist();
  const next = wishlist.includes(id) ? wishlist.filter((item) => item !== id) : [...wishlist, id];
  write(KEYS.wishlist, next);
  return next;
}

export function getBookings() {
  return read(KEYS.bookings, []);
}

export function getSeatMap(eventId) {
  const maps = read(KEYS.seatMaps, {});
  if (maps[eventId]) return maps[eventId];

  const rows = "ABCDEFGH".split("");
  const preBooked = [];
  const seed = hashCode(eventId);

  rows.forEach((row, rowIndex) => {
    for (let col = 1; col <= 10; col += 1) {
      const seatId = `${row}${col}`;
      const shouldBook = (seed + rowIndex * 11 + col * 7) % 9 === 0;
      if (shouldBook) preBooked.push(seatId);
    }
  });

  maps[eventId] = preBooked;
  write(KEYS.seatMaps, maps);
  return preBooked;
}

export function getBookedSeats(eventId) {
  const mapSeats = getSeatMap(eventId);
  const bookingSeats = getBookings()
    .filter((booking) => booking.eventId === eventId)
    .flatMap((booking) => booking.seats);
  return [...new Set([...mapSeats, ...bookingSeats])];
}

export function setPendingBooking(pending) {
  write(KEYS.pending, pending);
}

export function getPendingBooking() {
  return read(KEYS.pending, null);
}

export function clearPendingBooking() {
  localStorage.removeItem(KEYS.pending);
}

export function createBooking({ eventId, seats, customer }) {
  const event = getEventById(eventId);
  const booking = {
    id: `PP-${Date.now().toString(36).toUpperCase()}`,
    eventId,
    eventTitle: event?.title,
    date: event?.date,
    time: event?.time,
    venue: event?.venue,
    location: event?.location,
    pricePerSeat: event?.price || 0,
    seats,
    total: (event?.price || 0) * seats.length,
    customer,
    bookedAt: new Date().toISOString(),
  };

  const bookings = getBookings();
  write(KEYS.bookings, [booking, ...bookings]);
  write(KEYS.latest, booking);
  clearPendingBooking();
  return booking;
}

export function getLatestBooking() {
  return read(KEYS.latest, null);
}

export function deleteEvent(id) {
  saveEvents(getEvents().filter((event) => event.id !== id));
}
