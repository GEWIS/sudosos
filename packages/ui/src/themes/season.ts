/// <reference types="vite/client" />
import { useEffect, useSyncExternalStore } from 'react';
import { useToday } from '../lib/use-today';

export const SEASONS = [
  'christmas',
  'valentine',
] as const;

export type Season = (typeof SEASONS)[number];

export const SEASON_CHOICES = ['auto', 'off', ...SEASONS] as const;

export type SeasonChoice = (typeof SEASON_CHOICES)[number];

const SEASON_DATES: Record<Season, (date: Date) => boolean> = {
  christmas: (date) =>
    (date.getMonth() === 11 && date.getDate() >= 6) ||
    (date.getMonth() === 0 && date.getDate() <= 6),
  valentine: (date) => date.getMonth() === 1 && date.getDate() >= 7 && date.getDate() <= 14,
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
