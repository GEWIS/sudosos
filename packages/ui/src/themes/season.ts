/// <reference types="vite/client" />
import { useEffect, useSyncExternalStore } from 'react';
import { useToday } from '../lib/use-today';

export const SEASONS = [
  'newyear',
  'christmas',
  'carnaval',
  'valentine',
  'piday',
  'goodfriday',
  'easter',
  'kingsday',
  'liberationday',
  'ascension',
  'gewisbirthday',
  'introweek',
  'halloween',
  'sinterklaas',
  'exams',
] as const;

export type Season = (typeof SEASONS)[number];

export const SEASON_CHOICES = ['auto', 'off', ...SEASONS] as const;

export type SeasonChoice = (typeof SEASON_CHOICES)[number];

const DAY_MS = 24 * 60 * 60 * 1000;

function easterSunday(year: number): Date {
  const century = Math.floor(year / 100);
  const yearOfCentury = year % 100;
  const goldenYear = year % 19;
  const moonShift = Math.floor((century - Math.floor((century + 8) / 25) + 1) / 3);
  const moon = (19 * goldenYear + century - Math.floor(century / 4) - moonShift + 15) % 30;
  const weekday =
    (32 + 2 * (century % 4) + 2 * Math.floor(yearOfCentury / 4) - moon - (yearOfCentury % 4)) % 7;
  const lateMoon = Math.floor((goldenYear + 11 * moon + 22 * weekday) / 451);
  const order = moon + weekday - 7 * lateMoon + 114;
  return new Date(year, Math.floor(order / 31) - 1, (order % 31) + 1);
}

function daysAfterEaster(date: Date): number {
  const midnight = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((midnight.getTime() - easterSunday(date.getFullYear()).getTime()) / DAY_MS);
}

function isKingsWeek(date: Date): boolean {
  const isSunday = new Date(date.getFullYear(), 3, 27).getDay() === 0;
  const kingsDay = isSunday ? 26 : 27;
  return date.getMonth() === 3 && date.getDate() > kingsDay - 7 && date.getDate() <= kingsDay;
}

function isSinterklaas(date: Date): boolean {
  const year = date.getFullYear();
  const saintMartin = new Date(year, 10, 11);
  const arrival = new Date(year, 10, 11 + (6 - saintMartin.getDay() || 7));
  return date >= arrival && date < new Date(year, 11, 6);
}

interface Period {
  first: string;
  last: string;
}

const INTRO_WEEKS: Period[] = [
  { first: '2027-08-23', last: '2027-08-27' },
  { first: '2028-08-21', last: '2028-08-25' },
];

const EXAM_PERIODS: Period[] = [
  { first: '2026-10-26', last: '2026-11-07' },
  { first: '2027-01-18', last: '2027-01-30' },
  { first: '2027-04-05', last: '2027-04-17' },
  { first: '2027-06-21', last: '2027-07-03' },
  { first: '2027-11-01', last: '2027-11-13' },
  { first: '2028-01-24', last: '2028-02-05' },
  { first: '2028-04-08', last: '2028-04-22' },
  { first: '2028-06-26', last: '2028-07-08' },
];

function isInPeriod(date: Date, periods: Period[]): boolean {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const today = `${date.getFullYear()}-${month}-${day}`;
  return periods.some(({ first, last }) => today >= first && today <= last);
}

const SEASON_DATES: Record<Season, (date: Date) => boolean> = {
  newyear: (date) =>
    (date.getMonth() === 11 && date.getDate() === 31) ||
    (date.getMonth() === 0 && date.getDate() === 1),
  christmas: (date) =>
    (date.getMonth() === 11 && date.getDate() >= 6) ||
    (date.getMonth() === 0 && date.getDate() <= 6),
  carnaval: (date) => daysAfterEaster(date) >= -51 && daysAfterEaster(date) <= -47,
  valentine: (date) => date.getMonth() === 1 && date.getDate() >= 7 && date.getDate() <= 14,
  piday: (date) => date.getMonth() === 2 && date.getDate() === 14,
  goodfriday: (date) => daysAfterEaster(date) === -2,
  easter: (date) => daysAfterEaster(date) >= -6 && daysAfterEaster(date) <= 1,
  kingsday: isKingsWeek,
  liberationday: (date) => date.getMonth() === 4 && date.getDate() === 5,
  ascension: (date) => daysAfterEaster(date) >= 36 && daysAfterEaster(date) <= 40,
  gewisbirthday: (date) => date.getMonth() === 5 && date.getDate() === 28,
  introweek: (date) => isInPeriod(date, INTRO_WEEKS),
  halloween: (date) => date.getMonth() === 9 && date.getDate() >= 25,
  sinterklaas: isSinterklaas,
  exams: (date) => isInPeriod(date, EXAM_PERIODS),
};

const CHOICE_STORAGE_KEY = 'sudosos_season';
const CHOICE_EVENT = 'sudosos-season-choice';

function isRemembranceDay(date: Date): boolean {
  return date.getMonth() === 4 && date.getDate() === 4;
}

export function seasonOn(date: Date): Season | null {
  if (isRemembranceDay(date)) return null;
  return SEASONS.find((season) => SEASON_DATES[season](date)) ?? null;
}

function isSeason(value: string | undefined): value is Season {
  return (SEASONS as readonly (string | undefined)[]).includes(value);
}

export function isSeasonChoice(value: string | null): value is SeasonChoice {
  return (SEASON_CHOICES as readonly (string | null)[]).includes(value);
}

export function getSeasonChoice(): SeasonChoice {
  const stored = localStorage.getItem(CHOICE_STORAGE_KEY);
  if (isSeasonChoice(stored)) return stored;
  return import.meta.env.VITE_SEASONAL_THEME === 'off' ? 'off' : 'auto';
}

export function setSeasonChoice(choice: SeasonChoice): void {
  localStorage.setItem(CHOICE_STORAGE_KEY, choice);
  window.dispatchEvent(new Event(CHOICE_EVENT));
}

function subscribeToChoice(onChange: () => void): () => void {
  window.addEventListener(CHOICE_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CHOICE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

export function useSeasonChoice(): SeasonChoice {
  return useSyncExternalStore(subscribeToChoice, getSeasonChoice);
}

function resolveSeason(choice: SeasonChoice, date: Date): Season | null {
  if (choice === 'auto') return seasonOn(date);
  return choice === 'off' ? null : choice;
}

function showSeason(season: Season | null): void {
  if (season === null) delete document.documentElement.dataset.season;
  else document.documentElement.dataset.season = season;
}

export function applySeason(): void {
  showSeason(resolveSeason(getSeasonChoice(), new Date()));
}

export function useApplySeason(): void {
  const season = resolveSeason(useSeasonChoice(), new Date(useToday()));
  useEffect(() => showSeason(season), [season]);
}

function subscribeToSeason(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-season'] });
  return () => observer.disconnect();
}

function readSeason(): Season | null {
  const { season } = document.documentElement.dataset;
  return isSeason(season) ? season : null;
}

export function useSeason(): Season | null {
  return useSyncExternalStore(subscribeToSeason, readSeason, () => null);
}
